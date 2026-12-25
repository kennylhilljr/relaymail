import { App, expect, test } from './app';

test.use({ serviceWorkers: 'allow' });

test('the app opens without its server from the second time on', async ({ page, context, server }) => {
  const app = new App(page);
  await app.open();
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  server.isRunning = false;
  await context.setOffline(true);
  await page.reload();
  await expect(app.rows.first()).toBeVisible({ timeout: 30_000 });
});
