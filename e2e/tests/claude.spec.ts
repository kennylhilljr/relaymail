import { expect, test } from './app';

test('Claude gets answers only while the user allows it, and its drafts wait for a click', async ({
  app,
  page,
  server,
}) => {
  const settings = await app.openSettings('Assistant');
  const toggle = settings.getByRole('switch', { name: 'Let Claude use RelayMail' });
  await expect(toggle).not.toBeChecked();
  await expect(settings.getByText(/^claude mcp add/)).toHaveCount(0);
  expect(server.claudeVisits).toBe(0);

  await toggle.click();
  await expect(settings.getByText(/^claude mcp add/)).toHaveText(
    "claude mcp add --scope user relaymail -- '/opt/My Apps/node' /srv/index.mjs --claude=7993",
  );
  await expect(settings.getByText(/"mcpServers"/)).toBeVisible();
  await app.press('Escape');

  server.claudeAsks.push({ id: 'one', tool: 'search_mail', input: { query: 'budget' } });
  await expect.poll(() => server.claudeAnswers.length).toBe(1);
  expect(server.claudeAnswers[0]?.answer.text).toContain('Q3 budget: where we landed');

  const input = { to: ['sam@example.com'], subject: 'From Claude', text: 'Hi Sam' };
  server.claudeAsks.push({ id: 'two', tool: 'save_draft', input });
  await expect(page.getByText('Claude wrote a draft')).toBeVisible();
  await expect(app.composer).toHaveCount(0);
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(app.composer).toContainText('Hi Sam');
  await expect(app.composer).toContainText('sam@example.com');
  await expect.poll(() => server.claudeAnswers.length).toBe(2);
  expect(server.sent).toEqual([]);
});

test('Local-Only Mode ends the connection to Claude', async ({ app, page, server }) => {
  const settings = await app.openSettings('Assistant');
  await settings.getByRole('switch', { name: 'Let Claude use RelayMail' }).click();
  await expect.poll(() => server.claudeVisits).toBeGreaterThan(0);
  await settings.getByRole('switch', { name: 'Local-Only Mode' }).click();
  await expect(settings.getByText('Local-Only Mode is on, so Claude gets nothing.')).toBeVisible();
  await expect(settings.getByText(/^claude mcp add/)).toHaveCount(0);
  // One look may still have been under way.
  await page.waitForTimeout(300);
  const visits = server.claudeVisits;
  server.claudeAsks.push({ id: 'one', tool: 'search_mail', input: { query: 'budget' } });
  await page.waitForTimeout(2500);
  expect(server.claudeVisits).toBe(visits);
  expect(server.claudeAnswers).toEqual([]);
});
