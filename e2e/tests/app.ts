import { test as base, expect, type Locator, type Page } from '@playwright/test';
import { OllamaServer } from './ollama';
import { FakeServer } from './server';

/** The demo mailbox. Every test starts with a new browser profile, and so with the same mail. */
export class App {
  readonly list: Locator;
  readonly rows: Locator;
  readonly reader: Locator;
  readonly subject: Locator;
  readonly composer: Locator;
  readonly tasks: Locator;

  constructor(readonly page: Page) {
    this.list = page.locator('#thread-list');
    this.rows = this.list.getByRole('row');
    this.reader = page.getByRole('region', { name: 'Conversation' });
    this.subject = this.reader.getByRole('heading', { level: 2 });
    this.composer = page.locator('[data-composer]');
    this.tasks = page.getByRole('region', { name: 'Tasks' });
  }

  async open(): Promise<void> {
    await this.page.goto('/');
    await expect(this.rows.first()).toBeVisible({ timeout: 30_000 });
  }

  thread(subject: string): Locator {
    return this.rows.filter({ hasText: subject });
  }

  /** The row of the conversation that is highlighted now, also after the highlight has moved on. */
  async activeRow(): Promise<Locator> {
    const id = await this.list.getAttribute('aria-activedescendant');
    if (!id) throw new Error('No conversation is highlighted');
    return this.list.locator(`[id="${id}"]`);
  }

  async press(...keys: string[]): Promise<void> {
    for (const key of keys) await this.page.keyboard.press(key);
  }

  /** Runs a command or opens a place from the palette. */
  async run(command: string): Promise<void> {
    await this.press('ControlOrMeta+k');
    await this.page.getByPlaceholder('Type a command or a place').fill(command);
    await this.press('Enter');
    await expect(this.page.getByRole('dialog')).toHaveCount(0);
  }

  async openSettings(page: string): Promise<Locator> {
    await this.press('ControlOrMeta+,');
    const dialog = this.page.getByRole('dialog', { name: 'Settings' });
    await dialog.getByRole('navigation').getByRole('button', { name: page, exact: true }).click();
    return dialog;
  }
}

interface LayoutShift extends PerformanceEntry {
  value: number;
  sources: { node: Node | null }[];
}

/** From the next page load on, notes what moves without having been asked to. Only Chromium reports that. */
export async function watchShifts(page: Page): Promise<() => Promise<string[]>> {
  await page.addInitScript(() => {
    const shifts: string[] = [];
    Object.assign(window, { shifts });
    new PerformanceObserver((entries) => {
      for (const entry of entries.getEntries() as LayoutShift[]) {
        const moved = entry.sources.map(({ node }) => node?.textContent?.slice(0, 60) ?? 'something gone');
        if (entry.value > 0) shifts.push(`After ${Math.round(entry.startTime)} ms: ${moved.join(' | ')}`);
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });
  return () => page.evaluate(() => (window as unknown as { shifts: string[] }).shifts);
}

/** Playwright looks into mail frames with scripts of its own, and the sandbox reports that it stopped them. */
const OWN_NOISE = /^Blocked script execution in 'about:srcdoc'/;

/** Opens the app, and fails when anything ends up in the console as an error. */
export const test = base.extend<{ ollama: OllamaServer; server: FakeServer; app: App }>({
  ollama: async ({ page }, use) => {
    // The one that may run on this computer is none of the tests' business.
    await page.route(/^http:\/\/(?:localhost|127\.0\.0\.1):11434\//, (route) => route.abort());
    const ollama = new OllamaServer();
    await ollama.start();
    await use(ollama);
    await ollama.stop();
  },
  server: [
    async ({ page, ollama }, use) => {
      const server = new FakeServer();
      server.policy = { localOnly: false, ollamaBaseUrl: ollama.url };
      await page.route('/api/**', (route) => server.answer(route));
      await use(server);
    },
    { auto: true },
  ],
  app: async ({ page, ollama }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() !== 'error' || OWN_NOISE.test(message.text())) return;
      // The browser reports every server that is away, and a page can't keep it from doing so.
      if (!message.location().url.startsWith(ollama.url)) errors.push(message.text());
    });
    const app = new App(page);
    await app.open();
    await use(app);
    expect(errors).toEqual([]);
  },
});

export { expect };
