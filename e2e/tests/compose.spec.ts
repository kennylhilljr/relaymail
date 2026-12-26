import type { BrowserContext, Page } from '@playwright/test';
import { App, expect, test } from './app';
import { google, PIXEL, type FakeServer } from './server';

async function write(app: App, subject: string): Promise<void> {
  await app.press('c');
  await app.composer.getByLabel('To', { exact: true }).fill('priy');
  await app.press('Enter');
  await expect(app.composer.getByLabel('Remove Priya Nair')).toBeVisible();
  await app.composer.getByLabel('Subject').fill(subject);
  await app.composer.getByLabel('Message').click();
  await app.page.keyboard.type('See you at eight.');
}

async function openAnotherTab(context: BrowserContext, server: FakeServer): Promise<App> {
  const other = new App(await context.newPage());
  await other.page.route('**/api/**', (route) => server.answer(route));
  await other.open();
  return other;
}

/** Whether the browser would ask before it closes the page. */
const asksBeforeClosing = (page: Page) =>
  page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));

test('a message can be taken back, and goes out when it is not', async ({ app, page }) => {
  const settings = await app.openSettings('Mail');
  await settings.getByRole('slider', { name: 'Seconds to undo' }).press('Home');
  await expect(settings.getByText('5 sec')).toBeVisible();
  await app.press('Escape');

  await write(app, 'Breakfast on Friday');
  await app.press('ControlOrMeta+Enter');
  await expect(app.composer).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(app.composer.getByLabel('Subject')).toHaveValue('Breakfast on Friday');
  await expect(app.composer.getByLabel('Message')).toContainText('See you at eight.');
  await expect(app.composer.getByLabel('Remove Priya Nair')).toBeVisible();

  await app.composer.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText('Message sent')).toBeVisible({ timeout: 15_000 });
  await app.press('g', 't');
  await expect(app.rows.first()).toContainText('Breakfast on Friday');
});

test('an undo that comes too late says so, and the message is followed to its end', async ({
  app,
  page,
  server,
}) => {
  let arrive: () => void = () => undefined;
  server.delivery = new Promise((resolve) => (arrive = resolve));
  server.accounts = [google];
  await app.open();
  await write(app, 'Breakfast on Friday');
  await app.composer.getByLabel('From').selectOption({ label: 'Kim Rivera (kim@example.com)' });
  await app.composer.getByRole('button', { name: 'Send', exact: true }).click();
  await expect
    .poll(() => server.sent, { timeout: 20_000 })
    .toMatchObject([{ subject: 'Breakfast on Friday' }]);

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('Too late, the message is being sent…')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0);
  arrive();
  await expect(page.getByText('Message sent')).toBeVisible();
});

test('a message without an answer may have gone out, and is not called sent', async ({
  app,
  page,
  server,
  context,
}) => {
  server.accounts = [google];
  await app.open();
  await write(app, 'Breakfast on Friday');
  await app.composer.getByLabel('From').selectOption({ label: 'Kim Rivera (kim@example.com)' });
  server.isRunning = false;
  await app.composer.getByRole('button', { name: 'Send', exact: true }).click();
  const waiting = page.getByText('Your message goes out when there is a connection.');
  await expect(waiting).toBeVisible({ timeout: 20_000 });

  const second = await openAnotherTab(context, server);
  await second.press('g', 'c');
  const item = second.page.getByRole('listitem').filter({ hasText: 'Breakfast on Friday' });
  await item.getByRole('button', { name: 'Edit' }).click();
  await expect(second.composer.getByLabel('Subject')).toHaveValue('Breakfast on Friday');
  await expect(second.page.getByText('this message may have gone out')).toBeVisible();
  await expect(waiting).toBeHidden({ timeout: 5000 });
  await expect(page.getByText('Message sent')).toHaveCount(0);
});

