import { expect, it } from 'vitest';
import { CLOUD_MODELS, catalogModels, type CloudProviderId } from './catalog';

it.each(Object.keys(CLOUD_MODELS) as CloudProviderId[])('lists each %s model once', (provider) => {
  const models = catalogModels(provider);
  expect(new Set(models).size).toBe(models.length);
  expect(models.length).toBeGreaterThanOrEqual(2);
});
