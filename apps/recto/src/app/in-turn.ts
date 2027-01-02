/**
 * One question stands at a time. A save may come back to its own only after a build, when another
 * is asked already (PF-51); put over that one, it would leave whoever waits for the other's answer
 * waiting for good.
 */

/**
 * Asks with `put`, which shows the question and hands the answer to `answer`, once the questions
 * before it are answered. A yes to one with `once` is a yes to every later one with it.
 */
export type AskInTurn = (
  put: (answer: (yes: boolean) => void) => void,
  once?: string,
) => Promise<boolean>;

export function inTurn(): AskInTurn {
  let last: Promise<unknown> = Promise.resolve();
  const agreed = new Set<string>();
  return (put, once) => {
    const answered = last.then(async () => {
      if (once !== undefined && agreed.has(once)) return true;
      const yes = await new Promise<boolean>(put);
      if (yes && once !== undefined) agreed.add(once);
      return yes;
    });
    last = answered;
    return answered;
  };
}