test('an edit that comes too late does not hide that the message still waits', async ({
  app,
  page,
  server,
}) => {
  await page.clock.install();
  server.accounts = [google];
  await app.open();
  await write(app, 'Breakfast on Friday');
  await app.composer.getByLabel('From').selectOption({ label: 'Kim Rivera (kim@example.com)' });
  server.isRunning = false;
  await app.composer.getByRole('button', { name: 'Send', exact: true }).click();
  const waiting = page.getByText('Your message goes out when there is a connection.');
  await expect(waiting).toBeVisible({ timeout: 20_000 });

  // The next try reaches the server, and then the connection breaks again.
  let breakOff: () => void = () => undefined;
  server.delivery = new Promise((resolve) => (breakOff = resolve));
  server.isRunning = true;
  await app.press('g', 'c');
  await page.clock.fastForward(31_000);
  await expect(waiting).toBeHidden();
  await expect.poll(() => server.sent.length).toBe(1);
  const item = page.getByRole('listitem').filter({ hasText: 'Breakfast on Friday' });
  await item.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByText('Too late, the message is being sent…')).toBeVisible();
  server.isRunning = false;
  breakOff();
  await expect(waiting).toBeVisible();
});

test('a reply that is started in the list opens in sight, however long the message is', async ({
  app,
  page,
}) => {
  await app.run('No reading pane');
  await page.getByLabel('Search mail').fill('Why the Gulf is slow again');
  await expect(app.thread('Why the Gulf is slow again')).toBeVisible();
  await app.press('Enter', 'r');
  await expect(app.composer.getByLabel('Message')).toBeFocused();
  await expect(app.composer.getByLabel('Message')).toBeInViewport();
});

test('what is typed after the palette was closed goes into the message again', async ({ app, page }) => {
  await write(app, 'Breakfast on Friday');
  await app.press('ControlOrMeta+k');
  await expect(page.getByPlaceholder('Type a command or a place')).toBeFocused();
  await app.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.keyboard.type(' Bring Tom.');
  await expect(app.composer.getByLabel('Message')).toContainText('See you at eight. Bring Tom.');
});

test('two quick clicks on Send are one message', async ({ app, page }) => {
  await write(app, 'Breakfast on Friday');
  await app.composer.getByRole('button', { name: 'Send', exact: true }).evaluate((button: HTMLElement) => {
    button.click();
    button.click();
  });
  await expect(app.composer).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(1);
});

test('a message waits for its time under Scheduled, and then for a connection', async ({
  app,
  page,
  server,
}) => {
  await page.clock.install();
  server.accounts = [google];
  await app.open();
  await write(app, 'Good morning');
  await app.composer.getByLabel('From').selectOption({ label: 'Kim Rivera (kim@example.com)' });
  await app.composer.getByRole('button', { name: 'Send later' }).click();
  await expect(page.getByText('RelayMail has to be open at that time.')).toBeVisible();
  await page.getByRole('button', { name: /^Tomorrow morning/ }).click();
  await expect(app.composer).toHaveCount(0);
  await app.press('g', 'c');
  await expect(page.getByRole('listitem').filter({ hasText: 'Good morning' })).toContainText('Tomorrow');

  server.isRunning = false;
  await page.clock.fastForward('48:00:00');
  await expect(page.getByText('“Good morning” has not left yet')).toBeVisible();
  server.isRunning = true;
  await page.clock.fastForward(31_000);
  await expect(page.getByText('Message sent')).toBeVisible();
});

test('it asks before a message goes out without what it needs', async ({ app }) => {
  await app.press('c');
  await app.composer.getByLabel('Subject').fill('The report');
  await app.composer.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(app.composer.getByRole('alert')).toHaveText('Add at least one recipient.');

  await app.composer.getByLabel('To', { exact: true }).fill('dana@');
  await app.composer.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(app.composer.getByRole('alert')).toContainText('“dana@” is not an email address.');
  await app.composer.getByLabel('Remove dana@').click();

  await app.composer.getByLabel('To', { exact: true }).fill('dana@harborline.example');
  await app.composer.getByLabel('Message').click();
  await app.page.keyboard.type('The numbers are attached.');
  await app.composer.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(app.composer.getByRole('alert')).toContainText('nothing is attached');
});

