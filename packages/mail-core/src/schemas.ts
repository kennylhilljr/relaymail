import { z } from 'zod';

const Id = z.string().min(1);
/** Epoch milliseconds. */
const Time = z.number().int();

/** Colors the theme defines for both light and dark mode. */
export const ColorSchema = z.enum([
  'gray',
  'red',
  'orange',
  'amber',
  'green',
  'teal',
  'blue',
  'violet',
  'pink',
]);
export type Color = z.infer<typeof ColorSchema>;

/** An address as it arrived. Headers can hold anything, so `email` is not checked here. */
export const AddressSchema = z.object({ name: z.string(), email: z.string() });
export type Address = z.infer<typeof AddressSchema>;

/** An address the user wants to write to. */
export const RecipientSchema = AddressSchema.extend({ email: z.email() });

export const AccountSchema = z.object({
  id: Id,
  provider: z.enum(['demo', 'gmail', 'microsoft', 'imap']),
  name: z.string(),
  email: z.email(),
  color: ColorSchema,
  /** HTML added under new messages. */
  signature: z.string(),
});
export type Account = z.infer<typeof AccountSchema>;

export const FolderRoleSchema = z.enum(['inbox', 'archive', 'sent', 'trash', 'spam', 'custom']);
export type FolderRole = z.infer<typeof FolderRoleSchema>;

export const FolderSchema = z.object({
  id: Id,
  accountId: Id,
  name: z.string(),
  parentId: Id.nullable(),
  role: FolderRoleSchema,
});
export type Folder = z.infer<typeof FolderSchema>;

export const LabelSchema = z.object({ id: Id, accountId: Id, name: z.string(), color: ColorSchema });
export type Label = z.infer<typeof LabelSchema>;

export const AttachmentSchema = z.object({
  id: Id,
  name: z.string(),
  mimeType: z.string(),
  size: z.number().int().nonnegative(),
  /** Set for images shown inside the message, which refer to it as cid:... */
  contentId: z.string().nullable(),
});
export type Attachment = z.infer<typeof AttachmentSchema>;

export const MessageSchema = z.object({
  id: Id,
  accountId: Id,
  /** The thread that lists it, see `inItsThread`. Adapters fill in the provider's id of the conversation. */
  threadId: Id,
  folderId: Id,
  labelIds: z.array(Id),
  from: AddressSchema,
  replyTo: z.array(AddressSchema),
  to: z.array(AddressSchema),
  cc: z.array(AddressSchema),
  bcc: z.array(AddressSchema),
  subject: z.string(),
  text: z.string(),
  html: z.string().nullable(),
  sentAt: Time,
  read: z.boolean(),
  starred: z.boolean(),
  attachments: z.array(AttachmentSchema),
  /** The Message-ID header, used to thread replies. */
  messageId: z.string().nullable(),
  references: z.array(z.string()),
  /** Sent by a list or a machine, according to its headers. */
  bulk: z.boolean(),
});
export type Message = z.infer<typeof MessageSchema>;

export const CategorySchema = z.enum(['needs-reply', 'fyi', 'newsletter', 'receipt']);
export type Category = z.infer<typeof CategorySchema>;

/** One row in the message list. Built from the thread's messages by `buildThread`. */
export const ThreadSchema = z.object({
  id: Id,
  accountId: Id,
  subject: z.string(),
  snippet: z.string(),
  /** Everyone who wrote in the thread, in order of first message. */
  participants: z.array(AddressSchema),
  /** Who the latest message went to. */
  recipients: z.array(AddressSchema),
  folderIds: z.array(Id),
  labelIds: z.array(Id),
  lastMessageAt: Time,
  messageCount: z.number().int(),
  unreadCount: z.number().int(),
  starred: z.boolean(),
  attachmentNames: z.array(z.string()),
  category: CategorySchema,
  focused: z.boolean(),
  /** Who chose `category` and `focused`. Only 'rules' may be overwritten when new mail arrives. */
  sortedBy: z.enum(['rules', 'ai', 'user']),
  snoozedUntil: Time.nullable(),
  /** When it came back from snooze. Lifts it to the top of the list. */
  resurfacedAt: Time.nullable(),
});
export type Thread = z.infer<typeof ThreadSchema>;

export const TaskSchema = z.object({
  id: Id,
  title: z.string().min(1),
  notes: z.string(),
  dueAt: Time.nullable(),
  done: z.boolean(),
  createdAt: Time,
  threadId: Id.nullable(),
});
export type Task = z.infer<typeof TaskSchema>;

export const CalendarEventSchema = z.object({
  id: Id,
  title: z.string().min(1),
  startsAt: Time,
  endsAt: Time,
  allDay: z.boolean(),
  location: z.string(),
  notes: z.string(),
  threadId: Id.nullable(),
});
export type CalendarEvent = z.infer<typeof CalendarEventSchema>;

