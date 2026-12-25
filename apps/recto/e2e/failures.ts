/**
 * A reporter for long runs in CI (matrix.yml): the tests that failed and nothing of the rest, one
 * after another at the end of the log and in the run's summary, each with what it said, and what
 * a test noted of the engine it ran in (its annotations, skips apart). The whole of an error, its
 * screenshot and its trace are in the HTML report beside it.
 */
import { appendFileSync } from 'node:fs';

import type { FullResult, Reporter, Suite, TestCase, TestError } from '@playwright/test/reporter';

/** The lines of an error that say what is wrong, and of its call log, which says where it stood. */
const LINES = 8;
const LOG_LINES = 5;

const plain = (text: string) =>
  // eslint-disable-next-line no-control-regex -- the colours of a terminal
  text.replace(/\u001b\[[0-9;]*m/g, '');
const lines = (text: string) => text.split('\n').filter((line) => line.trim() !== '');

function said(error: TestError): string {
  const [message = '', log = ''] = plain(error.message ?? error.value ?? '').split(
    /\n\s*Call log:/i,
  );
  const at = error.location ? [`at line ${error.location.line}`] : [];
  return [...lines(message).slice(0, LINES), ...lines(log).slice(-LOG_LINES), ...at]
    .map((line) => `    ${line.slice(0, 200)}`)
    .join('\n');
}

export default class Failures implements Reporter {
  private root: Suite | undefined;
  /** What went wrong outside any test: no server, a spec that does not load, no test found. */
  private readonly errors: TestError[] = [];

  onBegin(_: unknown, suite: Suite): void {
    this.root = suite;
  }

  onError(error: TestError): void {
    this.errors.push(error);
  }

  onEnd({ status, duration }: FullResult): void {
    const tests = this.root?.allTests() ?? [];
    const of = (outcome: ReturnType<TestCase['outcome']>) =>
      tests.filter((test) => test.outcome() === outcome);
    // A run cut off leaves tests that never started: those are not failures of theirs.
    const failed = of('unexpected').filter(({ results }) => results.length > 0);
    const flaky = of('flaky');
    const told = (test: TestCase) => {
      const wrong = test.results.find((result) => result.status !== 'passed');
      const [, , , ...title] = test.titlePath();
      const { file, line } = test.location;
      return `${file.replace(/^.*\//, '')}:${line} › ${title.join(' › ')}\n${(wrong?.errors ?? []).map(said).join('\n')}`;
    };
    const passed = of('expected').length;
    const noted = tests.flatMap((test) =>
      (test.results.at(-1)?.annotations ?? [])
        .filter(({ type }) => type !== 'skip' && type !== 'slow')
        .map(({ type, description }) => `i ${test.title}: ${type} ${description ?? ''}`),
    );
    const text = [
      `${status} in ${Math.round(duration / 60_000)} min: ${passed} passed, ${failed.length} failed, ${flaky.length} flaky, ${of('skipped').length} skipped, ${tests.filter(({ results }) => results.length === 0).length} not run`,
      ...this.errors.map((error) => `✘ outside the tests\n${said(error)}`),
      ...failed.map((test) => `✘ ${told(test)}`),
      ...flaky.map((test) => `~ ${told(test)}`),
      ...noted,
    ].join('\n');
    console.log(text);
    const summary = process.env.GITHUB_STEP_SUMMARY;
    if (summary) appendFileSync(summary, `\`\`\`\`text\n${text}\n\`\`\`\`\n`);
  }
}
