import { expect, it } from 'vitest';
import { createApp } from './app';
import { loadConfig } from './config';

it('answers the health check', async () => {
  const response = await createApp().request('/api/health');
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ ok: true });
});

it('listens on this machine only, on 8787 by default', () => {
  expect(loadConfig({})).toEqual({ host: '127.0.0.1', port: 8787 });
});

it('names the setting that is wrong', () => {
  expect(() => loadConfig({ RELAYMAIL_API_PORT: 'web' })).toThrow(/RELAYMAIL_API_PORT/);
});
