import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  CLAUDE_INSTRUCTIONS,
  CLAUDE_TOOLS,
  ClaudeAnswerSchema,
  type ClaudeTool,
} from '@relaymail/ai-core/claude';
import { ProblemSchema } from '@relaymail/mail-core';
import type { ClaudeAnswer, ClaudeSetup } from '@relaymail/platform';
import { McpServer } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import type { Fetch } from './outgoing';

const FLAG = '--claude=';

/** How Claude's apps start the bridge: this very server, with a flag. */
export function setupFor(port: number, script = process.argv[1] ?? ''): ClaudeSetup {
  const settings = join(homedir(), '.relaymail/.env');
  return {
    command: process.execPath,
    args: [`--env-file-if-exists=${settings}`, resolve(script), `${FLAG}${port}`],
  };
}

/** The port of the server to ask, when Claude has started this program. */
export function bridgePort(args: readonly string[]): number | null {
  const flag = args.find((arg) => arg.startsWith(FLAG));
  return flag === undefined ? null : Number(flag.slice(FLAG.length));
}

type Ask = (tool: ClaudeTool, input: unknown) => Promise<ClaudeAnswer>;

export function askThrough(port: number, password: string | null, fetch: Fetch): Ask {
  const server = `http://127.0.0.1:${port}`;
  const headers: Record<string, string> = { Origin: server, 'Content-Type': 'application/json' };
  if (password !== null)
    headers.Authorization = `Basic ${Buffer.from(`claude:${password}`).toString('base64')}`;
  return async (tool, input) => {
    let answer: unknown;
    try {
      const init = { method: 'POST', headers, body: JSON.stringify({ tool, input }) };
      answer = await (await fetch(`${server}/api/claude/ask`, init)).json();
    } catch {
      return { text: 'RelayMail isn’t running. The user has to open it first.', isError: true };
    }
    const problem = ProblemSchema.safeParse(answer).data?.error.message;
    if (problem !== undefined) return { text: problem, isError: true };
    return ClaudeAnswerSchema.parse(answer);
  };
}

export function createBridge(ask: Ask): McpServer {
  const server = new McpServer(
    { name: 'relaymail', title: 'RelayMail', version: '0.1.0' },
    { instructions: CLAUDE_INSTRUCTIONS },
  );
  for (const tool of Object.keys(CLAUDE_TOOLS) as ClaudeTool[]) {
    const { title, description, input, isReadOnly } = CLAUDE_TOOLS[tool];
    const annotations = { readOnlyHint: isReadOnly, destructiveHint: false, openWorldHint: false };
    server.registerTool(tool, { title, description, inputSchema: input, annotations }, async (fields) => {
      const { text, isError } = await ask(tool, fields);
      return { content: [{ type: 'text', text }], isError };
    });
  }
  return server;
}

/** Speaks with Claude over standard input and output, until Claude closes them. */
export function startBridge(ask: Ask): void {
  serveStdio(() => createBridge(ask));
}
