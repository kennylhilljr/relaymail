import type { Attachment, MailChange, Message, OutgoingMessage, SyncPage } from '../schemas';

/** Connects one account to its provider. */
export interface MailAdapter {
  /** Fetches one batch of news. Null starts from the beginning, otherwise pass the cursor of the last batch. */
  sync(cursor: string | null): Promise<SyncPage>;
  /** Returns the new ids of messages that got one. An IMAP server numbers a message again when it moves. */
  apply(change: MailChange): Promise<Record<string, string>>;
  /** Returns the sent copy, so the thread is complete before the next sync. */
  send(message: OutgoingMessage): Promise<Message>;
  /** Returns the file as base64. */
  fetchAttachment(messageId: string, attachment: Attachment): Promise<string>;
}

/** Who signed in, as far as the provider tells. */
export interface Identity {
  name: string;
  email: string;
  /** HTML, or an empty string. */
  signature: string;
}

/** The provider can't be reached or asked us to wait. The request itself is fine, so it is worth repeating. */
export class UnreachableError extends Error {
  override name = 'UnreachableError';
  constructor(
    message = 'The mail server can’t be reached.',
    /** No answer came, so nobody can tell whether the request got through. */
    readonly mayHaveArrived = false,
  ) {
    super(message);
  }
}

/** The stored sign-in was refused. Only the user can fix that. */
export class SignInNeededError extends Error {
  override name = 'SignInNeededError';
  constructor(message = 'Sign in again to keep this account up to date.') {
    super(message);
  }
}

/** The message may have gone out, so only the user can decide whether to send it again. */
export class UncertainError extends Error {
  override name = 'UncertainError';
  constructor(
    message = 'The connection broke while this was being sent. Check your Sent folder before you try again.',
  ) {
    super(message);
  }
}

/** The provider no longer knows the cursor, so the account has to be fetched from the beginning. */
export class SyncExpiredError extends Error {
  override name = 'SyncExpiredError';
  constructor(message = 'The mail server lost track of what is new. RelayMail will start over.') {
    super(message);
  }
}

/** The provider said no and will keep saying no, for example because the message was deleted elsewhere. */
export class ChangeRejectedError extends Error {
  override name = 'ChangeRejectedError';
}
