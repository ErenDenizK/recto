import type { Page } from '@playwright/test';

/** Why a test that looks at the glass itself is left out where `drawsGlass` says no. */
export const NO_WEBGL =
  'This browser has no WebGL here (headless Firefox without a graphics card): the pieces are solid.';

/**
 * Whether the browser has the WebGL the glass is drawn in. Asked of the browser and not of the
 * stage, so an app that turns its pieces solid without need still fails.
 */
export const drawsGlass = (page: Page): Promise<boolean> =>
  page.evaluate(() => document.createElement('canvas').getContext('webgl2') !== null);
