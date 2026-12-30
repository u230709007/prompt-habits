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
  delete env.GEMINI_CLI_HOME;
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
    if (i < 2) line('write the changelog', 120_000);
    if (i === 0) line('check formatting', 180_000);
    codex.push(JSON.stringify({ session_id: `c${i}`, ts: Math.floor(at / 1000), text: 'testleri çalıştır' }));
  }
  await writeFile(join(home, '.claude', 'history.jsonl'), `${claude.join('\n')}\n{broken\n`);
  await writeFile(join(home, '.codex', 'history.jsonl'), codex.join('\n'));
});

after(() => rm(home, { recursive: true, force: true }));

const connect = async (...args) => {
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [CLI, 'mcp', ...args], env }));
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

test('history braces stay literal over MCP and saved prompt placeholders still work', async (t) => {
  const braceHome = await mkdtemp(join(tmpdir(), 'prompt-habits-braces-'));
  t.after(() => rm(braceHome, { recursive: true, force: true }));
  await mkdir(join(braceHome, '.codex'));
  const prompts = ['explain {foo} here', 'review {number} PR 7'];
  await writeFile(join(braceHome, '.codex', 'history.jsonl'), Array.from({ length: 3 }, (_, i) =>
    prompts.map((text) => JSON.stringify({ session_id: `brace-${i}`, ts: Math.floor(Date.now() / 1000) - i, text })).join('\n'),
  ).join('\n'));
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [CLI, 'mcp'], env: { ...env, HOME: braceHome, USERPROFILE: braceHome } }));
  t.after(() => client.close());
  const { prompts: available } = await client.listPrompts();
  const literal = available.find((prompt) => prompt.name === 'explain-foo-here');
  assert.ok(literal);
  assert.deepEqual(literal.arguments ?? [], []);
  assert.equal((await client.getPrompt({ name: literal.name })).messages[0].content.text, 'explain {foo} here');

  const mixed = available.find((prompt) => prompt.name === 'review-number-pr-number');
  assert.deepEqual(mixed.arguments.map(({ name }) => name), ['number']);
  assert.equal((await client.getPrompt({ name: mixed.name, arguments: { number: '42' } })).messages[0].content.text, 'review {number} PR 42');
  await call(client, 'save_prompt', { name: 'saved-braces', text: 'show {{foo}} then {foo}' });
  assert.equal((await client.getPrompt({ name: 'saved-braces', arguments: { foo: 'value' } })).messages[0].content.text, 'show {foo} then value');

  assert.equal(await call(client, 'hide_prompt', { text: 'explain {{foo}} here' }), 'Hidden.');
  assert.ok(!(await promptNames(client)).includes('explain-foo-here'));
  assert.doesNotMatch(await call(client, 'suggest_prompts', { limit: 20 }), /explain/);
});

test('--min-uses sets the cutoff for the list and its empty message', async () => {
  const run = async (...args) => (await promisify(execFile)(process.execPath, [CLI, ...args], { env })).stdout;
  assert.match(await run('changelog'), /No repeated prompts match "changelog"\./);
  const found = JSON.parse(await run('--min-uses', '2', '--json', 'changelog'));
  assert.equal(found[0].uses, 2);
  assert.match(await run('--min-uses=5'), /used 5 times/);
  assert.match(await run('--min-uses', '1', 'formatting'), /used once/);
});

test('--min-uses applies to MCP commands and suggestions', async (t) => {
  const client = await connect('--min-uses', '2');
  t.after(() => client.close());
  assert.ok((await promptNames(client)).includes('write-the-changelog'));
  assert.match(await call(client, 'suggest_prompts', { draft: 'changelog' }), /write the changelog/);
  assert.match(await call(client, 'suggest_prompts', { draft: 'formatting' }), /No repeated prompts match "formatting"\./);
});

