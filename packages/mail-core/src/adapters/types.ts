import type { Attachment, Folder, Label, MailChange, Message, OutgoingMessage } from '../schemas';

export interface SyncPage {
  /** Full lists, sent only when the provider returned them. */
  folders?: Folder[];
  labels?: Label[];
  /** New messages and messages whose state changed. */
  messages: Message[];
  removedMessageIds: string[];
  /** Pass this back to continue. Its format is the adapter's own business. */
  cursor: string;
  more: boolean;
}

/** Connects one account to its provider. */
export interface MailAdapter {
  sync(cursor: string | null): Promise<SyncPage>;
  apply(change: MailChange): Promise<void>;
  /** Returns the sent copy, so the thread is complete before the next sync. */
  send(message: OutgoingMessage): Promise<Message>;
  /** Returns the file as base64. */
  fetchAttachment(message: Message, attachment: Attachment): Promise<string>;
}

/** The provider said no and will keep saying no, for example because the message was deleted elsewhere. */
export class ChangeRejectedError extends Error {
  override name = 'ChangeRejectedError';
}
