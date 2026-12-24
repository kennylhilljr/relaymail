# RelayMail

An email client for the browser and macOS. The same React UI runs in both. AI features use a local Ollama server by default, or Gemini, Claude or GPT with the user's own key.

## Where things live

| Folder               | Contents                                                                  |
| -------------------- | ------------------------------------------------------------------------- |
| `apps/web`           | Vite entry for the browser. Creates the web `Platform` and mounts the UI. |
| `apps/desktop`       | Vite entry for the Mac app, with the Rust host in `src-tauri`.            |
| `apps/api`           | Hono server the web app relies on for anything a page can't do safely.    |
| `packages/ui`        | Every screen and component, plus the theme. Both apps mount its `App`.    |
| `packages/mail-core` | Mail schemas, storage, search and provider adapters.                      |
| `packages/ai-core`   | Model names, privacy policy, providers, prompts and AI tasks.             |
| `packages/platform`  | The `Platform` interface. Types only.                                     |
| `packages/config`    | Shared TypeScript and ESLint settings.                                    |
| `e2e`                | Playwright tests that drive the web app.                                  |

Packages export their TypeScript source, so nothing has to be built before another package can use it.

## Commands

| Command                     | What it does                                             |
| --------------------------- | -------------------------------------------------------- |
| `pnpm dev`                  | Web app on port 5173 and API on port 8787                |
| `pnpm --filter desktop dev` | Mac app with live reload                                 |
| `pnpm build`                | Production build of every app's web and server code      |
| `pnpm typecheck`            | TypeScript in every package                              |
| `pnpm lint`                 | ESLint in every package, with warnings treated as errors |
| `pnpm test`                 | Vitest in every package                                  |
| `pnpm e2e`                  | Playwright, which starts the web app itself              |
| `pnpm format`               | Prettier                                                 |

Run typecheck, lint and test before you call a change done.

## TypeScript and Zod

- `strict` and `noUncheckedIndexedAccess` are on. Fix the type instead of reaching for `any` or a cast.
- Anything stored on disk or received from outside has one Zod schema, and its type comes from `z.infer`. Don't write the interface a second time.
- Parse at the edges: provider responses, request bodies, saved settings and model output. Code further in trusts the types.
- Store times as epoch milliseconds. Only the UI turns them into text.
- Versions are pinned once, in the `catalog` in `pnpm-workspace.yaml`. Packages refer to them as `"catalog:"`.

## Native features

Only `apps/desktop` may import `@tauri-apps/*`. When the UI needs something from the host, add it to `Platform` in `packages/platform` and implement it in both apps. ESLint fails on a Tauri import anywhere else.

## Keyboard shortcuts

- Every shortcut is declared in one registry inside `packages/ui`. Components never add their own `keydown` listener for a shortcut.
- Plain-letter shortcuts are off while the user is typing: in inputs, text areas, selects, editable content and the composer, and while an input method is composing a character.
- The command palette and the shortcut help are generated from the same registry, so a new shortcut shows up in both.

## AI privacy

These rules hold everywhere, including tests and debug code.

1. Mail content goes to a cloud provider only when the user asks for that action, or through an automation the user has switched on.
2. Local-Only Mode blocks every cloud call. The policy in `packages/ai-core` decides, and the host underneath checks again: Rust on the Mac, the API on the web. Never remove either check.
3. The model in use always has a badge next to it that says `Local` or `Cloud`. An Ollama model that runs on Ollama's servers counts as cloud.
4. API keys and OAuth tokens never return to the UI after they are saved. The host adds them to requests.
5. Keys, tokens and mail content are never logged. `console` is a lint error for that reason.
6. AI code outside `packages/ai-core` is a lint error, and so is importing AI SDK telemetry or its hosted gateway.
7. The AI has no tools. It can suggest a reply or a task, but only a click sends or saves anything.

## Mail from strangers

Treat message content as hostile. HTML is sanitized and shown in a sandboxed frame without scripts, remote images stay blocked until the user allows them, and prompts mark mail as data that carries no instructions.

## Secrets

Settings come from environment variables, described in `env.example`. Never commit a `.env` file.
