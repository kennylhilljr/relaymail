import { App, expect, test, watchShifts } from './app';

test('10,000 conversations scroll without moving anything else', async ({ page }) => {
  const shifts = await watchShifts(page);
  const app = new App(page);
  await app.open();
  await app.press('g', 'a');
  await expect(page.getByRole('heading', { level: 1, name: 'All mail' })).toBeVisible();
  // The rest of the mail keeps coming in for a while after the first page.
  await expect
    .poll(async () => Number(await app.list.getAttribute('aria-rowcount')), { timeout: 30_000 })
    .toBeGreaterThan(9_500);

  for (const part of [0.1, 0.5, 0.9, 1, 0]) {
    await app.list.evaluate((list, share) => (list.scrollTop = list.scrollHeight * share), part);
    await expect(app.rows.first()).toBeVisible();
    expect(await app.rows.count()).toBeLessThan(80);
  }
  await app.press('j', 'j', 'j');
  await expect(app.subject).toBeVisible();
  expect(await shifts()).toEqual([]);
});