test('a file that is still being read is not left behind', async ({ app, page }) => {
  // Large files take this long.
  await page.evaluate(() => {
    window.FileReader = class extends FileReader {
      override readAsDataURL(file: Blob): void {
        setTimeout(() => super.readAsDataURL(file), 1000);
      }
    };
  });
  const attach = (name: string) =>
    app.composer
      .getByLabel('Files to attach')
      .setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from('One. Two.') });
  await write(app, 'The plan');
  await attach('plan.txt');
  await app.composer.getByRole('button', { name: 'Save and close' }).click();
  await app.press('g', 'd');
  const draft = page.getByRole('button', { name: 'The plan' });
  await expect(draft.getByLabel('Has attachments')).toBeVisible();
  await draft.click();
  const files = app.composer.getByRole('list', { name: 'Attached files' });
  await expect(files).toContainText('plan.txt');

  await attach('map.txt');
  await app.composer.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(app.composer.getByRole('alert')).toContainText('still being added');
  await expect(app.composer).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(files).toContainText('map.txt');
});

test('files, pictures and templates end up in the message', async ({ app, page }) => {
  await app.press('c');
  await app.composer
    .getByLabel('Files to attach')
    .setInputFiles({ name: 'plan.txt', mimeType: 'text/plain', buffer: Buffer.from('One. Two.') });
  await expect(app.composer.getByRole('list', { name: 'Attached files' })).toContainText('plan.txt');

  await app.composer
    .getByLabel('Pictures to insert')
    .setInputFiles({ name: 'dot.png', mimeType: 'image/png', buffer: Buffer.from(PIXEL, 'base64') });
  await expect(app.composer.getByLabel('Message').locator('img[src^="data:"]')).toHaveCount(1);
  // Browsers can't show this one in the text.
  await app.composer
    .getByLabel('Pictures to insert')
    .setInputFiles({ name: 'photo.heic', mimeType: 'image/heic', buffer: Buffer.from('ftypheic') });
  await expect(app.composer.getByRole('list', { name: 'Attached files' })).toContainText('photo.heic');
  await expect(app.composer.getByLabel('Message').locator('img[src^="data:"]')).toHaveCount(1);
  await app.composer.getByLabel('Message').evaluate((editor) => {
    const clipboardData = new DataTransfer();
    clipboardData.items.add(new File(['One. Two.'], 'terms.pdf', { type: 'application/pdf' }));
    editor.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  });
  await expect(app.composer.getByRole('list', { name: 'Attached files' })).toContainText('terms.pdf');

  await app.composer.getByRole('button', { name: 'Templates' }).click();
  await page.getByRole('menuitem', { name: 'Got it' }).click();
  await expect(app.composer.getByLabel('Message')).toContainText('I will get back to you');
});

test('a forwarded message keeps the pictures in its text', async ({ app, server }) => {
  const html = '<p>This is how you find us:</p><img src="cid:map@mail" alt="Map">';
  const map = { id: '2', name: 'map.png', mimeType: 'image/png', size: 70, contentId: 'map@mail' };
  server.accounts = [google];
  server.letters = [{ folder: 'inbox', fields: { subject: 'Our new office', html, attachments: [map] } }];
  await app.open();
  await app.thread('Our new office').click();
  await app.press('f');
  await app.composer.getByRole('button', { name: 'Quoted text with 1 picture' }).click();
  const quote = app.composer.locator('iframe').contentFrame();
  await expect(quote.getByAltText('Map')).toHaveAttribute('src', `data:image/png;base64,${PIXEL}`);

  await app.composer.getByLabel('To', { exact: true }).fill('dana@harborline.example');
  await app.composer.getByRole('button', { name: 'Send', exact: true }).click();
  await expect.poll(() => server.sent.length, { timeout: 20_000 }).toBe(1);
  const [sent] = server.sent;
  expect(sent?.attachments).toMatchObject([{ name: 'map.png', base64: PIXEL }]);
  expect(sent?.html).toContain(`cid:${sent?.attachments[0]?.contentId}`);
});

