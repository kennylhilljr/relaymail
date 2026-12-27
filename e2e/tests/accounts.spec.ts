import { expect, test } from './app';
import { google } from './server';

test('an account with a password takes the place of the demo mail', async ({ app, page, server }) => {
  const mailboxes = page.getByRole('navigation', { name: 'Mailboxes' });
  const connect = page.getByRole('button', { name: 'Connect your mail' });
  await connect.click();
  await page.getByRole('button', { name: 'Set up', exact: true }).click();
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
  await settings.getByRole('button', { name: 'Set up', exact: true }).click();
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
  await settings.getByRole('button', { name: 'Sign in with Google' }).click();
  await expect(app.thread('Dinner on Friday?')).toBeVisible();
  await expect(page.getByText('Signed in to kim@example.com')).toBeVisible();
  expect(new URL(page.url()).search).toBe('');
});

test('a second Gmail account goes next to the first', async ({ app, page }) => {
  for (const email of ['kim@example.com', 'kim@studio.example']) {
    const settings = await app.openSettings('Accounts');
    await settings.getByRole('button', { name: 'Sign in with Google' }).click();
    await expect(page.getByText(`Signed in to ${email}`)).toBeVisible();
  }
  const mailboxes = page.getByRole('navigation', { name: 'Mailboxes' });
  await expect(mailboxes.getByRole('button', { name: 'kim@example.com' })).toBeVisible();
  await expect(mailboxes.getByRole('button', { name: 'kim@studio.example' })).toBeVisible();
});

test('Google can be set up in the settings, and goes on to its sign-in page', async ({
  app,
  page,
  server,
}) => {
  server.signIns = [];
  await app.open();
  const settings = await app.openSettings('Accounts');
  await settings.getByRole('button', { name: 'Set up sign-in with Google' }).click();
  const form = settings.getByRole('form', { name: 'Set up sign-in with Google' });
  await expect(form).toContainText('http://localhost:7993/api/oauth/gmail/callback');
  await form.getByLabel('Client ID').fill('123.apps.googleusercontent.com');
  await form.getByLabel('Client secret').fill('wrong');
  await form.getByRole('button', { name: 'Save and sign in' }).click();
  await expect(form.getByRole('alert')).toContainText('Google doesn’t know this client ID');
  await form.getByLabel('Client secret').fill('right');
  await form.getByRole('button', { name: 'Save and sign in' }).click();
  await expect(page.getByText('Signed in to kim@example.com')).toBeVisible();
});

test('Microsoft needs only an ID when RelayMail runs on this computer', async ({ app, page, server }) => {
  const settings = await app.openSettings('Accounts');
  await settings.getByRole('button', { name: 'Set up sign-in with Microsoft' }).click();
  const form = settings.getByRole('form', { name: 'Set up sign-in with Microsoft' });
  await expect(form).toContainText('Mobile and desktop applications');
  await form.getByLabel('Application (client) ID').fill('11111111-aaaa-4bbb-8ccc-222222222222');
  await form.getByRole('button', { name: 'Save and sign in' }).click();
  await expect(page.getByText(/^Signed in to/)).toBeVisible();
  expect(server.registered).toEqual({
    clientId: '11111111-aaaa-4bbb-8ccc-222222222222',
    clientSecret: null,
  });
});

test('a Gmail app password works the way Google shows it', async ({ app, page, server }) => {
  server.signIns = [];
  await app.open();
  const settings = await app.openSettings('Accounts');
  await settings.getByRole('button', { name: 'Use an app password' }).click();
  const form = page.getByRole('form', { name: 'Add an account' });
  await form.getByLabel('Your name').fill('Kim Rivera');
  await form.getByLabel('Email address').fill('kim@gmail.com');
  await form.getByLabel('Password').fill('ri ght');
  await form.getByRole('button', { name: 'Add account' }).click();
  await expect(page.getByText('Signed in to kim@gmail.com')).toBeVisible();
  expect(server.added).toMatchObject({ password: 'right', imap: { host: 'imap.gmail.com' } });
});

test('the accounts of Outlook sign in one after the other', async ({ app, page, server }) => {
  server.outlook = [
    { email: 'kim@example.com', provider: 'gmail' },
    { email: 'kim@studio.example', provider: 'gmail' },
    { email: 'noor@example.com', provider: 'gmail' },
    { email: 'kim@hotmail.com', provider: 'microsoft' },
    { email: 'kim@fastmail.com', provider: 'imap' },
  ];
  await app.open();
  const settings = await app.openSettings('Accounts');
  await settings.getByRole('button', { name: 'Find accounts' }).click();
  const list = settings.getByRole('list', { name: 'Accounts in Outlook' });
  await expect(list.getByRole('listitem')).toHaveCount(5);
  await expect(settings.getByRole('status')).toContainText('Set up the sign-in with Microsoft below');
  await expect(settings).toContainText('3 accounts can sign in now');
  await settings.getByRole('button', { name: 'Sign in to all' }).click();

  // The third person says no, and that ends it.
  await expect(settings.getByRole('alert')).toContainText('did not give RelayMail access');
  expect(server.asked).toEqual(['kim@example.com', 'kim@studio.example', 'noor@example.com']);
  await settings.getByRole('button', { name: 'Find accounts' }).click();
  await expect(list.getByText('Added')).toHaveCount(2);

  await list.getByRole('button', { name: 'Enter the password for kim@fastmail.com' }).click();
  const form = page.getByRole('form', { name: 'Add an account' });
  await expect(form.getByLabel('Email address')).toHaveValue('kim@fastmail.com');
  await form.getByLabel('Your name').fill('Kim Rivera');
  await form.getByLabel('Password').fill('right');
  await form.getByRole('button', { name: 'Add account' }).click();
  await expect(page.getByText('Signed in to kim@fastmail.com')).toBeVisible();
  // Nothing of the round before is left over.
  expect(server.asked).toHaveLength(3);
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
  await expect(settings.getByRole('button', { name: 'Set up', exact: true })).toBeDisabled();
  server.isRunning = true;
  await expect(settings.getByRole('button', { name: 'Set up', exact: true })).toBeEnabled({
    timeout: 10_000,
  });
  await expect(settings.getByRole('status')).toHaveCount(0);
});
