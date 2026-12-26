# RelayMail

RelayMail is an email client for the browser and macOS. It has Gmail's keyboard-driven threads and labels, and Outlook's split panes, folders and task drawer. It starts on demo mail, so you can try everything before you connect an account.

An assistant sums up conversations, drafts replies and answers questions about your mail. It runs on your own computer through Ollama, or on Gemini, Claude or GPT with your own key. There is also a calendar, and there are notes, which can include those of your iPhone.

## Run it

You need Node 24 or later and pnpm 12.

```bash
pnpm install
pnpm start
```

Open http://localhost:7993.

## Connect your mail

Gmail, Outlook and every provider with IMAP work. Google and Microsoft want you to register your own copy of the app first, and all accounts need a key that you make with one command. [docs/accounts.md](docs/accounts.md) goes through it step by step.

## Set up the rest

- [docs/ai.md](docs/ai.md) explains how to get a model for the assistant.
- [docs/calendar-and-notes.md](docs/calendar-and-notes.md) covers the calendar and how to connect the notes of your iPhone.

## Run the Mac app

You also need the Xcode Command Line Tools and Rust 1.95 or later. The first build takes about five minutes.

```bash
pnpm --filter desktop tauri build --bundles app
```

The finished app is in `apps/desktop/src-tauri/target/release/bundle/macos`. Move it to your Applications folder.

## Work on the code

```bash
pnpm dev
```

Open http://localhost:5173. The page follows every change you make. It starts with demo mail and has accounts of its own, so your real mail stays out of it. While RelayMail itself is running, port 7993 is taken, and the development server needs another one:

```bash
RELAYMAIL_API_PORT=7994 pnpm dev
```

For the Mac app there is `pnpm --filter desktop dev`.

## Check a change

The browser tests need their own copies of Chromium and WebKit. Install them once:

```bash
pnpm --filter e2e exec playwright install chromium webkit
```

Then run all checks:

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm e2e
```

`CLAUDE.md` explains how the code is laid out and which rules it has to follow.
