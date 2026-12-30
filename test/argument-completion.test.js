import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const CLI = fileURLToPath(new URL('../src/cli.js', import.meta.url));

test('command arguments offer the latest values from history', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'prompt-habits-complete-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  await mkdir(join(home, '.claude'));
  const start = Date.now() - 5_000;
  const entries = ['review PR 10', 'review PR 42', 'review PR 7', 'review PR 10'];
  await writeFile(join(home, '.claude', 'history.jsonl'), entries.map((display, i) =>
    JSON.stringify({ display, timestamp: start + i * 1000 })).join('\n'));

  const env = { ...process.env, HOME: home, USERPROFILE: home };
  delete env.GEMINI_CLI_HOME;
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [CLI, 'mcp'], env,
  }));
  t.after(() => client.close());

  const complete = async (name, argument, value) => (await client.complete({
    ref: { type: 'ref/prompt', name }, argument: { name: argument, value },
  })).completion.values;

  assert.ok((await client.listPrompts()).prompts.some((prompt) => prompt.name === 'review-pr-number'));
  // Most recent values first, no duplicates.
  assert.deepEqual(await complete('review-pr-number', 'number', ''), ['10', '7', '42']);
  assert.deepEqual(await complete('review-pr-number', 'number', '4'), ['42']);

  // A saved prompt has no history values, so its arguments stay plain.
  assert.equal((await client.callTool({
    name: 'save_prompt', arguments: { text: 'translate {text} to Turkish', name: 'translation' },
  })).content[0].text, 'Saved as "translation".');
  assert.deepEqual(await complete('translation', 'text', ''), []);
});
