import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const CLI = fileURLToPath(new URL('../src/cli.js', import.meta.url));
const run = promisify(execFile);

const historyWithHabits = async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'prompt-habits-nomatch-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  await mkdir(join(home, '.codex'));
  await writeFile(join(home, '.codex', 'history.jsonl'), Array.from({ length: 3 }, (_, i) =>
    JSON.stringify({ session_id: `match-${i}`, ts: Math.floor(Date.now() / 1000) - i * 60, text: 'deploy the website' }),
  ).join('\n'));
  const env = { ...process.env, HOME: home, USERPROFILE: home };
  delete env.CLAUDE_CONFIG_DIR;
  delete env.CODEX_HOME;
  delete env.GEMINI_CLI_HOME;
  return { home, env };
};

test('command line says when a draft matches no habit', async (t) => {
  const { home, env } = await historyWithHabits(t);
  const args = (extra) => [CLI, ...extra];

  const noMatch = await run(process.execPath, args(['zzz']), { env });
  assert.equal(noMatch.stdout.trim(), 'No repeated prompts match "zzz".');

  const noDraft = await run(process.execPath, args(['--min-uses', '9']), { env });
  assert.match(noDraft.stdout, /No repeated prompts found\./);

  const emptyHome = join(home, 'nobody');
  const empty = { ...env, HOME: emptyHome, USERPROFILE: emptyHome };
  const noHabits = await run(process.execPath, args(['zzz']), { env: empty });
  assert.match(noHabits.stdout, /No repeated prompts found\./);
});

test('suggest_prompts says when a draft matches no habit', async (t) => {
  const { home, env } = await historyWithHabits(t);
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [CLI, 'mcp'], env }));
  t.after(() => client.close());
  const call = async (args) => (await client.callTool({ name: 'suggest_prompts', arguments: args })).content[0].text;

  assert.equal(await call({ draft: 'zzz' }), 'No repeated prompts match "zzz".');
  assert.match(await call({ draft: 'dep' }), /deploy the website/);
  assert.match(await call({ after: 'deploy the website' }), /No repeated prompts found yet\./);

  const emptyHome = await mkdtemp(join(tmpdir(), 'prompt-habits-nomatch-empty-'));
  t.after(() => rm(emptyHome, { recursive: true, force: true }));
  const emptyClient = new Client({ name: 'test', version: '1.0.0' });
  await emptyClient.connect(new StdioClientTransport({
    command: process.execPath, args: [CLI, 'mcp'], env: { ...env, HOME: emptyHome, USERPROFILE: emptyHome },
  }));
  t.after(() => emptyClient.close());
  const emptyCall = (await emptyClient.callTool({ name: 'suggest_prompts', arguments: { draft: 'zzz' } })).content[0].text;
  assert.match(emptyCall, /No repeated prompts found yet\./);
});