test('a message can be forwarded when the pictures in its text are out of reach', async ({
  app,
  page,
  server,
}) => {
  const html = '<p>This is how you find us:</p><img src="cid:map@mail" alt="Map">';
  const map = { id: '2', name: 'map.png', mimeType: 'image/png', size: 70, contentId: 'map@mail' };
  server.accounts = [google];
  server.letters = [{ folder: 'inbox', fields: { subject: 'Our new office', html, attachments: [map] } }];
  await app.open();
  await app.thread('Our new office').click();
  server.isRunning = false;
  await app.press('f');
  await expect(app.composer.getByLabel('Subject')).toHaveValue('Fwd: Our new office');
  await expect(page.getByText('Some pictures in the text could not be loaded')).toBeVisible();
  await app.composer.getByRole('button', { name: 'Quoted text' }).click();
  const quote = app.composer.locator('iframe').contentFrame();
  await expect(quote.getByText('This is how you find us:')).toBeVisible();
  await expect(quote.getByAltText('Map')).toHaveCount(0);
});

test('a message that waits for a connection is not forgotten when the page is loaded again', async ({
  app,
  page,
  server,
}) => {
  server.accounts = [google];
  await app.open();
  await write(app, 'Breakfast on Friday');
  await app.composer.getByLabel('From').selectOption({ label: 'Kim Rivera (kim@example.com)' });
  server.isRunning = false;
  await app.composer.getByRole('button', { name: 'Send', exact: true }).click();
  const waiting = page.getByText('Your message goes out when there is a connection.');
  await expect(waiting).toBeVisible({ timeout: 20_000 });

  await page.reload();
  await expect(app.rows.first()).toBeVisible({ timeout: 30_000 });
  await expect(waiting).toBeVisible();
  // Browsers only ask when the page has been used.
  await app.press('j');
  const question = page.waitForEvent('dialog');
  await page.close({ runBeforeUnload: true });
  await (await question).dismiss();
});

test('a scheduled message that could not be sent says so, and can be sent again', async ({
  app,
  page,
  server,
}) => {
  server.accounts = [google];
  server.refusal = 'Nobody has this address.';
  await app.open();
  await write(app, 'Good morning');
  await app.composer.getByLabel('From').selectOption({ label: 'Kim Rivera (kim@example.com)' });
  await app.composer.getByRole('button', { name: 'Send later' }).click();
  await page.getByRole('button', { name: /^Tomorrow morning/ }).click();
  await app.press('g', 'c');
  const item = page.getByRole('listitem').filter({ hasText: 'Good morning' });
  await item.getByRole('button', { name: 'Send now' }).click();
  await expect(page.getByText('“Good morning” was not sent')).toBeVisible();
  await expect(page.getByText('Nobody has this address. The message is under Scheduled.')).toBeVisible();

  server.refusal = null;
  await item.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Message sent')).toBeVisible();
});

test('the browser asks before it closes a tab while a message has not left yet', async ({
  app,
  page,
  server,
  context,
}) => {
  const other = await openAnotherTab(context, server);
  await write(app, 'Breakfast on Friday');
  await app.composer.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
  const question = page.waitForEvent('dialog');
  await page.close({ runBeforeUnload: true });
  const dialog = await question;
  expect(dialog.type()).toBe('beforeunload');
  await dialog.dismiss();
  await expect.poll(() => asksBeforeClosing(other.page)).toBe(true);

  await expect(page.getByText('Message sent')).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => asksBeforeClosing(other.page)).toBe(false);
  await page.close({ runBeforeUnload: true });
  await expect.poll(() => page.isClosed()).toBe(true);
});

test('starting over does not ask about a message that has not left yet', async ({ app, page }) => {
  page.on('dialog', (dialog) => void dialog.dismiss());
  await write(app, 'Breakfast on Friday');
  await app.composer.getByRole('button', { name: 'Send', exact: true }).click();
  const settings = await app.openSettings('Data');
  await settings.getByRole('button', { name: 'Start over…' }).click();
  await settings.getByRole('button', { name: 'Delete everything here' }).click();
  await expect(settings).toHaveCount(0);
  await expect(app.rows.first()).toBeVisible({ timeout: 30_000 });
});
