import type { Locator } from '@playwright/test';
import { expect, test, type App } from './app';
import { google, type FakeServer } from './server';

const BUDGET = 'Q3 budget: where we landed';
const CLAUDE = 'anthropic/claude-haiku-5-5';

async function openBudget(app: App): Promise<void> {
  await app.thread(BUDGET).click();
  await expect(app.subject).toHaveText(BUDGET);
}

/** What a model wrote about the open conversation. */
const cardOf = (app: App, name: string) => app.reader.getByRole('region', { name, exact: true });

/** Has Claude do one kind of work, for a user with a key. */
async function chooseClaude(app: App, server: FakeServer, work: string): Promise<void> {
  server.keys.set('anthropic', 'any');
  const settings = await app.openSettings('Assistant');
  await settings.getByLabel(`Model for ${work}`).selectOption(CLAUDE);
  await app.press('Escape');
  await expect(settings).toHaveCount(0);
}

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('Not on screen');
  return box;
}

test('a summary can be read while it is written, and a click makes a task of it', async ({
  app,
  page,
  ollama,
  server,
}) => {
  ollama.pause = 200;
  await openBudget(app);
  await page.getByRole('button', { name: 'Summarize 4 messages' }).click();
  const summary = cardOf(app, 'Summary');
  await expect(summary.getByText(/^It is about .*Q3 budget/)).toBeVisible();
  await expect(summary).toHaveAttribute('aria-busy', 'true');
  await expect(summary.getByRole('button', { name: 'Model: llama3.2 Local' })).toBeVisible();

  const task = app.tasks.getByRole('listitem').filter({ has: page.locator('[value^="Answer"]') });
  await expect(summary).toHaveAttribute('aria-busy', 'false');
  await expect(task).toHaveCount(0);
  await summary.getByRole('button', { name: /^Add to Tasks: Answer/ }).click();
  await expect(task).toHaveCount(1);
  await expect(summary.getByRole('button', { name: /^Added to Tasks, show it: Answer/ })).toBeVisible();
  expect(ollama.chats).toHaveLength(1);
  expect(server.sentToCloud).toEqual([]);
});

test('an answer can be stopped, and what a text has so far stays', async ({ app, page, ollama }) => {
  ollama.pause = 100;
  await openBudget(app);
  await app.press('i');
  const summary = cardOf(app, 'Summary');
  await expect(summary.getByText(/^It is about/)).toBeVisible();
  await summary.getByRole('button', { name: 'Stop' }).click();
  await expect(summary).toHaveCount(0);
  await expect.poll(() => ollama.stopped).toBe(1);

  ollama.reply = () => 'One sentence after the other. '.repeat(20);
  await app.press('c');
  await app.composer.getByRole('button', { name: 'Write with AI' }).click();
  const bar = app.composer.getByRole('region', { name: 'Write with AI' });
  await expect(bar).toBeVisible();
  await page.keyboard.type('thank Priya');
  await bar.getByRole('button', { name: 'Write', exact: true }).click();
  const written = app.composer.getByRole('region', { name: 'Suggested text' });
  await expect(written).toContainText('One sentence');
  await bar.getByRole('button', { name: 'Stop' }).click();
  await expect(written).toHaveAttribute('aria-busy', 'false');
  await expect(written).toContainText('One sentence');
  await expect(bar.getByRole('button', { name: 'Use this text' })).toBeEnabled();
  await expect.poll(() => ollama.stopped).toBe(2);
});

test('a conversation with a summary can be left and opened again', async ({ app }) => {
  await openBudget(app);
  await app.press('i');
  const summary = cardOf(app, 'Summary');
  await expect(summary).toContainText('Nobody has answered yet.');
  await app.press('j');
  await expect(app.subject).not.toHaveText(BUDGET);
  // This time the summary is there before the mail is.
  await app.press('k');
  await expect(app.subject).toHaveText(BUDGET);
  await expect
    .poll(() => summary.evaluate((card) => card.checkVisibility({ opacityProperty: true })))
    .toBe(true);
  await app.press('j');
  await expect(app.subject).not.toHaveText(BUDGET);
});

