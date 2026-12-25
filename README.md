# RelayMail

RelayMail is an email client for the browser and macOS. It has Gmail's keyboard-driven threads and labels, Outlook's split panes, folders and task drawer, and an AI layer that runs on your own machine through Ollama or on Gemini, Claude or GPT with your own key.

It starts on demo mail, so you can try everything before you connect an account.

## Run it

You need Node 24 or later and pnpm 12.

```bash
pnpm install
pnpm dev
```

Open http://localhost:5173. The API runs beside it on port 7993.

## Connect your mail

Gmail, Outlook and every provider with IMAP work. Google and Microsoft want you to register your own copy of the app first, and all accounts need a key that you make with one command. [docs/accounts.md](docs/accounts.md) goes through it step by step.

## Run the Mac app

You also need the Xcode Command Line Tools and Rust 1.95 or later.

```bash
pnpm --filter desktop dev
```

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
