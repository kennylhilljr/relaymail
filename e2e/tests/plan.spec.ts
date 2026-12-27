import { expect, test } from './app';

test('a conversation dropped on the tasks becomes a task', async ({ app, page }) => {
  await app.thread('Offer for the support lead role').dragTo(app.tasks);
  const task = app.tasks
    .getByRole('listitem')
    .filter({ has: page.locator('[value^="Offer for the support"]') });
  await expect(task).toHaveCount(1);

  await task.getByRole('checkbox').click();
  await expect(task).toHaveCount(0);
  await app.tasks.getByRole('button', { name: /^Done/ }).click();
  await expect(task).toHaveCount(1);
  await task.getByRole('button', { name: 'Open mail' }).click();
  await expect(app.subject).toHaveText('Offer for the support lead role');
});

test('a task leads to its mail also after that was deleted', async ({ app, page }) => {
  const subject = 'Offer for the support lead role';
  await app.thread(subject).click();
  await app.press('t', '#');
  await expect(app.thread(subject)).toHaveCount(0);
  const task = app.tasks.getByRole('listitem').filter({ has: page.locator(`[value^="${subject}"]`) });
  await task.getByRole('button', { name: 'Open mail' }).click();
  await expect(app.subject).toHaveText(subject);
  await expect(app.thread(subject)).toBeVisible();
});

test('a conversation dropped on a day becomes an event', async ({ app, page }) => {
  const calendar = page.getByRole('complementary', { name: 'Calendar and tasks' });
  await calendar.getByRole('button', { name: /next month/i }).click();
  const day = calendar.locator('[data-day$="-15"]');
  await app.thread('Offer for the support lead role').dragTo(day);

  const agenda = calendar.getByRole('region', { name: 'Agenda' });
  await expect(agenda).toContainText('Offer for the support lead role');
  await agenda.getByRole('button', { name: /^Offer for the support/ }).click();
  await calendar.getByLabel('Title').fill('Decide on the offer');
  await calendar.getByRole('button', { name: 'Save' }).click();
  await expect(agenda).toContainText('Decide on the offer');
});
