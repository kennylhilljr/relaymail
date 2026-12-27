# RelayMail

An email client for the browser and macOS. The same React UI runs in both. The assistant uses a local Ollama server by default, or Gemini, Claude or GPT with the user's own key.

## Where things live

| Folder               | Contents                                                                  |
| -------------------- | ------------------------------------------------------------------------- |
| `apps/web`           | Vite entry for the browser. Creates the web `Platform` and mounts the UI. |
| `apps/desktop`       | Vite entry for the Mac app, with the Rust host in `src-tauri`.            |
| `apps/api`           | Hono server the web app relies on for anything a page can't do safely.    |
| `packages/ui`        | Every screen and component, plus the theme. Both apps mount its `App`.    |
| `packages/mail-core` | Mail schemas, storage, search and provider adapters.                      |
| `packages/ai-core`   | AI settings, prompts, and picking the mail that fits a model's context.   |
| `packages/platform`  | The `Platform` interface. Types only.                                     |
| `packages/config`    | Shared TypeScript and ESLint settings.                                    |
| `e2e`                | Playwright tests that drive a production build of the web app.            |

Packages export their TypeScript source, so nothing has to be built before another package can use it.

`apps/web/worker` is the service worker that lets the web app open without its server. Only production builds have it. The browser tests block it, because Playwright can't answer the requests it makes, and only `offline.spec.ts` turns it on.

## Commands

| Command                     | What it does                                             |
| --------------------------- | -------------------------------------------------------- |
| `pnpm start`                | The finished app on port 7993, built first if needed     |
| `pnpm dev`                  | Web app on port 5173 and API on 7993, with live reload   |
| `pnpm --filter desktop dev` | Mac app with live reload                                 |
| `pnpm build`                | Production build of every app's web and server code      |
| `pnpm typecheck`            | TypeScript in every package                              |
| `pnpm lint`                 | ESLint in every package, with warnings treated as errors |
| `pnpm test`                 | Vitest in every package                                  |
| `pnpm e2e`                  | Playwright, which builds the web app and serves it       |
| `pnpm format`               | Prettier                                                 |

Run typecheck, lint and test before you call a change done. After a change to the UI, run the browser tests too. They use the production build on port 4173, because only that one has the content security policy. The reader tests also run in WebKit, which is what the Mac app shows mail in.

## TypeScript and Zod

- `strict` and `noUncheckedIndexedAccess` are on. Fix the type instead of reaching for `any` or a cast.
- Anything stored on disk or received from outside has one Zod schema, and its type comes from `z.infer`. Don't write the interface a second time.
- Parse at the edges: provider responses, request bodies, saved settings and model output. Code further in trusts the types.
- Store times as epoch milliseconds. Only the UI turns them into text.
- Versions are pinned once, in the `catalog` in `pnpm-workspace.yaml`. Packages refer to them as `"catalog:"`.

## Inside packages/ui

- `app` starts everything and holds the actions, `state` holds the Zustand stores, and every other folder is a part of the screen.
- Mail and folders come from hooks in `app/queries.ts`. What is open or selected is in `state/ui.ts`, and what the user chose is in `state/settings.ts`.
- Components never write to the store. They call an action from `useRuntime()`, so that undo, notices and other tabs keep working.
- The basic controls in `components/ui` are written on Radix in the style of shadcn. There is no `components.json`, so the shadcn generator doesn't work here. Start from the closest control that exists.
- Colors come from the tokens in `styles/theme.css`, which have a light and a dark value.

## Mail accounts

- `packages/mail-core/src/adapters` has one adapter per provider, all behind `MailAdapter` in `types.ts`. The engine, the store and the UI know nothing else about a provider.
- Real accounts run in `apps/api`, the only place with passwords and tokens. The apps use `createRemoteAdapter`, which passes every operation on to the server. Code that only the server needs is exported from `@relaymail/mail-core/providers`.
- Errors are one of the classes in `types.ts`. They decide what happens next: try again, sign in again, start over, or give up on this one change. An `UncertainError` stands for a message that may have gone out, and only the user can check that.
- The app repeats a request when it can't know whether the first one arrived. Applying a change twice has to be harmless, and `sent-log.ts` makes sure a message goes out once.
- What RelayMail is registered as at Google and Microsoft can be saved in the app. It goes into the vault, counts without a restart and goes before the environment variables. The client secret follows the same rule as a token: it never returns to the UI and is never logged.
- Tests use the fake identity server and the in-memory mail servers in `apps/api/src/testing`. They never touch a real account.

## Calendar and notes

