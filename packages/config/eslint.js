import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const noTauri = {
  regex: '^@tauri-apps/',
  message: 'Only apps/desktop may import Tauri. Add what you need to @relaymail/platform instead.',
};
const noAiSdk = {
  regex: '^(ai|@ai-sdk/.*|ollama-ai-provider-v2)(/.*)?$',
  message: 'Call AI through @relaymail/ai-core so the privacy policy always runs.',
};
const noTelemetry = {
  regex: '^@ai-sdk/otel',
  message: 'Registering AI telemetry would export prompts, which contain mail.',
};
const noGateway = {
  name: 'ai',
  importNames: ['gateway', 'createGateway'],
  message: 'The gateway would send mail through a third party.',
};

const restrictImports = (patterns, paths = []) => ({
  'no-restricted-imports': ['error', { patterns, paths }],
});

export default defineConfig(
  globalIgnores([
    '**/dist/**',
    '**/dist-app/**',
    '**/node_modules/**',
    '**/src-tauri/**',
    '**/.turbo/**',
    '**/playwright-report/**',
  ]),
  js.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: { parserOptions: { projectService: true } },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-misused-promises': ['error', { checksVoidReturn: { attributes: false } }],
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
    },
  },
  {
    files: ['**/*.{ts,tsx,js}'],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    rules: {
      // Logs could leak mail or keys. Use the redacting logger in apps/api.
      'no-console': 'error',
      ...restrictImports([noTauri, noAiSdk]),
    },
  },
  { files: ['apps/desktop/**', '**/apps/desktop/**'], rules: restrictImports([noAiSdk]) },
  {
    files: ['packages/ai-core/**', '**/packages/ai-core/**'],
    rules: restrictImports([noTauri, noTelemetry], [noGateway]),
  },
  { files: ['**/*.tsx', '**/use-*.ts'], extends: [reactHooks.configs.flat['recommended-latest']] },
);
