import type { Locator } from '@playwright/test';
import { App, expect, test } from './app';
import { google } from './server';

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('Not on screen');
  return box;
}

test('the reading pane goes right, to the bottom or away, and stays there', async ({ app, page }) => {
  const setPane = async (name: string) => {
    const settings = await app.openSettings('Appearance');
    await settings.getByRole('radiogroup', { name: 'Reading pane' }).getByRole('radio', { name }).click();
    await app.press('Escape');
    await expect(settings).toHaveCount(0);
  };
  await app.press('j');
  await setPane('Right');
  let [list, reader] = [await boxOf(app.list), await boxOf(app.reader)];
  expect(list.x + list.width).toBeLessThanOrEqual(reader.x);

  await setPane('Bottom');
  [list, reader] = [await boxOf(app.list), await boxOf(app.reader)];
  expect(list.y + list.height).toBeLessThanOrEqual(reader.y);

  await setPane('Off');
  await expect(app.reader).toHaveCount(0);
  await app.press('Enter');
  await expect(app.reader).toBeVisible();
  await expect(app.list).toHaveCount(0);
  await app.press('u');
  await expect(app.list).toBeVisible();

  await page.reload();
  await expect(app.rows.first()).toBeVisible();
  await app.press('j');
  await expect(app.reader).toHaveCount(0);
});

test('the palette runs commands and opens places, also from the search field', async ({ app, page }) => {
  await page.getByLabel('Search mail').click();
  await app.run('dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await app.run('Carrier API');
  await expect(page.getByRole('heading', { level: 1, name: 'Carrier API' })).toBeVisible();
  await app.run('new message');
  await expect(app.composer.getByLabel('To', { exact: true })).toBeFocused();
});

test('the first press of Escape closes a dialog', async ({ app, page }) => {
  await app.press('?');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  await app.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('starting over reaches every open tab', async ({ app, page, context }) => {
  const other = await context.newPage();
  await other.route('**/api/**', (route) => route.fulfill({ json: { accounts: [] } }));
  await other.goto('/');
  await expect(other.locator('#thread-list').getByRole('row').first()).toBeVisible();
  await other.evaluate(() => (document.title = 'Before'));

  const settings = await app.openSettings('Data');
  await settings.getByRole('button', { name: 'Start over…' }).click();
  await settings.getByRole('button', { name: 'Delete everything here' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(app.rows.first()).toBeVisible({ timeout: 30_000 });
  await expect(other).not.toHaveTitle('Before');
  await expect(other.locator('#thread-list').getByRole('row').first()).toBeVisible({ timeout: 30_000 });
});

test('search forgives spelling mistakes', async ({ app, page }) => {
  await app.press('/');
  await page.keyboard.type('sara budgte');
  await expect(app.rows.first()).toContainText('Q3 budget: where we landed', { timeout: 20_000 });
});

test('new mail joins a search that is on screen, in every tab', async ({ app, page, context, server }) => {
  const letter = (subject: string, read: boolean) => ({ folder: 'inbox', fields: { subject, read } });
  server.accounts = [google];
  server.letters = [letter('Lighthouse inventory', false)];
  await app.open();
  const other = new App(await context.newPage());
  await other.page.route('**/api/**', (route) => server.answer(route));
  await other.open();
  for (const tab of [app, other]) {
    await tab.page.getByLabel('Search mail').fill('is:unread lighthouse');
    await expect(tab.thread('Lighthouse inventory')).toBeVisible({ timeout: 20_000 });
  }

  // What was read in the meantime stays where it is until the next search.
  server.letters = [letter('Lighthouse inventory', true), letter('Lighthouse keys', false)];
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  for (const tab of [app, other]) {
    await expect(tab.thread('Lighthouse keys')).toBeVisible();
    await expect(tab.thread('Lighthouse inventory')).toBeVisible();
  }
});

test('Focused and Other can be switched off', async ({ app, page }) => {
  const tabs = page.getByRole('radiogroup', { name: 'Inbox section' });
  const focused = Number(await app.list.getAttribute('aria-rowcount'));
  await tabs.getByRole('radio', { name: 'Other' }).click();
  await expect(app.thread('Why the Gulf is slow again')).toHaveCount(1);
  const other = Number(await app.list.getAttribute('aria-rowcount'));

  const settings = await app.openSettings('Mail');
  await settings.getByRole('switch', { name: 'Focused and Other' }).click();
  await app.press('Escape');
  await expect(tabs).toHaveCount(0);
  await expect(app.list).toHaveAttribute('aria-rowcount', String(focused + other));
});

test('a narrow window shows the whole sidebar over the mail', async ({ app, page }) => {
  const folder = page
    .getByRole('navigation', { name: 'Mailboxes' })
    .getByRole('button', { name: 'Carrier API' });
  await page.setViewportSize({ width: 800, height: 900 });
  await expect(folder).toHaveCount(0);
  const before = await boxOf(app.list);
  await page.getByRole('button', { name: 'Show sidebar' }).click();
  await expect(folder).toBeVisible();
  expect(await boxOf(app.list)).toEqual(before);
  await folder.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Carrier API' })).toBeVisible();
  await expect(folder).toHaveCount(0);

  await app.press('[');
  await expect(folder).toBeVisible();
  await app.press('Escape');
  await expect(folder).toHaveCount(0);
  // What was chosen for wide windows still holds.
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(folder).toBeVisible();
});

test('nothing is cut off in a small window', async ({ app, page }) => {
  const cutOff = (region: Locator) => region.evaluate((element) => element.scrollWidth - element.clientWidth);
  await page.setViewportSize({ width: 360, height: 740 });
  await app.thread('Q3 budget: where we landed').click();
  await expect(app.subject).toBeVisible();
  expect(await cutOff(app.reader)).toBe(0);
  for (const name of ['Appearance', 'Mail', 'Accounts', 'Templates', 'Assistant', 'AI models', 'Data']) {
    const settings = await app.openSettings(name);
    expect(await cutOff(settings.getByRole('region', { name, exact: true })), name).toBe(0);
    await app.press('Escape');
  }
});

test('one press of Escape ends a search, also after a result was opened', async ({ app, page }) => {
  await page.getByLabel('Search mail').fill('budget');
  await expect(page.getByRole('heading', { level: 1, name: 'Search results' })).toBeVisible();
  await app.rows.first().click();
  await expect(app.subject).toBeVisible();
  await app.press('Escape');
  await expect(page.getByRole('heading', { level: 1, name: 'Inbox' })).toBeVisible();
});
