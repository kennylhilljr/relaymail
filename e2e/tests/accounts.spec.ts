import { expect, test } from './app';
import { google } from './server';

test('an account with a password takes the place of the demo mail', async ({ app, page, server }) => {
  const mailboxes = page.getByRole('navigation', { name: 'Mailboxes' });
  const connect = page.getByRole('button', { name: 'Connect your mail' });
  await connect.click();
  await page.getByRole('button', { name: 'Set up' }).click();
  const form = page.getByRole('form', { name: 'Add an account' });
  await form.getByLabel('Your name').fill('Kim Rivera');
  await form.getByLabel('Email address').fill('kim@fastmail.com');
  await form.getByLabel('Password').fill('wrong');
  await expect(form).toContainText('Fastmail wants an app password here.');
  await form.getByRole('button', { name: 'Add account' }).click();
  await expect(form.getByRole('alert')).toContainText('refused the user name or password');

  await form.getByLabel('Password').fill('right');
  await app.press('Enter');
  await expect(app.rows).toHaveCount(1);
  await expect(app.thread('Dinner on Friday?')).toBeVisible();
  await expect(connect).toHaveCount(0);
  expect(server.added).toEqual({
    name: 'Kim Rivera',
    email: 'kim@fastmail.com',
    password: 'right',
    username: 'kim@fastmail.com',
    imap: { host: 'imap.fastmail.com', port: 993, security: 'tls' },
    smtp: { host: 'smtp.fastmail.com', port: 465, security: 'tls' },
  });

  await page.getByRole('button', { name: 'Remove demo mail' }).click();
  await app.run('All mail');
  await expect(app.rows).toHaveCount(1);
  await expect(app.tasks.getByRole('listitem')).toHaveCount(0);
  await expect(mailboxes.getByRole('button', { name: 'Trips' })).toBeVisible();
});

test('a guessed server name can be corrected', async ({ app, page, server }) => {
  const settings = await app.openSettings('Accounts');
  await settings.getByRole('button', { name: 'Set up' }).click();
  const form = page.getByRole('form', { name: 'Add an account' });
  await form.getByLabel('Your name').fill('Kim Rivera');
  await form.getByLabel('Email address').fill('kim@example.com');
  await form.getByLabel('Password').fill('right');
  const incoming = form.getByRole('group', { name: 'Incoming mail (IMAP)' });
  await expect(incoming.getByLabel('Server')).toHaveValue('imap.example.com');
  await incoming.getByLabel('Server').fill('mail.example.com');
  await incoming.getByLabel('Port').fill('143');
  await incoming.getByLabel('Encryption').selectOption('STARTTLS');
  await form.getByRole('button', { name: 'Add account' }).click();
  await expect(app.thread('Dinner on Friday?')).toBeVisible();
  expect(server.added).toMatchObject({
    imap: { host: 'mail.example.com', port: 143, security: 'starttls' },
    smtp: { host: 'smtp.example.com', port: 465, security: 'tls' },
  });
});

test('signing in with Google leads back to the new inbox', async ({ app, page }) => {
  const settings = await app.openSettings('Accounts');
  await expect(settings.getByRole('button', { name: 'Sign in with Microsoft' })).toBeDisabled();
  await expect(settings).toContainText('needs a client ID from Microsoft first');
  await settings.getByRole('button', { name: 'Sign in with Google' }).click();
  await expect(app.thread('Dinner on Friday?')).toBeVisible();
  await expect(page.getByText('Signed in to kim@example.com')).toBeVisible();
  expect(new URL(page.url()).search).toBe('');
});

test('a sign-in that failed says why', async ({ page }) => {
  await page.goto('/?sign-in-error=denied');
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('did not give RelayMail access');
  expect(new URL(page.url()).search).toBe('');
});

test('an account that was signed out asks for it, and can be removed', async ({ app, page, server }) => {
  server.accounts = [google];
  server.isSignedOut = true;
  await page.reload();
  const mailboxes = page.getByRole('navigation', { name: 'Mailboxes' });
  await mailboxes.getByRole('button', { name: 'Sign in again' }).click();
  const card = page.getByRole('dialog').getByRole('listitem').filter({ hasText: 'kim@example.com' });
  await expect(card.getByRole('alert')).toHaveText('Google no longer accepts this sign-in.');
  await card.getByRole('button', { name: 'Remove account…' }).click();
  await card.getByRole('button', { name: 'Remove' }).click();
  await expect(card).toHaveCount(0);
  await app.press('Escape');
  await expect(mailboxes.getByRole('button', { name: 'kim@example.com' })).toHaveCount(0);
});

test('a change that the mail server refuses is taken back, and the user hears why', async ({
  app,
  page,
  server,
}) => {
  server.accounts = [google];
  server.refusal = 'This folder is read-only.';
  await app.open();
  await app.thread('Dinner on Friday?').click();
  await app.press('e');
  await expect(page.getByText('Your change was taken back')).toBeVisible();
  await expect(page.getByText('This folder is read-only.')).toBeVisible();
  await expect(app.thread('Dinner on Friday?')).toBeVisible();
});

test('without any account, writing leads to adding one', async ({ app, page }) => {
  const settings = await app.openSettings('Accounts');
  const cards = settings.getByRole('listitem');
  for (const left of [1, 0]) {
    await cards.first().getByRole('button', { name: 'Remove account…' }).click();
    await cards.first().getByRole('button', { name: 'Delete' }).click();
    await expect(cards).toHaveCount(left);
  }
  await app.press('Escape');
  await expect(page.getByRole('region', { name: 'Messages' })).toContainText('No account yet');
  await app.press('c');
  await expect(settings.getByRole('heading', { name: 'Add an account' })).toBeVisible();
});

test('without the server, nothing can be added until it is back', async ({ app, server }) => {
  server.isRunning = false;
  const settings = await app.openSettings('Accounts');
  await expect(settings.getByRole('status')).toContainText('can’t be reached');
  await expect(settings.getByRole('button', { name: 'Set up' })).toBeDisabled();
  server.isRunning = true;
  await expect(settings.getByRole('button', { name: 'Set up' })).toBeEnabled({ timeout: 10_000 });
  await expect(settings.getByRole('status')).toHaveCount(0);
});