- Events, tasks and notes are RelayMail's own and live in the store. Change one with `engine.change`, which edits it in a single step. Saving a whole old copy would overwrite what another tab has done.
- Undo takes back one step and leaves later edits alone, so it compares what is stored with what it wrote.
- Apple has no API for notes. `apps/api/src/apple-notes.ts` has `osascript` run one constant script and passes the request as JSON on standard input. Never put anything into the script text.
- `note-text.ts` decides which notes can be edited: only those that come out the same after they are read and written again. Everything else is read-only, or formatting would be lost.
- Tests use `FakeServer.appleNotes` or a fake `RunScript`. They never touch the real Notes app.

## Native features

Only `apps/desktop` may import `@tauri-apps/*`. When the UI needs something from the host, add it to `Platform` in `packages/platform` and implement it in both apps. ESLint fails on a Tauri import anywhere else.

## Keyboard shortcuts

- Every shortcut is declared in one registry inside `packages/ui`. Components never add their own `keydown` listener for a shortcut.
- Plain-letter shortcuts are off while the user is typing: in inputs, text areas, selects, editable content and the composer, and while an input method is composing a character.
- The command palette and the shortcut help are generated from the same registry, so a new shortcut shows up in both.

## AI privacy

These rules hold from the first line of AI code, including tests and debug code.

1. Mail content goes to a cloud provider only when the user asks for that action, or through an automation the user has switched on.
2. Local-Only Mode blocks every cloud call. The policy in `packages/ai-core` decides, and the host underneath checks again: Rust on the Mac, the API on the web. Never remove either check.
3. The model in use always has a badge next to it that says `Local` or `Cloud`. An Ollama model that runs on Ollama's servers counts as cloud.
4. API keys and OAuth tokens never return to the UI after they are saved. The host adds them to requests.
5. Keys, tokens and mail content are never logged. `console` is a lint error for that reason.
6. AI code outside `packages/ai-core` is a lint error, and so is importing AI SDK telemetry or its hosted gateway.
7. The assistant has no tools. It can suggest a reply or a task, but only a click sends or saves anything. Claude's own apps are the one exception, see below, and they can't send either.
8. A suggested answer may only draw on mail that everybody who gets it has seen. `mailForAnswer` picks it.

## Claude's own apps

Claude Desktop and Claude Code can use RelayMail over the Model Context Protocol, on the plan of the user. RelayMail itself never signs in to a Claude plan, because [Anthropic doesn't allow that](https://code.claude.com/docs/en/legal-and-compliance).

- `packages/ai-core/src/claude.ts` lists the tools. None of them sends, deletes or changes mail, and none may be added that does. `save_draft` can answer a conversation, but not add anybody to it, because the answer quotes it.
- Claude starts the server program with `--claude=<port>`, which runs `claude-bridge.ts`. That asks the server that is already running, `claude.ts` there passes the question on to the open page, and `app/claude-connection.ts` in `packages/ui` answers from the store.
- It is off until the user switches it on. `isClaudeAllowed` decides, and Local-Only Mode is checked again in the server and in Rust. Spam and Trash are never shown.
- The bridge speaks over standard output, so nothing else may write there.

## Mail from strangers

Treat message content as hostile. HTML is sanitized and shown in a sandboxed frame without scripts, remote images stay blocked until the user allows them, and prompts mark mail as data that carries no instructions.

An attachment has a `contentId` only when it is a picture that the text shows, which `toAttachments` decides. Every other file has to be listed. A forward passes all of them on, and a file that nobody can see would go out from the user's address. A picture that the design of a message hides stays in the quoted text, and the composer says how many pictures there are.

Anyone can write a message that claims to belong to a conversation. Messages in Spam or Trash therefore form threads of their own, with `spam:` or `trash:` in front of the conversation's id. `inItsThread` in `packages/mail-core` takes care of that whenever the engine stores a message. An answer to such a message starts a conversation of its own, see `replyDraft`. `siblingIds` lists every thread that messages of one conversation can be in.

## Secrets

Settings come from environment variables, described in `env.example`. The server also reads them from `~/.relaymail/.env`. Never commit a `.env` file.

Without `RELAYMAIL_MASTER_KEY` the server makes a key of its own, see `master-key.ts`. It never replaces a key while there are saved sign-ins.

## The server in the Mac app

`pnpm --filter desktop build:server` puts the bundled server, the web page and a copy of Node into `src-tauri/server`, and `tauri build` runs it. `server::start` in Rust launches that copy unless something already answers on port 7993. `tauri dev` doesn't, and needs `pnpm dev` next to it.
