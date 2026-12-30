import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const CLI = fileURLToPath(new URL('../src/cli.js', import.meta.url));
const PROMPT = 'fix the bug\nthen run the tests';

const connect = async (home) => {
  const client = new Client({ name: 'test', version: '1.0.0' });
  const env = { ...process.env, HOME: home, USERPROFILE: home };
  delete env.CLAUDE_CONFIG_DIR;
  delete env.CODEX_HOME;
  delete env.GEMINI_CLI_HOME;
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [CLI, 'mcp'], env }));
  return client;
};
const call = async (client, name, args = {}) =>
  (await client.callTool({ name, arguments: args })).content[0].text;

test('suggest_prompts keeps each prompt on one line and the command keeps its line breaks', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'prompt-habits-multiline-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  await mkdir(join(home, '.codex'));
  await writeFile(join(home, '.codex', 'history.jsonl'), Array.from({ length: 3 }, (_, i) =>
    JSON.stringify({ session_id: `multi-${i}`, ts: Math.floor(Date.now() / 1000) - i * 60, text: PROMPT }),
  ).join('\n'));

  const client = await connect(home);
  t.after(() => client.close());

  const suggested = await call(client, 'suggest_prompts', { limit: 20 });
  assert.equal(suggested, '1. fix the bug then run the tests (used 3 times)');
  assert.doesNotMatch(suggested, /\n\n/);

  const { prompts } = await client.listPrompts();
  assert.deepEqual(prompts.map((prompt) => prompt.name), ['fix-the-bug-then-run']);
  assert.equal((await client.getPrompt({ name: 'fix-the-bug-then-run' })).messages[0].content.text, PROMPT);

  assert.equal(await call(client, 'hide_prompt', { text: 'fix the bug then run the tests' }), 'Hidden.');
  assert.deepEqual((await client.listPrompts()).prompts, []);
  assert.match(await call(client, 'suggest_prompts'), /No repeated prompts/);
});
