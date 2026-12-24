import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './app';

/** Serious problems only, each with the element that has it. Mail itself is not ours to fix. */
async function problems(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).exclude('iframe').analyze();
  return violations
    .filter(({ impact }) => impact === 'serious' || impact === 'critical')
    .flatMap(({ id, nodes }) => nodes.map(({ target }) => `${id}: ${target.join(' ')}`));
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`people with a screen reader or low vision can use it in ${colorScheme} mode`, async ({
    app,
    page,
  }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await app.press('j');
    await expect(app.subject).toBeVisible();
    expect(await problems(page)).toEqual([]);

    await app.press('ControlOrMeta+k');
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(await problems(page)).toEqual([]);
    await app.press('Escape');

    for (const name of ['Appearance', 'Mail', 'Accounts', 'Templates', 'Data']) {
      await app.openSettings(name);
      expect(await problems(page), `${name} settings`).toEqual([]);
      await app.press('Escape');
    }
    await app.press('Shift+T');
    await expect(page.getByRole('form', { name: 'New event' })).toBeVisible();
    expect(await problems(page)).toEqual([]);
    await page.getByRole('button', { name: 'Cancel' }).click();

    await app.press('r');
    await expect(app.composer).toBeVisible();
    expect(await problems(page)).toEqual([]);
  });
}
