# Connect your mail accounts

RelayMail has a small server that signs in to your accounts. It keeps your passwords and tokens encrypted on your computer, and the app only gets the mail.

## Start RelayMail

Open the Mac app, which starts the server by itself. For the browser, run this and open http://localhost:7993:

```bash
pnpm install
pnpm start
```

Click "Connect your mail" at the top, or go to Settings > Accounts. You can add as many accounts of each kind as you like.

Accounts with an app password can be added right away, and Gmail is one of them. The sign-in pages of Google and Microsoft have to be set up once each. The settings page walks you through that, and the sections below say more about it.

Always use exactly http://localhost:7993. With `127.0.0.1` in it, signing in doesn't work, because the browser treats the two as different sites. If another program already has port 7993, set `RELAYMAIL_API_PORT` in `.env` to a free one and use it here and in the redirect addresses below. The Mac app only knows 7993.

Don't read your mail with `pnpm dev`, which is meant for work on the code. Its page lacks one of the protections against malicious mail, and any other project that later runs on the same port can read what it stored. That is why it has accounts of its own, kept in `~/.relaymail/dev`.

## Where the settings go

Most people need no settings file. What you enter in the app is saved, encrypted, in `~/.relaymail`. Some of the settings below have no place in the app, though, and go into a file called `.env`. It is `~/.relaymail/.env`, and both the Mac app and `pnpm start` read it. Make it once, from the project folder:

```bash
mkdir -p ~/.relaymail
cp -n env.example ~/.relaymail/.env
chmod 600 ~/.relaymail/.env
```

The server reads it only when it starts. After a change, quit the Mac app and open it again, or press Ctrl+C and run `pnpm start` again. A `.env` in the project folder works too, but only for `pnpm start`.

## The key

The server encrypts passwords and tokens before it saves them. It makes the key for that on its first start and keeps it in `~/.relaymail/master.key`, which only your user can read. Whoever can read all your files can also read the key, so this doesn't protect you from a program that runs under your name.

If you would rather keep the key somewhere else, set `RELAYMAIL_MASTER_KEY` before you add the first account. `openssl rand -base64 32` makes one.

Don't lose or change the key, or the server can no longer read what it saved. The way out is to delete the folder `~/.relaymail` and to sign in to your accounts again. Your mail stays with your provider all along.

## Gmail and Google Workspace

The quick way is an app password. Turn on 2-Step Verification, make a password at https://myaccount.google.com/apppasswords, and click "Use an app password" next to Gmail. Once Google's sign-in page is set up, that button is gone, and "Another provider" opens the same form. Every address needs its own app password. For a Workspace address with your own domain, open "Server settings" and enter `imap.gmail.com` and `smtp.gmail.com`. A Workspace administrator can switch app passwords off.

The other way is Google's own sign-in page. Google lets an app read mail that way only after somebody has registered it, so you register your own copy. It costs nothing, and you do it once, however many addresses you have. Click "Set up sign-in" next to Gmail and follow the steps there:

1. Create a project at https://console.cloud.google.com/projectcreate.
2. Turn on the Gmail API for it at https://console.cloud.google.com/apis/library/gmail.googleapis.com.
3. Open https://console.cloud.google.com/auth/overview, click "Get started" and fill in a name and your address. Choose the audience "External", or "Internal" if you have Google Workspace and only want accounts of your organization.
4. For "External", go to "Audience" and click "Publish app".
5. Go to "Clients", click "Create client" and choose the type "Web application". Under "Authorized redirect URIs", add `http://localhost:7993/api/oauth/gmail/callback`.
6. Google shows the client secret only this one time. Copy it and the client ID into RelayMail and click "Save and sign in". RelayMail asks Google whether they are right before it saves them.

You don't have to send the app in for review as long as [fewer than 100 people use it](https://support.google.com/cloud/answer/13464323), but Google then shows a warning about an unverified app that you have to click past.

