import { once } from 'node:events';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { text } from 'node:stream/consumers';
import { FakeOllama } from '@relaymail/ai-core/testing';

/** A fake Ollama with a port of its own. The page gets its answers piece by piece, as it would from the real one. */
export class OllamaServer extends FakeOllama {
  /** How many answers were given up by whoever had asked, before they were complete. */
  stopped = 0;
  private server: Server | null = null;
  private port = 0;

  get url(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  /** Listens where it did before, so that the app finds it again. */
  async start(): Promise<void> {
    this.server = createServer((request, response) => void this.respond(request, response));
    this.server.listen(this.port, '127.0.0.1');
    await once(this.server, 'listening');
    this.port = (this.server.address() as AddressInfo).port;
  }

  async stop(): Promise<void> {
    const { server } = this;
    if (!server) return;
    this.server = null;
    const closed = once(server, 'close');
    server.close();
    server.closeAllConnections();
    await closed;
  }

  private async respond(request: IncomingMessage, response: ServerResponse): Promise<void> {
    // The real one answers pages on this computer, too, and takes these headers from them.
    response.setHeader('access-control-allow-origin', request.headers.origin ?? '*');
    response.setHeader('access-control-allow-headers', 'authorization, content-type, user-agent, accept');
    if (request.method === 'OPTIONS') return void response.writeHead(204).end();
    const options = request.method === 'POST' ? { method: 'POST', body: await text(request) } : {};
    const answer = await this.handle(new Request(this.url + (request.url ?? '/'), options));
    response.writeHead(answer.status, { 'content-type': answer.headers.get('content-type') ?? '' });
    const reader = answer.body?.getReader();
    for (
      let part = await reader?.read();
      part && !part.done && !response.destroyed;
      part = await reader?.read()
    ) {
      response.write(part.value);
    }
    // Whoever stops an answer closes the connection.
    if (response.destroyed) this.stopped += 1;
    response.end();
  }
}
