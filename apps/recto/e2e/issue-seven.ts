/**
 * The old app's sample ("Margin No. 07"), as a document the specs know by heart: eight pages, words
 * to find, links to follow, and a cover whose text cannot be edited (PF-29). The app's own sample
 * is free to change (DSN-134), so what needs this one's content asks for it by name.
 */
import { fileURLToPath } from 'node:url';

import type { Page } from '@playwright/test';

/** From now on "Open the sample" opens issue 07 on this page. */
export async function sampleIsIssueSeven(page: Page): Promise<void> {
  await page.route('**/sample/recto-sample-*.pdf', (route) => {
    const name = new URL(route.request().url()).pathname.split('/').at(-1) ?? '';
    return route.fulfill({
      path: fileURLToPath(new URL(`../../web/public/sample/${name}`, import.meta.url)),
      contentType: 'application/pdf',
    });
  });
}
