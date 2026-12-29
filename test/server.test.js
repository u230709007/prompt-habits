import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const CLI = fileURLToPath(new URL('../src/cli.js', import.meta.url));
let home;
let env;

before(async () => {
  home = await mkdtemp(join(tmpdir(), 'prompt-habits-'));
  env = { ...process.env, HOME: home, USERPROFILE: home };
  delete env.CLAUDE_CONFIG_DIR;
  delete env.CODEX_HOME;
  await mkdir(join(home, '.claude'));
  await mkdir(join(home, '.codex'));
  const claude = [];
  const codex = [];
  for (let i = 0; i < 4; i += 1) {
    const at = Date.now() - i * 86_400_000;
    const line = (display, offset) =>
      claude.push(JSON.stringify({ display, pastedContents: {}, timestamp: at + offset, project: '/p', sessionId: `s${i}` }));
    line(`review PR ${i}`, 0);
    line('commit and push', 60_000);
    line('/clear', 90_000);
    line('deploy with token=abc123secret', 95_000);
    line('explain this [Pasted text #1 +20 lines]', 99_000);
    codex.push(JSON.stringify({ session_id: `c${i}`, ts: Math.floor(at / 1000), text: 'testleri çalıştır' }));
  }
  await writeFile(join(home, '.claude', 'history.jsonl'), `${claude.join('\n')}\n{broken\n`);
  await writeFile(join(home, '.codex', 'history.jsonl'), codex.join('\n'));
});

after(() => rm(home, { recursive: true, force: true }));

const connect = async () => {
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [CLI, 'mcp'], env }));
  return client;
};
const call = async (client, name, args = {}) =>
  (await client.callTool({ name, arguments: args })).content[0].text;
const promptNames = async (client) => (await client.listPrompts()).prompts.map((prompt) => prompt.name).sort();

test('repeated prompts become commands with arguments', async () => {
  const client = await connect();
  assert.deepEqual(await promptNames(client), ['commit-and-push', 'explain-this', 'review-pr-number', 'testleri-calistir']);
  const { messages } = await client.getPrompt({ name: 'review-pr-number', arguments: { number: '42' } });
  assert.equal(messages[0].content.text, 'review PR 42');
  await client.close();
});

test('suggests, saves and hides over MCP', async () => {
  const client = await connect();
  assert.match(await call(client, 'suggest_prompts', { after: 'review PR 9' }), /^1\. commit and push \(followed that prompt 4 times\)/);
  assert.match(await call(client, 'suggest_prompts', { draft: 'test' }), /^1\. testleri çalıştır/);
  assert.doesNotMatch(await call(client, 'suggest_prompts', { limit: 20 }), /secret|clear/);

  assert.equal(await call(client, 'save_prompt', { text: 'translate {text} to Turkish', name: 'To Turkish' }), 'Saved as "to-turkish".');
  assert.ok((await promptNames(client)).includes('to-turkish'));
  await call(client, 'hide_prompt', { text: 'commit and push' });
  assert.ok(!(await promptNames(client)).includes('commit-and-push'));
  assert.doesNotMatch(await call(client, 'suggest_prompts', { limit: 20 }), /commit/);
  await client.close();

  const again = await connect();
  assert.deepEqual(await promptNames(again), ['explain-this', 'review-pr-number', 'testleri-calistir', 'to-turkish']);
  await call(again, 'hide_prompt', { text: 'to-turkish' });
  assert.ok(!(await promptNames(again)).includes('to-turkish'));
  await again.close();
  const store = JSON.parse(await readFile(join(home, '.prompt-habits', 'store.json'), 'utf8'));
  assert.deepEqual(store.saved, {});
});

test('hiding a typo leaves saved prompts and the hidden list unchanged', async (t) => {
  const client = await connect();
  t.after(() => client.close());
  await call(client, 'save_prompt', { text: 'write release notes', name: 'notes' });
  const path = join(home, '.prompt-habits', 'store.json');
  const before = await readFile(path, 'utf8');

  assert.equal(await call(client, 'hide_prompt', { text: 'write release ntes' }), 'No matching prompt found.');
  assert.equal(await readFile(path, 'utf8'), before);
  assert.ok((await promptNames(client)).includes('notes'));
  assert.equal(await call(client, 'hide_prompt', { text: 'write release notes' }), 'Hidden.');
  assert.ok(!(await promptNames(client)).includes('notes'));
});

test('command line', async () => {
  const run = promisify(execFile);
  const { stdout } = await run(process.execPath, [CLI, '--json', 'rev'], { env });
  assert.equal(JSON.parse(stdout)[0].text, 'review PR {number}');
  await assert.rejects(run(process.execPath, [CLI, '--limit', 'x'], { env }), /whole number/);
  const empty = { ...env, HOME: join(home, 'nobody'), USERPROFILE: join(home, 'nobody') };
  assert.match((await run(process.execPath, [CLI], { env: empty })).stdout, /No repeated prompts/);
});

test('the CLI reads both configured history directories outside the default home', async () => {
  const empty = join(home, 'empty');
  const custom = {
    ...env,
    HOME: empty,
    USERPROFILE: empty,
    CLAUDE_CONFIG_DIR: join(home, '.claude'),
    CODEX_HOME: join(home, '.codex'),
  };
  const { stdout } = await promisify(execFile)(process.execPath, [CLI, '--json'], { env: custom });
  const texts = JSON.parse(stdout).map((habit) => habit.text);
  assert.ok(texts.includes('review PR {number}'));
  assert.ok(texts.includes('testleri çalıştır'));
});

test('command line completes drafts starting with mcp instead of starting the server', async (t) => {
  const draftHome = await mkdtemp(join(tmpdir(), 'prompt-habits-draft-'));
  t.after(() => rm(draftHome, { recursive: true, force: true }));
  await mkdir(join(draftHome, '.codex'));
  await writeFile(join(draftHome, '.codex', 'history.jsonl'), Array.from({ length: 3 }, (_, i) =>
    JSON.stringify({ session_id: `draft-${i}`, ts: Math.floor(Date.now() / 1000) - i, text: 'mcp server setup guide' }),
  ).join('\n'));
  const draftEnv = { ...env, HOME: draftHome, USERPROFILE: draftHome };
  const run = promisify(execFile);
  const { stdout } = await run(process.execPath, [CLI, '--json', 'mcp', 'server', 'setup'], {
    env: draftEnv,
    timeout: 3000,
  });
  assert.equal(JSON.parse(stdout)[0].text, 'mcp server setup guide');
});
