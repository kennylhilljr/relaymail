import type { Locator, Page } from '@playwright/test';
import { expect, test, type App } from './app';

/** In the month after this one, so that no event of the demo mailbox is in the way. */
async function openNextMonth(app: App, page: Page): Promise<Locator> {
  await app.press('g', 'l');
  const calendar = page.getByRole('region', { name: 'Calendar', exact: true });
  await calendar.getByRole('button', { name: 'Next month' }).click();
  return calendar;
}

/** The 15th of the month on screen. Days of other months at the edges never reach that far. */
const fifteenth = (calendar: Locator) => calendar.locator('[data-date$="-15"]');

async function addEvent(page: Page, title: string): Promise<void> {
  const form = page.getByRole('form', { name: 'New event' });
  await form.getByLabel('Title').fill(title);
  await form.getByRole('button', { name: 'Save' }).click();
}

/** Drags with real pointer events, from the middle of an element. */
async function drag(page: Page, from: Locator, to: { x: number; y: number }): Promise<void> {
  await from.hover();
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
}

async function middleOf(locator: Locator): Promise<{ x: number; y: number }> {
  const box = await locator.boundingBox();
  if (!box) throw new Error('It is not on screen');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test('an event is added to a day, dragged to another one and brought back', async ({ app, page }) => {
  const calendar = await openNextMonth(app, page);
  await fifteenth(calendar).click({ position: { x: 10, y: 60 } });
  await expect(page.getByLabel('Starts')).toHaveValue(/-15T09:00$/);
  await addEvent(page, 'Dentist');
  const event = calendar.getByRole('button', { name: /^Dentist 9:00/ });
  await expect(fifteenth(calendar).getByRole('button', { name: /^Dentist/ })).toBeVisible();

  const target = calendar.locator('[data-date$="-18"]');
  await drag(page, event, await middleOf(target));
  await expect(target.getByRole('button', { name: /^Dentist 9:00/ })).toBeVisible();
  // Letting go is no click, so the form stays away.
  await expect(page.getByRole('form')).toHaveCount(0);
  await app.press('z');
  await expect(fifteenth(calendar).getByRole('button', { name: /^Dentist/ })).toBeVisible();

  await event.click();
  await expect(page.getByRole('form', { name: 'Edit event' }).getByLabel('Title')).toHaveValue('Dentist');
});

test('a day has its hours, and an event moves and changes its length there', async ({ app, page }) => {
  const calendar = await openNextMonth(app, page);
  await fifteenth(calendar)
    .getByRole('button', { name: /^Open / })
    .click();
  await expect(calendar.getByRole('radio', { name: 'Day' })).toBeChecked();
  const column = calendar.locator('[data-column]');
  // An hour is 48 pixels high.
  await column.click({ position: { x: 200, y: 10 * 48 + 5 } });
  await addEvent(page, 'Interview');
  const event = calendar.getByRole('button', { name: /^Interview/ });
  await expect(event).toHaveAccessibleName(/10:00 AM to 11:00 AM$/);

  const from = await middleOf(event);
  await drag(page, event, { x: from.x, y: from.y + 72 });
  await expect(event).toHaveAccessibleName(/11:30 AM to 12:30 PM$/);

  const edge = event.locator('[data-resize]');
  const bottom = await middleOf(edge);
  await page.mouse.move(bottom.x, bottom.y);
  await page.mouse.down();
  await page.mouse.move(bottom.x, bottom.y + 48, { steps: 8 });
  await page.mouse.up();
  await expect(event).toHaveAccessibleName(/11:30 AM to 1:30 PM$/);
  await app.press('z');
  await expect(event).toHaveAccessibleName(/11:30 AM to 12:30 PM$/);

  // Escape gives up while the button is still down.
  const now = await middleOf(event);
  await event.hover();
  await page.mouse.down();
  await page.mouse.move(now.x, now.y + 96, { steps: 4 });
  await expect(event).toHaveAccessibleName(/1:30 PM to 2:30 PM$/);
  await app.press('Escape');
  await expect(event).toHaveAccessibleName(/11:30 AM to 12:30 PM$/);
  await page.mouse.up();
  await expect(page.getByRole('form')).toHaveCount(0);
});

test('dragging the event that is open in the form keeps what was typed', async ({ app, page }) => {
  const calendar = await openNextMonth(app, page);
  await fifteenth(calendar).click({ position: { x: 10, y: 60 } });
  await addEvent(page, 'Review');
  await calendar.getByRole('button', { name: /^Review/ }).click();
  const form = page.getByRole('form', { name: 'Edit event' });
  await form.getByLabel('Title').fill('Review with Sam');
  await drag(
    page,
    calendar.getByRole('button', { name: /^Review/ }),
    await middleOf(calendar.locator('[data-date$="-18"]')),
  );
  await expect(form.getByLabel('Starts')).toHaveValue(/-18T09:00$/);
  await expect(form.getByLabel('Title')).toHaveValue('Review with Sam');
});

test('text in the form comes back when another event was opened by mistake', async ({ app, page }) => {
  const calendar = await openNextMonth(app, page);
  await fifteenth(calendar).click({ position: { x: 10, y: 60 } });
  const title = page.getByRole('form', { name: 'New event' }).getByLabel('Title');
  await title.fill('Half an idea');
  await calendar.locator('[data-date$="-18"]').click({ position: { x: 10, y: 60 } });
  await expect(title).toHaveValue('');
  await expect(page.getByText('“Half an idea” was not saved')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(title).toHaveValue('Half an idea');
  await expect(page.getByLabel('Starts')).toHaveValue(/-15T09:00$/);
});

test('taking back a drag leaves everything else that was changed since', async ({ app, page }) => {
  const calendar = await openNextMonth(app, page);
  await fifteenth(calendar).click({ position: { x: 10, y: 60 } });
  await addEvent(page, 'Review');
  const target = calendar.locator('[data-date$="-18"]');
  await drag(page, calendar.getByRole('button', { name: /^Review/ }), await middleOf(target));
  await target.getByRole('button', { name: /^Review/ }).click();
  const form = page.getByRole('form', { name: 'Edit event' });
  await form.getByLabel('Title').fill('Review with Sam');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form).toHaveCount(0);
  await app.press('z');
  await expect(fifteenth(calendar).getByRole('button', { name: /^Review with Sam/ })).toBeVisible();
});

test('a week has whole days above its hours, and the view is remembered', async ({ app, page }) => {
  const calendar = await openNextMonth(app, page);
  await fifteenth(calendar).click({ position: { x: 10, y: 60 } });
  await addEvent(page, 'Trade fair');
  await calendar.getByRole('radio', { name: 'Week' }).click();
  await expect(calendar.locator('[data-column]')).toHaveCount(7);
  await fifteenth(calendar).click({ position: { x: 5, y: 40 } });
  await expect(page.getByRole('switch', { name: 'All day' })).toBeChecked();
  await addEvent(page, 'Holiday');
  await expect(fifteenth(calendar).getByRole('button', { name: 'Holiday All day' })).toBeVisible();

  await app.open();
  await app.press('g', 'l');
  await expect(calendar.getByRole('radio', { name: 'Week' })).toBeChecked();
});

test('a task with a date can be ticked off in the calendar', async ({ app, page }) => {
  await app.tasks.getByLabel('New task').fill('Send the invoice');
  await app.press('Enter');
  const task = app.tasks.getByRole('listitem').filter({ has: page.locator('[value="Send the invoice"]') });
  await task.getByRole('button', { name: 'Add a date' }).click();
  await page.locator('[data-radix-popper-content-wrapper] [data-today] button').click();
  await page.getByRole('button', { name: 'Open the calendar' }).click();
  const calendar = page.getByRole('region', { name: 'Calendar', exact: true });
  await calendar.getByRole('radio', { name: 'Day' }).click();
  const box = calendar.getByRole('checkbox', { name: 'Done: Send the invoice' });
  await box.click();
  await expect(box).toBeChecked();
  await expect(task).toHaveCount(0);
});

test('a search from the calendar leads back to it', async ({ app, page }) => {
  await app.press('g', 'l');
  const calendar = page.getByRole('region', { name: 'Calendar', exact: true });
  await expect(calendar).toBeVisible();
  await app.press('/');
  await page.keyboard.type('offer');
  await expect(app.rows.first()).toBeVisible();
  await app.press('Escape');
  await expect(calendar).toBeVisible();
});
