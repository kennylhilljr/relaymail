import { expect, test, type App } from './app';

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
