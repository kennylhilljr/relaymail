import type { Page } from '@playwright/test';
import { expect, test, type App } from './app';

const listOf = (page: Page) => page.getByRole('region', { name: 'Notes', exact: true });
const openNote = (page: Page) => page.getByRole('region', { name: 'Open note' });

async function connect(app: App, page: Page): Promise<void> {
  await app.press('g', 'n');
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Disconnect Apple Notes' })).toBeVisible();
}

test('a note saves itself, and comes back after it was deleted', async ({ app, page }) => {
  await app.run('New note');
  const note = openNote(page);
  await expect(note.getByLabel('Title')).toBeFocused();
  await page.keyboard.type('Packing list');
  await app.press('Enter');
  await page.keyboard.type('Charger');
  await expect(note.getByRole('status')).toHaveText('Saved');

  await app.open();
  await app.press('g', 'n');
  const row = listOf(page).getByRole('button', { name: /^Packing list/ });
  await expect(row).toContainText('Charger');
  await row.click();
  await note.getByRole('button', { name: 'Delete note' }).click();
  await expect(row).toHaveCount(0);
  await app.press('z');
  await row.click();
  await expect(note.getByLabel('Note', { exact: true })).toHaveValue('Charger');
});

test('what was typed last is saved when another note opens', async ({ app, page }) => {
  await app.press('g', 'n');
  const list = listOf(page);
  await list.getByRole('button', { name: /^Books to read/ }).click();
  await openNote(page).getByLabel('Note', { exact: true }).fill('Only this one');
  await list.getByRole('button', { name: /^Cutover checklist/ }).click();
  await list.getByRole('button', { name: /^Books to read/ }).click();
  await expect(openNote(page).getByLabel('Note', { exact: true })).toHaveValue('Only this one');
});

test('a conversation starts a note that leads back to it', async ({ app, page }) => {
  const subject = 'Offer for the support lead role';
  await app.thread(subject).click();
  await app.press('n');
  await expect(page.getByText('Added to your notes')).toBeVisible();
  await expect(app.subject).toHaveText(subject);
  await app.press('g', 'n');
  await expect(openNote(page).getByLabel('Title')).toHaveValue(subject);
  await openNote(page).getByRole('button', { name: 'Open mail' }).click();
  await expect(app.subject).toHaveText(subject);
});

test('undo does not delete a note that was written in since', async ({ app, page }) => {
  await app.thread('Offer for the support lead role').click();
  await app.press('n');
  await expect(page.getByText('Added to your notes')).toBeVisible();
  await app.press('g', 'n');
  await openNote(page).getByLabel('Note', { exact: true }).fill('A page of thoughts');
  await expect(openNote(page).getByRole('status')).toHaveText('Saved');
  await app.run('Undo');
  await expect(page.getByText('The note stays, because you have written in it.')).toBeVisible();
  await expect(listOf(page).getByRole('button', { name: /^Offer for the support lead/ })).toBeVisible();
});

test('notes of the iPhone can be read and changed, but not those that would lose something', async ({
  app,
  page,
  server,
}) => {
  server.appleNotes = [
    { id: 'shopping', text: 'Shopping\nMilk', readOnly: null },
    { id: 'recipe', text: 'Recipe\nWith a picture', readOnly: 'formatted' },
  ];
  await connect(app, page);
  const list = listOf(page);
  await list.getByRole('button', { name: /^Recipe/ }).click();
  await expect(openNote(page)).toContainText('can only be changed in Notes');
  await expect(openNote(page).getByRole('textbox')).toHaveCount(0);

  await list.getByRole('button', { name: /^Shopping/ }).click();
  await openNote(page).getByLabel('Note', { exact: true }).fill('Milk\nBread');
  await expect.poll(() => server.appleNotes?.[0]?.text).toBe('Shopping\nMilk\nBread');

  // A new note goes to where the others are.
  await list.getByRole('button', { name: 'New note' }).first().click();
  await expect(openNote(page).getByLabel('Title')).toBeFocused();
  await page.keyboard.type('Call the plumber');
  await expect.poll(() => server.appleNotes?.at(-1)?.text).toBe('Call the plumber');
  await openNote(page).getByRole('button', { name: 'Delete note' }).click();
  await expect.poll(() => server.appleNotes?.length).toBe(2);
});

test('a note that was changed on the phone is not overwritten without asking', async ({
  app,
  page,
  server,
}) => {
  const note = { id: 'shopping', text: 'Shopping\nMilk', readOnly: null };
  server.appleNotes = [note];
  await connect(app, page);
  await listOf(page)
    .getByRole('button', { name: /^Shopping/ })
    .click();
  const field = openNote(page).getByLabel('Note', { exact: true });
  await expect(field).toHaveValue('Milk');
  note.text = 'Shopping\nEggs';
  await field.fill('Milk and tea');
  const alert = openNote(page).getByRole('alert');
  await expect(alert).toContainText('changed in Apple Notes');
  expect(note.text).toBe('Shopping\nEggs');
  await alert.getByRole('button', { name: 'Keep mine' }).click();
  await expect.poll(() => note.text).toBe('Shopping\nMilk and tea');

  note.text = 'Shopping\nNothing';
  await field.fill('Milk, tea and jam');
  await alert.getByRole('button', { name: 'Use the other version' }).click();
  await expect(field).toHaveValue('Nothing');
  expect(note.text).toBe('Shopping\nNothing');
});

test('a change that can not be saved ends up in a note of its own', async ({ app, page, server }) => {
  server.appleNotes = [{ id: 'shopping', text: 'Shopping\nMilk', readOnly: null }];
  await connect(app, page);
  await listOf(page)
    .getByRole('button', { name: /^Shopping/ })
    .click();
  await expect(openNote(page).getByLabel('Note', { exact: true })).toHaveValue('Milk');
  server.appleNotes = null;
  await openNote(page).getByLabel('Note', { exact: true }).fill('Coffee');
  await app.run('Calendar');
  await expect(page.getByText('Your last change is a new note in RelayMail')).toBeVisible();
  await app.press('g', 'n');
  await expect(
    page.getByRole('region', { name: 'In RelayMail' }).getByRole('button', { name: /^Shopping/ }),
  ).toContainText('Coffee');
});

test('says why Apple Notes can not be connected', async ({ app, page }) => {
  await app.press('g', 'n');
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('needs a Mac');
});