test('a suggested reply opens in the composer, and only the user sends it', async ({ app, server }) => {
  server.accounts = [google];
  await app.open();
  await app.thread('Dinner on Friday?').click();
  await app.reader.getByRole('button', { name: 'Suggest replies' }).click();
  await cardOf(app, 'Suggested replies')
    .getByRole('button', { name: /^Agree/ })
    .click();
  await expect(app.composer.getByLabel('Message')).toContainText('Yes to Dinner on Friday?');
  expect(server.sent).toEqual([]);

  await app.composer.getByRole('button', { name: 'Send', exact: true }).click();
  await expect.poll(() => server.sent.length, { timeout: 20_000 }).toBe(1);
  expect(server.sent[0]?.html).toContain('Yes to Dinner on Friday?');
});

test('notes become a message, and undo brings the notes back', async ({ app, page, ollama }) => {
  await app.press('c');
  const message = app.composer.getByLabel('Message');
  await app.composer.getByRole('button', { name: 'Write with AI' }).click();
  const bar = app.composer.getByRole('region', { name: 'Write with AI' });
  await expect(bar.getByRole('radio', { name: 'Draft from bullet points' })).toBeChecked();
  await page.keyboard.type('- thank Priya');
  await app.press('Enter');
  await page.keyboard.type('ask for the room');
  await bar.getByRole('button', { name: 'Write', exact: true }).click();
  await expect(app.composer.getByRole('region', { name: 'Suggested text' })).toHaveText(
    'A text about your notes.',
  );
  expect(ollama.chats.at(-1)?.messages.at(-1)?.content).toContain('ask for the room');
  await expect(message).toContainText('thank Priya');

  await bar.getByRole('button', { name: 'Use this text' }).click();
  await expect(message).toContainText('A text about your notes.');
  await expect(message).not.toContainText('thank Priya');
  await app.press('ControlOrMeta+z');
  await expect(message).toContainText('thank Priya');
  await expect(message).not.toContainText('A text about your notes.');
});

test('a question gets an answer, and its source leads to the mail', async ({ app, page }) => {
  await app.press('q');
  const panel = page.getByRole('complementary', { name: 'Assistant' });
  await expect(panel.getByLabel('Question about your mail')).toBeFocused();
  await expect(panel.getByText('still being indexed')).toHaveCount(0, { timeout: 30_000 });
  await page.keyboard.type('What did Sarah say about the Q3 budget last week?');
  await app.press('Enter');
  await expect(panel.getByRole('region', { name: 'Answers' })).toContainText('The answer is in');
  const source = panel.getByRole('button', { name: /^Source 1: / });
  await source.click();
  await expect(app.subject).toHaveText(BUDGET);
  await expect(panel).toBeVisible();

  // Next to the panel, a window of this size has no room for the mail.
  await page.setViewportSize({ width: 1000, height: 800 });
  await expect(panel).toHaveCount(0);
  const before = await boxOf(app.list);
  await app.run('Ask about your mail');
  await expect(source).toBeVisible();
  expect(await boxOf(app.list)).toEqual(before);
  await source.click();
  await expect(panel).toHaveCount(0);
  await expect(app.subject).toHaveText(BUDGET);
});

test('in Local-Only Mode nothing goes to a cloud model, whatever was chosen before', async ({
  app,
  page,
  server,
}) => {
  const strangers: string[] = [];
  page.on('request', (request) => {
    const { protocol, hostname } = new URL(request.url());
    const isHere = hostname === 'localhost' || hostname === '127.0.0.1';
    if (protocol.startsWith('http') && !isHere) strangers.push(request.url());
  });
  await chooseClaude(app, server, 'Summaries and action items');
  const settings = await app.openSettings('Assistant');
  await settings.getByRole('switch', { name: 'Local-Only Mode' }).click();
  const claude = settings
    .getByLabel('Model for Summaries and action items')
    .locator('option', { hasText: 'claude-haiku-5-5' });
  await expect(claude).toBeDisabled();
  await expect.poll(() => server.policy?.localOnly).toBe(true);
  const before = server.sentToCloud.length;
  await app.press('Escape');

  await openBudget(app);
  await app.press('i');
  const summary = cardOf(app, 'Summary');
  await expect(summary).toContainText('Nobody has answered yet.');
  await summary.getByRole('button', { name: 'Model: llama3.2 Local' }).click();
  await expect(page.getByRole('menuitemcheckbox', { name: /^claude-haiku-5-5/ })).toBeDisabled();
  await app.press('Escape');

  await page.reload();
  await expect(app.rows.first()).toBeVisible({ timeout: 30_000 });
  await app.press('q');
  const panel = page.getByRole('complementary', { name: 'Assistant' });
  await expect(panel.getByRole('switch', { name: 'Local-Only Mode' })).toBeChecked();
  expect(server.sentToCloud).toHaveLength(before);
  expect(strangers).toEqual([]);
});