export const NoteSchema = z.object({
  id: Id,
  /** The first line is the title. */
  text: z.string(),
  createdAt: Time,
  updatedAt: Time,
  threadId: Id.nullable(),
});
export type Note = z.infer<typeof NoteSchema>;

export const DraftSchema = z.object({
  id: Id,
  accountId: Id,
  /** The conversation that this answers. Null for a new one, and for an answer to a message in Trash or Spam. */
  threadId: Id.nullable(),
  /** The next two keep a reply in its conversation. They are copied from the message being answered. */
  inReplyTo: z.string().nullable(),
  references: z.array(z.string()),
  to: z.array(AddressSchema),
  cc: z.array(AddressSchema),
  bcc: z.array(AddressSchema),
  subject: z.string(),
  /** What the user wrote. */
  html: z.string(),
  /** HTML of the message being answered or forwarded. It goes under the text when the draft is sent. */
  quote: z.string().nullable(),
  attachments: z.array(AttachmentSchema),
  updatedAt: Time,
});
export type Draft = z.infer<typeof DraftSchema>;

/** Bytes of a file attached to a draft, stored under the attachment's id. */
export const BlobSchema = z.object({ id: Id, base64: z.string() });
export type StoredBlob = z.infer<typeof BlobSchema>;

/** A message on its way out. Undo Send and Schedule Send differ only in `sendAt` and `scheduled`. */
export const OutboxItemSchema = z.object({
  id: Id,
  draft: DraftSchema,
  sendAt: Time,
  scheduled: z.boolean(),
  state: z.enum(['queued', 'sending', 'failed']),
  /** What went wrong the last time. A message that is still queued waits for a connection. */
  error: z.string().nullable(),
  /** Nobody can tell how the last try ended, so the message may have gone out all the same. */
  isUncertain: z.boolean().optional(),
});
export type OutboxItem = z.infer<typeof OutboxItemSchema>;

export const SnippetSchema = z.object({ id: Id, name: z.string().min(1), html: z.string() });
export type Snippet = z.infer<typeof SnippetSchema>;

const ReadEdit = z.object({ type: z.literal('read'), messageIds: z.array(Id), read: z.boolean() });
const StarEdit = z.object({ type: z.literal('star'), messageIds: z.array(Id), starred: z.boolean() });
const LabelEdit = z.object({
  type: z.literal('label'),
  messageIds: z.array(Id),
  labelId: Id,
  on: z.boolean(),
});

/** A local edit the provider still has to hear about. */
export const MailChangeSchema = z.discriminatedUnion('type', [
  ReadEdit,
  StarEdit,
  LabelEdit,
  z.object({ type: z.literal('move'), messageIds: z.array(Id), from: FolderSchema, to: FolderSchema }),
]);
export type MailChange = z.infer<typeof MailChangeSchema>;

/** An edit that was made in another mail program. */
export const RemoteEditSchema = z.discriminatedUnion('type', [
  ReadEdit,
  StarEdit,
  LabelEdit,
  z.object({ type: z.literal('move'), messageIds: z.array(Id), folderId: Id }),
]);
export type RemoteEdit = z.infer<typeof RemoteEditSchema>;

/** One batch of news from a provider. */
export const SyncPageSchema = z.object({
  /** Full lists, sent only when the provider returned them. */
  folders: z.array(FolderSchema).optional(),
  labels: z.array(LabelSchema).optional(),
  /** New messages, and complete new copies of known ones. */
  messages: z.array(MessageSchema),
  /** Messages that are gone. With a folder, only if the message is still in that folder here. */
  removed: z.array(z.object({ id: Id, folderId: Id.nullable() })),
  /** In the order they were made. Edits of messages that aren't stored here are skipped. */
  edits: z.array(RemoteEditSchema),
  /** Pass this back to continue. Its format is the adapter's own business. */
  cursor: z.string(),
  more: z.boolean(),
});
export type SyncPage = z.infer<typeof SyncPageSchema>;

export const PendingChangeSchema = z.object({
  id: Id,
  accountId: Id,
  change: MailChangeSchema,
  createdAt: Time,
  attempts: z.number().int(),
});
export type PendingChange = z.infer<typeof PendingChangeSchema>;

/** What a provider needs to send one message. */
export const OutgoingMessageSchema = z.object({
  id: Id,
  from: RecipientSchema,
  to: z.array(RecipientSchema),
  cc: z.array(RecipientSchema),
  bcc: z.array(RecipientSchema),
  subject: z.string(),
  text: z.string(),
  html: z.string(),
  attachments: z.array(
    z.object({
      name: z.string(),
      mimeType: z.string(),
      contentId: z.string().nullable(),
      base64: z.string(),
    }),
  ),
  threadId: Id.nullable(),
  inReplyTo: z.string().nullable(),
  references: z.array(z.string()),
});
export type OutgoingMessage = z.infer<typeof OutgoingMessageSchema>;
