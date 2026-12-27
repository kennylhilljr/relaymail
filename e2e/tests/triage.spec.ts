import { expect, test } from './app';

test('j and k move, e archives and z takes it back', async ({ app, page }) => {
  await app.press('j', 'j', 'k');
  const row = await app.activeRow();
  await expect(row).toHaveAttribute('aria-rowindex', '1');
  const archived = await app.subject.innerText();
  const next = app.rows.nth(1);
  const nextId = await next.getAttribute('id');

  await app.press('e');
  await expect(row).toHaveCount(0);
  await expect(page.getByText('Archived', { exact: true })).toBeVisible();
  // The next conversation takes its place, so the hands stay on the keys.
  await expect(app.list).toHaveAttribute('aria-activedescendant', nextId ?? '');

  await app.press('z');
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(archived);
});

test('s snoozes, and the conversation waits under Snoozed', async ({ app, page }) => {
  await app.press('j');
  const row = await app.activeRow();
  const subject = await app.subject.innerText();
  await app.press('s');
  await expect(page.getByRole('dialog', { name: 'Snooze' })).toBeVisible();
  await app.press('Enter');
  await expect(row).toHaveCount(0);
  await expect(page.getByText(/^Snoozed until/)).toBeVisible();

  await app.press('g', 'z');
  await expect(page.getByRole('heading', { level: 1, name: 'Snoozed' })).toBeVisible();
  await expect(app.thread(subject)).toHaveCount(1);
});

test('# deletes, and x picks several conversations at once', async ({ app, page }) => {
  await app.press('j', 'x', 'j', 'x');
  await expect(page.getByText('2 selected')).toBeVisible();
  const ids = await app.list.locator('[aria-selected=true]').evaluateAll((rows) => rows.map(({ id }) => id));
  await app.press('#');
  await expect(page.getByText('2 conversations moved to Trash')).toBeVisible();
  for (const id of ids) await expect(page.locator(`[id="${id}"]`)).toHaveCount(0);
});

test('letters are only letters while typing', async ({ app, page }) => {
  await app.press('j');
  const count = await app.list.getAttribute('aria-rowcount');
  await app.press('c');
  await app.composer.getByLabel('Subject').fill('');
  await page.keyboard.type('je#s');
  await expect(app.composer.getByLabel('Subject')).toHaveValue('je#s');
  await app.composer.getByLabel('Message').click();
  await page.keyboard.type('ec#s');
  await expect(app.composer).toHaveCount(1);
  await expect(app.list).toHaveAttribute('aria-rowcount', count ?? '');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await app.press('Escape');
  await expect(app.composer).toHaveCount(0);
});
