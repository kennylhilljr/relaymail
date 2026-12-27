# Calendar and notes

## The calendar

Press `g` and then `l`, or click Calendar in the sidebar. It shows a month, a week or a day.

- Click a free place to add an event there.
- Drag an event to move it. In the week and the day you can also drag its lower edge to make it longer. Escape gives up a drag, and `z` takes it back.
- Tasks with a date stand on their day and can be ticked off there.
- Drop a conversation on a day in the small calendar to make an event of it.

Events are RelayMail's own for now. They don't go to Google Calendar or Outlook, and events from there don't show up here.

## Notes

Press `g` and then `n`. Notes save themselves while you type. With `n` in a conversation you start a note that links back to it.

These notes are stored in RelayMail, in the browser or in the Mac app. They stay there unless you move them to Apple Notes.

## Notes of your iPhone

Apple offers no way for other programs to read iCloud notes directly. RelayMail therefore asks the Notes app on your Mac, and iCloud keeps that and your iPhone the same. You need:

- the Mac app, or a Mac that runs the server with `pnpm start`
- iCloud switched on for Notes on the iPhone and on that Mac, with the same Apple Account

To connect them:

1. Open Notes in RelayMail and click Connect under Apple Notes.
2. macOS asks whether the app that started the server may control Notes. That is RelayMail for the Mac app, or Terminal if you ran `pnpm start` there. Choose Allow.

If you chose Don't Allow, open System Settings > Privacy & Security > Automation, find the app that started the server and switch on Notes. Then click Connect again.

From then on, new notes go to Apple Notes, and what you change here shows up on the iPhone after iCloud has passed it on.

Some things to know:

- Notes with a password can only be opened in Notes.
- Notes with formatting, lists, pictures or files can be read here and only be changed in Notes. They would lose something otherwise.
- If a note was changed on the phone while you were typing, RelayMail asks which version you want.
- Deleted notes go to Recently Deleted in Apple Notes.
- RelayMail leaves out the folder Recently Deleted, but recognizes it only by its English name. If your Mac uses another language, its notes are in the list too.
- Reading notes opens the Notes app when it isn't running.
- Other programs on the same Mac can reach the RelayMail server. Once you have allowed it to control Notes, they could read and change your notes through it, also after you click Disconnect. To end that, switch Notes off under Automation in System Settings. If other people use your Mac, read the last points in [accounts.md](accounts.md) first.