test('invalid --min-uses fails before listing or starting MCP', async () => {
  const run = promisify(execFile);
  for (const args of [['--min-uses', '0'], ['mcp', '--min-uses', '1.5']]) {
    await assert.rejects(run(process.execPath, [CLI, ...args], { env, timeout: 5000 }), /--min-uses must be/);
  }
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

test('saving over another prompt says what was replaced', async (t) => {
  const client = await connect();
  t.after(() => client.close());
  const save = (text) => call(client, 'save_prompt', { text, name: 'explain-this' });

  // The name belongs to a command from history first, then to a saved prompt.
  assert.equal(await save('explain this error'), 'Saved as "explain-this". It replaced: explain this');
  assert.equal(await save('explain this file'), 'Saved as "explain-this". It replaced: explain this error');
  assert.equal(await save('explain this file'), 'Saved as "explain-this".');
  await call(client, 'hide_prompt', { text: 'explain-this' });
  assert.equal(await save('explain this diff'), 'Saved as "explain-this".');
  await call(client, 'hide_prompt', { text: 'explain-this' });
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

test('suggestions refresh as a history file is edited or removed without restarting MCP', async (t) => {
  const liveHome = await mkdtemp(join(tmpdir(), 'prompt-habits-live-'));
  t.after(() => rm(liveHome, { recursive: true }));
  await mkdir(join(liveHome, '.claude'));
  const path = join(liveHome, '.claude', 'history.jsonl');
  const history = (display) => Array.from({ length: 3 }, (_, i) =>
    JSON.stringify({ display, timestamp: Date.now() - i * 1000 })).join('\n');
  await writeFile(path, history('review the tests'));
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [CLI, 'mcp'], env: { ...env, HOME: liveHome, USERPROFILE: liveHome },
  }));
  t.after(() => client.close());

  assert.match(await call(client, 'suggest_prompts'), /review the tests/);
  await writeFile(path, history('check formatting'));
  assert.match(await call(client, 'suggest_prompts'), /check formatting/);
  assert.doesNotMatch(await call(client, 'suggest_prompts'), /review the tests/);
  await rm(path);
  assert.match(await call(client, 'suggest_prompts'), /No repeated prompts/);
});

test('saved prompts are suggested immediately by MCP and the CLI', async (t) => {
  const savedHome = await mkdtemp(join(tmpdir(), 'prompt-habits-saved-'));
  t.after(() => rm(savedHome, { recursive: true, force: true }));
  const savedEnv = { ...env, HOME: savedHome, USERPROFILE: savedHome };
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [CLI, 'mcp'], env: savedEnv }));
  t.after(() => client.close());
  const run = async (...args) =>
    (await promisify(execFile)(process.execPath, [CLI, ...args], { env: savedEnv })).stdout;

  const text = 'translate {text} to Turkish';
  await call(client, 'save_prompt', { text, name: 'translation' });
  assert.equal(await call(client, 'suggest_prompts', { draft: 'trans' }), '1. translate {text} to Turkish (saved)');
  assert.match(await call(client, 'suggest_prompts', { draft: 'unrelated' }), /No repeated prompts/);

  const found = JSON.parse(await run('--json', '--min-uses', '9', 'trans'));
  assert.deepEqual(found.map(({ text, uses, reason }) => ({ text, uses, reason })), [{ text, uses: 0, reason: 'saved' }]);
  assert.deepEqual(JSON.parse(await run('--json', 'unrelated')), []);

  await call(client, 'save_prompt', { text, name: 'translation-alias' });
  assert.equal(await call(client, 'suggest_prompts', { draft: 'trans' }), '1. translate {text} to Turkish (saved)');
  await call(client, 'hide_prompt', { text });
  assert.match(await call(client, 'suggest_prompts', { draft: 'trans' }), /No repeated prompts/);
  assert.deepEqual(JSON.parse(await run('--json', 'trans')), []);
});

test('two habits with the same command name keep their names when their order changes', async (t) => {
  const collideHome = await mkdtemp(join(tmpdir(), 'prompt-habits-collide-'));
  t.after(() => rm(collideHome, { recursive: true, force: true }));
  await mkdir(join(collideHome, '.claude'));
  const base = Date.now() - 10 * 86_400_000;
  const write = async (errors, warnings) => {
    const lines = [];
    for (let i = 0; i < errors; i += 1) {
      lines.push(JSON.stringify({ display: 'run all tests and fix errors', timestamp: base + i * 1000 }));
    }
    for (let i = 0; i < warnings; i += 1) {
      lines.push(JSON.stringify({ display: 'run all tests and fix warnings', timestamp: base + 100_000 + i * 1000 }));
    }
    await writeFile(join(collideHome, '.claude', 'history.jsonl'), lines.join('\n'));
  };
  const namesForTexts = async () => {
    const client = new Client({ name: 'test', version: '1.0.0' });
    await client.connect(new StdioClientTransport({
      command: process.execPath, args: [CLI, 'mcp'], env: { ...env, HOME: collideHome, USERPROFILE: collideHome },
    }));
    const result = {};
    for (const { name } of (await client.listPrompts()).prompts) {
      result[name] = (await client.getPrompt({ name })).messages[0].content.text;
    }
    await client.close();
    return result;
  };

  await write(4, 3);
  const before = await namesForTexts();
  assert.deepEqual(Object.values(before).sort(), ['run all tests and fix errors', 'run all tests and fix warnings']);
  await write(3, 4);
  assert.deepEqual(await namesForTexts(), before);
});