test('a cloud model gets mail after the user has agreed, and that is asked once', async ({
  app,
  page,
  server,
}) => {
  server.cloudText = JSON.stringify({ points: ['The budget is signed.'], decisions: [], actions: [] });
  await chooseClaude(app, server, 'Summaries and action items');
  const written = () => server.sentToCloud.filter(({ method }) => method === 'POST').length;
  const question = page.getByRole('dialog', { name: 'Send mail to Anthropic Claude?' });
  const summary = cardOf(app, 'Summary');
  await openBudget(app);
  await app.press('i');
  await expect(question.getByRole('region', { name: 'What is sent' })).toContainText(BUDGET);
  await question.getByRole('button', { name: 'Cancel' }).click();
  await expect(question).toHaveCount(0);
  await expect(summary).toHaveCount(0);
  expect(written()).toBe(0);

  await app.press('i');
  await question.getByRole('button', { name: 'Agree and send' }).click();
  await expect(summary).toContainText('The budget is signed.');
  await expect(summary.getByRole('button', { name: 'Model: claude-haiku-5-5 Cloud' })).toBeVisible();
  expect(written()).toBe(1);
  await summary.getByRole('button', { name: 'Write again' }).click();
  await expect.poll(written).toBe(2);
  await expect(question).toHaveCount(0);
});

test('a card says what helps when Ollama is away, and goes on when it is back', async ({ app, ollama }) => {
  await openBudget(app);
  await ollama.stop();
  await app.press('i');
  const summary = cardOf(app, 'Summary');
  await expect(summary.getByRole('alert')).toContainText('Can’t reach Ollama');
  const setUp = summary.getByRole('button', { name: 'Set up Ollama' });
  await setUp.click();
  const settings = app.page.getByRole('dialog', { name: 'Settings' });
  await expect(settings.getByText('Unreachable')).toBeVisible();
  await expect(settings).toContainText('ollama serve');

  await ollama.start();
  await settings.getByRole('button', { name: 'Check again' }).click();
  await expect(settings.getByText('Connected')).toBeVisible();
  await app.press('Escape');
  await expect(setUp).toBeFocused();
  await summary.getByRole('button', { name: 'Try again' }).click();
  await expect(summary).toContainText('Nobody has answered yet.');
});

test('a model that Ollama does not have is downloaded from here', async ({ app, page, ollama }) => {
  ollama.models = [];
  // Long enough for a look at every step.
  ollama.pause = 1200;
  const settings = await app.openSettings('AI models');
  await expect(settings).toContainText('None yet.');
  await settings.getByLabel('Download a model').fill('llama3.2');
  await app.press('Enter');
  await expect(settings.getByText('Pulling')).toBeVisible();
  const progress = settings.getByRole('progressbar', { name: 'Downloading llama3.2' });
  await expect(progress).toHaveAttribute('aria-valuenow', '40');
  const installed = settings.getByRole('list', { name: 'Installed models' });
  await expect(installed).toContainText('llama3.2');
  await expect(settings.getByText('Connected')).toBeVisible();

  // Somebody deletes the one that was chosen.
  ollama.models = [{ name: 'llama3.2' }, { name: 'qwen3:8b' }];
  await settings.getByRole('button', { name: 'Check again' }).click();
  await expect(installed).toContainText('qwen3:8b');
  await app.press('Escape');
  await app.openSettings('Assistant');
  await settings.getByLabel('Model for Summaries and action items').selectOption('ollama/qwen3:8b');
  await app.press('Escape');
  await expect(settings).toHaveCount(0);
  ollama.models = [{ name: 'llama3.2' }];
  ollama.pause = 0;
  await openBudget(app);
  await app.press('i');
  const summary = cardOf(app, 'Summary');
  await summary.getByRole('alert').getByRole('button', { name: 'Download qwen3:8b' }).click();
  await expect(installed).toContainText('qwen3:8b');
  await expect(page.getByText('qwen3:8b is ready.')).toBeVisible();
  await app.press('Escape');
  await summary.getByRole('button', { name: 'Try again' }).click();
  await expect(summary.getByRole('button', { name: 'Model: qwen3:8b Local' })).toBeVisible();
  await expect(summary).toContainText('Nobody has answered yet.');
});

