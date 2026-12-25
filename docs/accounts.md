# Connect your mail accounts

RelayMail has a small server that signs in to your accounts. It keeps your passwords and tokens encrypted on your computer, and the app only gets the mail.

## Give the server a key

The server encrypts what it saves with a master key. Make one once:

```bash
cp -n env.example .env
openssl rand -base64 32
```

Open `.env` and put the line that OpenSSL printed after `RELAYMAIL_MASTER_KEY=`.

Keep the key. If it changes, the server refuses to start, because it can no longer read what it saved. The way out is to delete the folder `~/.relaymail` and to sign in to your accounts again. Your mail stays with your provider all along.

## Start RelayMail

```bash
pnpm install
pnpm start
```

Open http://localhost:7993. Accounts with a password can now be added in Settings > Accounts. Gmail and Outlook need one more step each, described below. The server reads `.env` only when it starts, so after every change press Ctrl+C and run `pnpm start` again.

Always use exactly that address. With `127.0.0.1` in it, signing in doesn't work, because the browser treats the two as different sites. If another program already has port 7993, set `RELAYMAIL_API_PORT` in `.env` to a free one and use it here and in the redirect addresses below. The Mac app only knows 7993.

Don't read your mail with `pnpm dev`, which is meant for work on the code. Its page lacks one of the protections against malicious mail, and any other project that later runs on the same port can read what it stored. That is why it has accounts of its own, kept in `~/.relaymail/dev`.

## Gmail and Google Workspace

Google lets an app read mail only after somebody has registered it, so you register your own copy. It costs nothing.

1. Create a project at https://console.cloud.google.com/projectcreate.
2. Turn on the Gmail API for it at https://console.cloud.google.com/apis/library/gmail.googleapis.com.
3. Open https://console.cloud.google.com/auth/overview, click "Get started" and fill in a name and your address. Choose the audience "External", or "Internal" if you have Google Workspace and only want accounts of your organization.
4. For "External", go to "Audience" and add your Gmail address under "Test users".
5. Go to "Clients", click "Create client" and choose the type "Web application". Under "Authorized redirect URIs", add `http://localhost:7993/api/oauth/gmail/callback`.
6. Google shows the client secret only this one time. Copy it and the client ID into `.env`, after `RELAYMAIL_GOOGLE_CLIENT_SECRET=` and `RELAYMAIL_GOOGLE_CLIENT_ID=`, and start RelayMail again.

While the app has the status "Testing", [Google ends every sign-in after seven days](https://support.google.com/cloud/answer/15549945). To stop that, click "Publish app" under "Audience". You don't have to send the app in for review as long as [fewer than 100 people use it](https://support.google.com/cloud/answer/13464323), but Google then shows a warning about an unverified app that you have to click past.

Google also has a "Personal mode" for apps that only their owner uses, without the warning and the review. Its help pages don't say whether that works with the client type RelayMail needs, and it hasn't been tried.

RelayMail asks for one permission, `gmail.modify`. With it, an app can read, change and send mail, but [not delete it for good](https://developers.google.com/workspace/gmail/api/auth/scopes).

## Outlook.com and Microsoft 365

Microsoft wants a registration too. For that you need [an Azure account with a subscription](https://learn.microsoft.com/en-us/entra/identity-platform/quickstart-register-app), which can be a free one.

1. Open https://entra.microsoft.com, go to Entra ID > App registrations and select "New registration".
2. Choose "Any Entra ID Tenant + Personal Microsoft accounts" as supported account types, and register the app.
3. Copy the "Application (client) ID" into `.env`, after `RELAYMAIL_MICROSOFT_CLIENT_ID=`.
4. Under "Authentication", add a redirect URI for the platform "Web": `http://localhost:7993/api/oauth/microsoft/callback`.
5. Under "Certificates & secrets", select "New client secret". Copy its "Value", which Microsoft shows only once, into `.env` after `RELAYMAIL_MICROSOFT_CLIENT_SECRET=`.
6. Start RelayMail again.

The secret runs out after the time you chose, [two years at most](https://learn.microsoft.com/en-us/entra/identity-platform/how-to-add-credentials). Then make a new one and replace it in `.env`.

If you allowed fewer kinds of accounts in step 2, set `RELAYMAIL_MICROSOFT_TENANT`: to `consumers` for personal accounts only, to `organizations` for work and school accounts only, or to the ID of your tenant. A work or school account may also need its administrator to approve the app.

RelayMail asks Microsoft for `User.Read`, `Mail.ReadWrite`, `Mail.Send`, `MailboxSettings.Read` and `offline_access`. The last one lets it stay signed in.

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
| Gmail       | Better sign in with Google as described above. Otherwise make an app password, which needs 2-Step Verification               | [Servers](https://developers.google.com/workspace/gmail/imap/imap-smtp), [password](https://support.google.com/accounts/answer/185833) |

Outlook.com, Hotmail and Live addresses [no longer accept a password](https://support.microsoft.com/en-us/office/pop-imap-and-smtp-settings-for-outlook-com-d088b986-291d-42b8-9564-9c414e2aa040) from mail apps. They need the registration from the section before.

If your organization uses Zoho with its own domain, the servers are `imappro.zoho.com` and `smtppro.zoho.com`.

## The Mac app

The Mac app uses the same server, on port 7993 of the same Mac, so `pnpm start` has to be running for it too. Google and Microsoft show their sign-in pages in your browser. When you are done there, go back to RelayMail.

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

Register `https://mail.example.com/api/oauth/gmail/callback` and `https://mail.example.com/api/oauth/microsoft/callback` as redirect addresses instead of the ones above.

## Good to know

- RelayMail doesn't load your whole mailbox. From Gmail it takes the newest 2,000 messages and from Microsoft one year. Through IMAP it takes the newest 2,000 of the inbox, 1,000 each of Sent and Archive, 500 of every other folder, and 200 each of Trash and Spam. Search finds only what was loaded, and of attached files only their names.
- It asks for new mail once a minute while it is open. Google and Microsoft can also report new mail on their own. Google does that through [a messaging service in your Cloud project](https://developers.google.com/workspace/gmail/api/guides/push), Microsoft through [a public web address](https://learn.microsoft.com/en-us/graph/change-notifications-delivery-webhooks) or [a messaging service in Azure](https://learn.microsoft.com/en-us/graph/change-notifications-overview). You would have to set that up first, so RelayMail leaves it out.
- RelayMail opens without a connection. In the browser it even opens without its server, from the second time on. You can read, search and answer everything that was loaded, and your changes reach the mail server when there is a connection again. Only the files and pictures that came with a message are missing until then, because they are fetched when you open them.
- Scheduled messages and snoozed conversations are RelayMail's own. They wait in the browser or in the Mac app, and nothing happens while that is closed.
- The same goes for a message you have just sent, as long as you can still undo it. If you close RelayMail before that time is up, the message leaves the next time you open it. The browser asks before it closes the page. The Mac app keeps running when you close its window, but it doesn't ask when you quit it.
- Other people who are logged in to the same computer can reach port 7993. Set `RELAYMAIL_ACCESS_PASSWORD` if there are any. The Mac app can't enter it yet, so it doesn't work together with one. The password doesn't help against somebody who starts another program on that port before you start RelayMail. That program would get whatever you type in, so share the computer only with people you trust.
- The mail itself is stored without encryption, in the browser's storage or in the Mac app's database. FileVault protects both while the Mac is off. The access password only guards the server, so whoever uses your browser can read what is stored there.
