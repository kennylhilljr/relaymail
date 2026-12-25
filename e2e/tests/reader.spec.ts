import { expect, test, type App } from './app';
import { google } from './server';

async function openNewsletter(app: App) {
  await app.run('Newsletters');
  await app.thread('Why the Gulf is slow again').click();
  await expect(app.subject).toHaveText('Why the Gulf is slow again');
  const frame = app.reader.locator('iframe');
  await expect(frame.contentFrame().getByRole('link', { name: 'Unsubscribe' })).toBeVisible();
  return frame;
}

test('mail can’t run scripts, and loads pictures only when asked', async ({ app, page }) => {
  const loaded: string[] = [];
  page.on('request', (request) => loaded.push(request.url()));
  const frame = await openNewsletter(app);
  await expect(frame).toHaveAttribute('sandbox', /^(?!.*allow-scripts)/);
  expect(loaded.filter((url) => /\/demo\/|track/.test(url))).toEqual([]);

  await app.reader.getByRole('button', { name: 'Show pictures' }).click();
  await expect.poll(() => loaded.some((url) => url.includes('/demo/'))).toBe(true);
  expect(loaded.filter((url) => url.includes('track'))).toEqual([]);
});

test('pictures from a trusted sender stay hidden in Spam, where the address may be forged', async ({
  app,
  page,
  server,
}) => {
  const asked: string[] = [];
  await page.route('https://pictures.example/**', (route) => {
    asked.push(route.request().url());
    return route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" />',
    });
  });
  const letter = (folder: string, subject: string) => {
    const html = `<p>${subject}</p><img src="https://pictures.example/${folder}.svg" width="90" height="90">`;
    return { folder, fields: { from: { name: 'Shop', email: 'news@shop.example' }, subject, html } };
  };
  server.accounts = [google];
  server.letters = [letter('inbox', 'Winter sale'), letter('spam', 'You have won')];
  await app.open();
  await app.thread('Winter sale').click();
  await app.reader.getByRole('button', { name: 'Always show from news@shop.example' }).click();
  await expect.poll(() => asked).toEqual(['https://pictures.example/inbox.svg']);

  await app.press('/');
  await page.keyboard.type('in:spam won');
  await app.thread('You have won').click();
  await expect(app.reader.getByRole('button', { name: 'Show pictures' })).toBeVisible();
  await expect(app.reader.getByRole('button', { name: /^Always show/ })).toHaveCount(0);
  expect(asked).toHaveLength(1);
});

test('a long name doesn’t push the sender’s address out of sight', async ({ app, server }) => {
  const from = { name: 'Your bank, customer service, '.repeat(12), email: 'somebody.else@attacker.example' };
  server.accounts = [google];
  server.letters = [{ folder: 'inbox', fields: { from, subject: 'Please confirm' } }];
  await app.open();
  await app.thread('Please confirm').click();
  const address = app.reader.getByText(from.email, { exact: true });
  await expect(address).toBeVisible();
  const missing = await address.evaluate(({ scrollWidth, clientWidth }) => scrollWidth - clientWidth);
  expect(missing).toBeLessThanOrEqual(0);
});

test('spam stays out of the conversation it claims to belong to', async ({ app, page, server }) => {
  const fields = {
    threadId: 'gmail-1/1',
    from: { name: 'Table service', email: 'pay@evil.example' },
    subject: 'Re: Dinner on Friday?',
    text: 'Pay for the table first.',
    read: false,
  };
  server.accounts = [google];
  server.letters = [{ folder: 'spam', fields }];
  await app.open();
  const row = app.thread('Dinner on Friday?');
  await expect(row).toContainText('Are you free at seven?');
  await row.click();
  const messages = app.reader.getByRole('article');
  await expect(messages).toHaveCount(1);
  await app.press('r');
  await expect(app.composer).toContainText('Noor Haddad');

  await expect(app.reader).toContainText('1 message is in Spam');
  await app.reader.getByRole('button', { name: 'Show', exact: true }).click();
  const spam = messages.filter({ hasText: 'pay@evil.example' });
  await expect(spam).toContainText('Pay for the table first.');
  await spam.getByRole('button', { name: 'More for this message' }).click();
  await page.getByRole('menuitem', { name: 'Move to Inbox' }).click();
  await expect(app.reader).not.toContainText('1 message is in Spam');
  await expect(messages).toHaveCount(2);
});

test('deleting spam leaves the conversation it claims to belong to alone', async ({ app, page, server }) => {
  const from = { name: 'Table service', email: 'pay@evil.example' };
  server.accounts = [google];
  server.letters = [
    { folder: 'spam', fields: { threadId: 'gmail-1/1', from, subject: 'Re: Dinner on Friday?' } },
  ];
  await app.open();
  const mailboxes = page.getByRole('navigation', { name: 'Mailboxes' });
  const spam = mailboxes.getByRole('button', { name: /^Spam/ });
  // The two demo accounts have one as well, and come first.
  await expect(spam).toHaveCount(3);
  await spam.last().click();
  const row = app.thread('Dinner on Friday?');
  await expect(row).toContainText('Table service');
  await row.click();
  await app.press('#');
  await expect(row).toHaveCount(0);
  const inboxes = mailboxes.getByRole('button', { name: /^Inbox/ });
  await inboxes.first().click();
  await expect(row).toContainText('Noor Haddad');
  await row.click();
  await expect(app.reader).toContainText('1 message is in Trash');
});

test('the message is shown at its full height', async ({ app }) => {
  const frame = await openNewsletter(app);
  const missing = () =>
    frame.evaluate((element: HTMLIFrameElement) => {
      const page = element.contentDocument?.documentElement;
      return page ? page.scrollHeight - element.clientHeight : Infinity;
    });
  await expect.poll(missing).toBeLessThanOrEqual(0);
});

test('a long message starts at its subject, also the second time', async ({ app }) => {
  await openNewsletter(app);
  await app.press('k');
  await expect(app.subject).not.toHaveText('Why the Gulf is slow again');
  await app.press('j');
  await expect(app.subject).toHaveText('Why the Gulf is slow again');
  await expect(app.subject).toBeInViewport();
});

test('shortcuts and links work from inside a message', async ({ app, page, context }) => {
  await context.route('https://example.com/**', (route) => route.fulfill({ body: 'Outside' }));
  const frame = await openNewsletter(app);
  const opened = context.waitForEvent('page');
  await frame.contentFrame().getByRole('link', { name: 'Unsubscribe' }).click();
  expect((await opened).url()).toBe('https://example.com/unsubscribe');
  await page.bringToFront();

  await frame
    .contentFrame()
    .locator('body')
    .click({ position: { x: 4, y: 4 } });
  await app.press('e');
  await expect(page.getByText('Archived', { exact: true })).toBeVisible();
});