If you leave the app in the status "Testing", you have to add every Gmail address you want to use under "Test users", and [Google ends every sign-in after seven days](https://support.google.com/cloud/answer/15549945).

To add another address, click "Sign in" again and choose it on Google's page.

Google also has a "Personal mode" for apps that only their owner uses, without the warning and the review. Its help pages don't say whether that works with the client type RelayMail needs, and it hasn't been tried.

RelayMail asks for one permission, `gmail.modify`. With it, an app can read, change and send mail, but [not delete it for good](https://developers.google.com/workspace/gmail/api/auth/scopes).

## Outlook.com and Microsoft 365

Microsoft wants a registration too. For that you need [an Azure account with a subscription](https://learn.microsoft.com/en-us/entra/identity-platform/quickstart-register-app), which can be a free one.

1. Open https://entra.microsoft.com, go to Entra ID > App registrations and select "New registration".
2. Choose "Any Entra ID Tenant + Personal Microsoft accounts" as supported account types, and register the app.
3. Under "Authentication", add the platform "Mobile and desktop applications" with the redirect URI `http://localhost:7993/api/oauth/microsoft/callback`.
4. Copy the "Application (client) ID" from the overview into RelayMail, under "Set up sign-in" next to Outlook, and click "Save and sign in".

This platform has no client secret, so leave that field empty. Microsoft shows only on its sign-in page whether it knows the ID.

To add another address, click "Sign in" again and choose it on Microsoft's page.

If you already registered RelayMail for the platform "Web", you can keep that and enter its client secret too. A secret runs out after the time you chose, [two years at most](https://learn.microsoft.com/en-us/entra/identity-platform/how-to-add-credentials). Then make a new one and enter it under "Change setup".

If you allowed fewer kinds of accounts in step 2, set `RELAYMAIL_MICROSOFT_TENANT` in `.env`: to `consumers` for personal accounts only, to `organizations` for work and school accounts only, or to the ID of your tenant. A work or school account may also need its administrator to approve the app.

RelayMail asks Microsoft for `User.Read`, `Mail.ReadWrite`, `Mail.Send`, `MailboxSettings.Read` and `offline_access`. The last one lets it stay signed in.

## The registration in the settings file

Instead of entering a client ID and secret in the app, you can put them into `.env`, for example to set up a server without opening it. What was saved in the app goes before that. If you change to another registration, sign in to its accounts again, because Google and Microsoft tie every sign-in to the registration it was made with.

## Move from Outlook

If the new Outlook for Mac is on the same computer, RelayMail can bring its accounts over. Go to Settings > Accounts and click "Find accounts". macOS protects what belongs to other apps, and it can refuse without asking you. Then open System Settings > Privacy & Security > Full Disk Access, switch RelayMail on and start it again. That lets RelayMail read all your files, so switch it off again when your accounts are there. RelayMail reads the list of addresses and nothing else from Outlook.

Outlook doesn't hand out its passwords and sign-ins, so you sign in to every account once more. Set up the sign-in with Google and Microsoft first, as described above. "Sign in to all" then opens the pages one after the other, each with the right address. If you cancel one of them, it stops there, and you can start it again for the accounts that are left. Accounts that need a password have a button of their own in the list.

RelayMail doesn't change anything in Outlook, and your mail comes from the providers.

## Everyone else, through IMAP

RelayMail knows the servers of the providers in this table. For any other address it makes a guess that you can correct in the form.

| Provider    | Before you add the account                                                                                                   | Help pages                                                                                                                             |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| iCloud Mail | Turn on two-factor authentication and make an app-specific password                                                          | [Servers](https://support.apple.com/en-us/102525), [password](https://support.apple.com/en-us/102654)                                  |
| Yahoo Mail  | Make an app password                                                                                                         | [Servers](https://help.yahoo.com/kb/SLN4075.html), [password](https://help.yahoo.com/kb/SLN15241.html)                                 |
| Fastmail    | Make an app password. The Basic plan has no IMAP                                                                             | [Servers](https://www.fastmail.com/help/articles/1500000278342), [password](https://www.fastmail.com/help/articles/360058752854)       |
| Zoho Mail   | Switch on IMAP, which new accounts on the free plan don't have. With two-factor sign-in, make an app password                | [IMAP](https://www.zoho.com/mail/help/imap-access.html), [SMTP](https://www.zoho.com/mail/help/zoho-smtp.html)                         |
| GMX         | Switch on POP3 and IMAP in the settings                                                                                      | [gmx.com](https://support.gmx.com/pop-imap/toggle.html), [gmx.net](https://hilfe.gmx.net/pop-imap/imap/imap-serverdaten.html)          |
| WEB.DE      | Switch on POP3 and IMAP in the settings                                                                                      | [Servers](https://hilfe.web.de/pop-imap/imap/imap-serverdaten.html)                                                                    |
| mail.com    | Get Premium and switch on IMAP in the settings                                                                               | [Servers](https://support.mail.com/pop-imap/imap/server.html), [settings](https://support.mail.com/pop-imap/toggle.html)               |
| Proton Mail | Run Proton Mail Bridge, which needs a paid plan, on the same computer as the RelayMail server. Use the password Bridge shows | [Bridge](https://proton.me/support/imap-smtp-and-pop3-setup)                                                                           |
| Gmail       | Turn on 2-Step Verification and make an app password                                                                         | [Servers](https://developers.google.com/workspace/gmail/imap/imap-smtp), [password](https://support.google.com/accounts/answer/185833) |

Outlook.com, Hotmail and Live addresses [no longer accept a password](https://support.microsoft.com/en-us/office/pop-imap-and-smtp-settings-for-outlook-com-d088b986-291d-42b8-9564-9c414e2aa040) from mail apps. They need the registration from the section before.

If your organization uses Zoho with its own domain, the servers are `imappro.zoho.com` and `smtppro.zoho.com`.

## The Mac app

The Mac app has its own copy of the server and starts it on port 7993. While the app is open, http://localhost:7993 works in your browser as well, with the same accounts. If `pnpm start` is already running, the app uses that server. When the server can't start, the reason is in `~/Library/Logs/com.relaymail.desktop/server.log`.

Google and Microsoft show their sign-in pages in your browser. When you are done there, go back to RelayMail.

## Run it on another computer

RelayMail can also run on a server of yours, so that you can open it from anywhere. Put a proxy with a certificate in front of port 7993 and make an access password:

```bash
openssl rand -base64 24
```

Then fill in these lines in `.env`, with your own address and the password after the second one:

```
RELAYMAIL_PUBLIC_URL=https://mail.example.com
RELAYMAIL_ACCESS_PASSWORD=
```

The browser asks for the password, and the user name can be anything. Nothing stops strangers from guessing, so don't use one that you made up yourself. RelayMail is made for one person: whoever knows the password sees every account.

Register `https://mail.example.com/api/oauth/gmail/callback` and `https://mail.example.com/api/oauth/microsoft/callback` as redirect addresses instead of the ones above. The settings page shows the right ones. At Microsoft, choose the platform "Web" and make a client secret, because the server is not a program on your own computer.

## Good to know

- RelayMail doesn't load your whole mailbox. From Gmail it takes the newest 2,000 messages and from Microsoft one year. Through IMAP it takes the newest 2,000 of the inbox, 1,000 each of Sent and Archive, 500 of every other folder, and 200 each of Trash and Spam. Search finds only what was loaded, and of attached files only their names.
- It asks for new mail once a minute while it is open. Google and Microsoft can also report new mail on their own. Google does that through [a messaging service in your Cloud project](https://developers.google.com/workspace/gmail/api/guides/push), Microsoft through [a public web address](https://learn.microsoft.com/en-us/graph/change-notifications-delivery-webhooks) or [a messaging service in Azure](https://learn.microsoft.com/en-us/graph/change-notifications-overview). You would have to set that up first, so RelayMail leaves it out.
- RelayMail opens without a connection. In the browser it even opens without its server, from the second time on. You can read, search and answer everything that was loaded, and your changes reach the mail server when there is a connection again. Only the files and pictures that came with a message are missing until then, because they are fetched when you open them.
- Scheduled messages and snoozed conversations are RelayMail's own. They wait in the browser or in the Mac app, and nothing happens while that is closed.
- The same goes for a message you have just sent, as long as you can still undo it. If you close RelayMail before that time is up, the message leaves the next time you open it. The browser asks before it closes the page. The Mac app keeps running when you close its window, but it doesn't ask when you quit it.
- Other people who are logged in to the same computer can reach port 7993. Set `RELAYMAIL_ACCESS_PASSWORD` if there are any. The Mac app can't enter it yet, so it doesn't work together with one. The password doesn't help against somebody who starts another program on that port before you start RelayMail. That program would get whatever you type in, so share the computer only with people you trust.
- The mail itself is stored without encryption, in the browser's storage or in the Mac app's database. FileVault protects both while the Mac is off. The access password only guards the server, so whoever uses your browser can read what is stored there.
