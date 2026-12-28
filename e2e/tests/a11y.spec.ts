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
    server,
  }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await app.press('j');
    await expect(app.subject).toBeVisible();
    expect(await problems(page)).toEqual([]);

    await app.press('ControlOrMeta+k');
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(await problems(page)).toEqual([]);
    await app.press('Escape');

    for (const name of ['Appearance', 'Mail', 'Accounts', 'Templates', 'Assistant', 'AI models', 'Data']) {
      await app.openSettings(name);
      expect(await problems(page), `${name} settings`).toEqual([]);
      await app.press('Escape');
    }
    const accounts = await app.openSettings('Accounts');
    await accounts.getByRole('button', { name: 'Set up sign-in with Microsoft' }).click();
    expect(await problems(page), 'the steps for Microsoft').toEqual([]);
    await accounts.getByRole('button', { name: 'Change setup for Google' }).click();
    expect(await problems(page), 'the steps for Google').toEqual([]);
    await app.press('Escape');
    await app.press('Shift+T');
    await expect(page.getByRole('form', { name: 'New event' })).toBeVisible();
    expect(await problems(page)).toEqual([]);
    await page.getByRole('button', { name: 'Cancel' }).click();

    await app.press('r');
    await expect(app.composer).toBeVisible();
    expect(await problems(page)).toEqual([]);
    await app.press('Escape');

    await app.press('g', 'l');
    for (const name of ['Month', 'Week', 'Day']) {
      await page.getByRole('radio', { name }).click();
      expect(await problems(page), `calendar by ${name}`).toEqual([]);
    }

    server.appleNotes = [{ id: 'recipe', text: 'Recipe\nWith a picture', readOnly: 'formatted' }];
    await app.press('g', 'n');
    await page.getByRole('button', { name: /^Books to read/ }).click();
    expect(await problems(page), 'notes').toEqual([]);
    await page.getByRole('button', { name: 'Connect', exact: true }).click();
    await page.getByRole('button', { name: /^Recipe/ }).click();
    await expect(page.getByText('can only be changed in Notes')).toBeVisible();
    expect(await problems(page), 'a note from the iPhone').toEqual([]);
  });

  test(`the same goes for what models write in ${colorScheme} mode`, async ({ app, page, server }) => {
    server.keys.set('anthropic', 'any');
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    const settings = await app.openSettings('Assistant');
    await settings.getByLabel('Model for Writing and questions').selectOption('anthropic/claude-haiku-5-5');
    await app.press('Escape');
    await expect(settings).toHaveCount(0);

    await app.press('j', 'i');
    const summary = app.reader.getByRole('region', { name: 'Summary' });
    await expect(summary).toContainText('Nobody has answered yet.');
    expect(await problems(page)).toEqual([]);

    await app.press('q');
    const panel = page.getByRole('complementary', { name: 'Assistant' });
    await expect(panel.getByLabel('Question about your mail')).toBeFocused();
    await expect(panel.getByText('still being indexed')).toHaveCount(0, { timeout: 30_000 });
    await page.keyboard.type('Who wrote about the budget?');
    await app.press('Enter');
    await expect(page.getByRole('dialog', { name: 'Send mail to Anthropic Claude?' })).toBeVisible();
    expect(await problems(page)).toEqual([]);
    await page.getByRole('button', { name: 'Agree and send' }).click();
    await expect(panel).toContainText('A text from the cloud.');
    expect(await problems(page)).toEqual([]);

    await panel.getByRole('button', { name: 'Close' }).click();
    await app.press('r');
    await app.composer.getByRole('button', { name: 'Write with AI' }).click();
    await expect(app.composer.getByRole('region', { name: 'Write with AI' })).toBeVisible();
    expect(await problems(page)).toEqual([]);
  });
}
