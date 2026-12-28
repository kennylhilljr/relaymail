<img src="docs/assets/readme-header.svg" alt="RelayMail, one inbox for the browser and the Mac. Gmail, Outlook and IMAP accounts go through a server on your own computer into mail, calendar, notes and an assistant." width="100%">

<p align="center">
  <img alt="Runs on macOS and the web" src="https://img.shields.io/badge/runs%20on-macOS%20and%20web-0F172A?style=flat-square">
  <a href="package.json"><img alt="Node 24 or later" src="https://img.shields.io/badge/Node-24%2B-5FA04E?style=flat-square&logo=nodedotjs&logoColor=white"></a>
  <a href="apps/desktop/src-tauri/Cargo.toml"><img alt="Tauri 2" src="https://img.shields.io/badge/Tauri-2-24C8D8?style=flat-square&logo=tauri&logoColor=white"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-3DA639?style=flat-square"></a>
</p>

# RelayMail

RelayMail is an email client for the browser and macOS. It has Gmail's keyboard-driven threads and labels, and Outlook's split panes, folders and task drawer. It starts on demo mail, so you can try everything before you connect an account.

An assistant sums up conversations, drafts replies and answers questions about your mail. It runs on your own computer through Ollama, or on Gemini, Claude or GPT with your own key. Claude Desktop and Claude Code can use your mail too, on your Claude plan. There is also a calendar, and there are notes, which can include those of your iPhone.

## Run it

You need Node 24 or later and pnpm 12.

```bash
pnpm install
pnpm start
```

Open http://localhost:7993.

## Connect your mail

A new copy of RelayMail shows demo mail until you add an account. Click "Connect your mail" at the top of the window.

iCloud, Yahoo, Fastmail and most other providers only need your address and an app password. Gmail works that way too. To sign in on a page from Google or Microsoft instead, which Outlook.com requires, you register your own copy of the app with them once. The settings page walks you through it, and [docs/accounts.md](docs/accounts.md) says more. You can add several accounts of each kind.

## Set up the rest

- [docs/ai.md](docs/ai.md) explains how to get a model for the assistant.
- [docs/calendar-and-notes.md](docs/calendar-and-notes.md) covers the calendar and how to connect the notes of your iPhone.

## Run the Mac app

You also need the Xcode Command Line Tools and Rust 1.95 or later. The first build takes about five minutes.

```bash
pnpm --filter desktop tauri build --bundles app
```

The finished app is in `apps/desktop/src-tauri/target/release/bundle/macos`. Move it to your Applications folder. It brings its own copy of the server and of Node and starts both by itself, so nothing else has to run. Build it with Node from [nodejs.org](https://nodejs.org) or from nvm, because the one from Homebrew only runs from its own folder.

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

## License

RelayMail is under the [MIT License](LICENSE).
