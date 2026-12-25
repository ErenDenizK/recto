/**
 * How the tests start Chromium: the config's own Chromium projects, and the tests that need a
 * browser of their own. No other engine knows these switches (WebKit does not start with them), so
 * a spec never sets `launchOptions`: that would pass them to every engine.
 */
import { chromiumLaunchOptions } from '../../../tooling/playwright-chromium.ts';

export const CHROMIUM = {
  ...chromiumLaunchOptions(),
  /** Headless Chromium draws WebGL2 through SwiftShader. */
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  /**
   * Chromium on Linux writes a download's name in the locale's character set: in a shell without
   * a UTF-8 locale it cannot write "ö" and names the file "download", whatever the page asked.
   * The person's own browser has one; the tests say so, so a saved name is the app's.
   */
  env: { ...process.env, LC_ALL: 'C.UTF-8' },
};