test('a key that the provider refuses is not kept, and a good one never comes back', async ({
  app,
  page,
  server,
}) => {
  const settings = await app.openSettings('AI models');
  const field = settings.getByLabel('Key for Anthropic Claude', { exact: true });
  await field.fill('wrong');
  await app.press('Enter');
  await expect(settings.getByRole('alert')).toHaveText(
    'Anthropic Claude did not accept this key, so it was not kept.',
  );
  expect([...server.keys]).toEqual([]);

  await field.fill('only-the-server-knows');
  await app.press('Enter');
  await expect(settings.getByText('Key for Anthropic Claude saved')).toBeVisible();
  expect(server.keys.get('anthropic')).toBe('only-the-server-knows');
  await page.reload();
  await expect(app.rows.first()).toBeVisible({ timeout: 30_000 });
  await app.openSettings('AI models');
  await expect(settings.getByText('Key for Anthropic Claude saved')).toBeVisible();
  const kept = await page.evaluate(() => JSON.stringify(localStorage) + document.body.outerHTML);
  expect(kept).not.toContain('only-the-server-knows');
});

test('local models work without the RelayMail server', async ({ app, page, server }) => {
  server.isRunning = false;
  await page.reload();
  await expect(app.rows.first()).toBeVisible({ timeout: 30_000 });
  await openBudget(app);
  await app.press('i');
  const summary = cardOf(app, 'Summary');
  await expect(summary).toContainText('Nobody has answered yet.');
  await expect(summary.getByRole('button', { name: 'Model: llama3.2 Local' })).toBeVisible();
  const settings = await app.openSettings('AI models');
  await expect(settings).toContainText('The RelayMail server can’t be reached.');
  await expect(settings.getByLabel('Key for Anthropic Claude', { exact: true })).toBeDisabled();
});

test('new mail is sorted by a model after the user has switched that on', async ({
  app,
  page,
  ollama,
  server,
}) => {
  await page.clock.install();
  ollama.reply = () => JSON.stringify({ category: 'receipt', focused: false });
  const from = { name: 'Noor Haddad', email: 'noor@example.com' };
  const letter = (subject: string) => ({
    folder: 'inbox',
    fields: { from, subject, text: 'Hello.', read: false },
  });
  server.accounts = [google];
  await app.open();
  await expect(app.thread('Dinner on Friday?')).toBeVisible();
  server.letters = [letter('The first letter')];
  await page.clock.fastForward(61_000);
  await expect(app.thread('The first letter')).toBeVisible();
  expect(ollama.chats).toEqual([]);

  const settings = await app.openSettings('Assistant');
  const automatic = settings.getByRole('switch', { name: 'Sort new mail automatically' });
  await automatic.click();
  await expect(automatic).toBeChecked();
  await app.press('Escape');
  server.letters = [letter('The first letter'), letter('The second letter')];
  await page.clock.fastForward(61_000);
  await expect.poll(() => ollama.chats.length).toBe(1);
  await app.run('Receipts');
  await expect(app.thread('The second letter')).toBeVisible();
  await expect(app.thread('The first letter')).toHaveCount(0);

  // Whoever would get all new mail from now on has to be allowed to.
  await chooseClaude(app, server, 'Sorting');
  await app.openSettings('Assistant');
  await expect(automatic).not.toBeChecked();
  await automatic.click();
  const question = page.getByRole('dialog', { name: 'Send all new mail to Anthropic Claude?' });
  await question.getByRole('button', { name: 'Cancel' }).click();
  await expect(question).toHaveCount(0);
  await expect(automatic).not.toBeChecked();
});
