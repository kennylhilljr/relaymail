import type { Socket } from 'node:net';
import { Duplex } from 'node:stream';

/** One end of a connection that stays in memory, with the parts of a socket that mail libraries use. */
class End extends Duplex {
  other: End | null = null;
  /** Everything that was written here. */
  readonly sent: Buffer[] = [];
  readonly readyState = 'open';
  readonly remoteAddress = '127.0.0.1';
  readonly remotePort = 1;
  readonly localAddress = '127.0.0.1';
  readonly localPort = 2;

  override _read(): void {
    // Data comes in on its own.
  }

  override _write(chunk: Buffer, _encoding: BufferEncoding, done: () => void): void {
    this.sent.push(chunk);
    this.#deliver(chunk, done);
  }

  override _final(done: () => void): void {
    this.#deliver(null, done);
  }

  override _destroy(error: Error | null, done: (error: Error | null) => void): void {
    this.#deliver(null, () => undefined);
    done(error);
  }

  setTimeout(): this {
    return this;
  }

  setKeepAlive(): this {
    return this;
  }

  setNoDelay(): this {
    return this;
  }

  ref(): this {
    return this;
  }

  unref(): this {
    return this;
  }

  /** On a network, nothing arrives before the sender has gone on. The libraries rely on that. */
  #deliver(chunk: Buffer | null, done: () => void): void {
    setImmediate(() => {
      if (this.other && !this.other.destroyed) this.other.push(chunk);
      done();
    });
  }
}

export interface SocketPair {
  client: Socket;
  server: Socket;
  /** What the client has said so far. */
  heard(): string;
}

/** Connects a client and a server without a port. */
export function createSocketPair(): SocketPair {
  const client = new End();
  const server = new End();
  client.other = server;
  server.other = client;
  return {
    client: client as unknown as Socket,
    server: server as unknown as Socket,
    heard: () => Buffer.concat(client.sent).toString(),
  };
}
