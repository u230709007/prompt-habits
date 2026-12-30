import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));

async function setup(t) {
  const home = await mkdtemp(join(tmpdir(), 'prompt-habits-cli-store-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const env = { ...process.env, HOME: home, USERPROFILE: home };
  delete env.CLAUDE_CONFIG_DIR;
  delete env.CODEX_HOME;
  delete env.GEMINI_CLI_HOME;
  const run = async (...args) => (await promisify(execFile)(process.execPath, [cli, ...args], { env })).stdout.trim();
  const dir = join(home, '.prompt-habits');
  return { run, home, dir, path: join(dir, 'store.json') };
}

async function history(home, texts) {
  await mkdir(join(home, '.codex'));
  const rows = texts.flatMap((text) => Array.from({ length: 3 }, (_, i) =>
    JSON.stringify({ session_id: `session-${i}`, ts: Math.floor(Date.now() / 1000) - i, text })));
  await writeFile(join(home, '.codex', 'history.jsonl'), rows.join('\n'));
}

test('management flags do not replace plain-word draft suggestions', async (t) => {
  const { run, home, path } = await setup(t);
  await history(home, ['save the notes', 'hide the panel']);
  assert.match(await run('save'), /save the notes/i);
  assert.match(await run('hide'), /hide the panel/i);
  await run('unhide');
  await run('list-saved');
  await assert.rejects(readFile(path), { code: 'ENOENT' });
});

test('save, list and replace a named template without a history', async (t) => {
  const { run, path } = await setup(t);
  assert.deepEqual(JSON.parse(await run('--list-saved', '--json')), []);
  await assert.rejects(readFile(path), { code: 'ENOENT' });
  assert.match(await run('--save', 'translate {text} to Turkish', '--name', 'To Turkish'), /to-turkish/);
  assert.deepEqual(JSON.parse(await run('--list-saved', '--json')), [
    { name: 'to-turkish', text: 'translate {text} to Turkish' },
  ]);
  assert.match(await run('--save', 'translate {text} to English', '--name', 'To Turkish'), /replaced.*Turkish/i);
  assert.match(await run('--list-saved'), /to-turkish.*translate \{text\} to English/s);
  assert.match(await run('trans'), /translate \{text\} to English/);
});

test('hide a history suggestion then restore it by its listed key', async (t) => {
  const { run, home, path } = await setup(t);
  await history(home, ['review PR 42', 'run the tests']);
  assert.match(await run(), /review PR \{number\}/i);
  assert.match(await run('--hide', 'review PR {number}'), /Hidden/i);
  assert.doesNotMatch(await run(), /review PR/i);
  const keys = JSON.parse(await run('--list-hidden', '--json'));
  assert.equal(keys.length, 1);
  assert.equal(await run('--list-hidden'), keys[0]);
  const before = await readFile(path, 'utf8');
  await assert.rejects(run('--unhide', 'missing key'), /No matching hidden key/);
  assert.equal(await readFile(path, 'utf8'), before);
  assert.match(await run('--unhide', keys[0]), /Unhidden/i);
  assert.deepEqual(JSON.parse(await run('--list-hidden', '--json')), []);
  assert.match(await run(), /review PR \{number\}/i);
  assert.match(await run(), /run the tests/i);
});

test('hide a saved name forgets the saved template and unknown text does not write', async (t) => {
  const { run, path } = await setup(t);
  await run('--save', 'write release notes', '--name', 'notes');
  const before = await readFile(path, 'utf8');
  await assert.rejects(run('--hide', 'write relase notes'), /No matching prompt/);
  assert.equal(await readFile(path, 'utf8'), before);
  assert.match(await run('--hide', 'notes'), /forgotten from saved prompts/i);
  assert.deepEqual(JSON.parse(await run('--list-saved', '--json')), []);
  await run('--save', 'write release notes', '--name', 'notes');
  assert.match(await run('--hide', 'write release notes'), /forgotten from saved prompts/i);
  assert.deepEqual(JSON.parse(await run('--list-saved', '--json')), []);
  const [key] = JSON.parse(await run('--list-hidden', '--json'));
  await run('--unhide', key);
  assert.deepEqual(JSON.parse(await run('--list-saved', '--json')), []);
});

test('restoring a listed legacy key leaves other hidden keys and store fields untouched', async (t) => {
  const { run, dir, path } = await setup(t);
  await mkdir(dir);
  const data = { saved: { notes: 'write release notes' }, hidden: ['review pr {number}', 'run tests'], other: 42 };
  const content = JSON.stringify(data);
  await writeFile(path, content);
  assert.deepEqual(JSON.parse(await run('--list-hidden', '--json')), data.hidden);
  assert.deepEqual(JSON.parse(await run('--list-saved', '--json')), [{ name: 'notes', text: 'write release notes' }]);
  assert.equal(await readFile(path, 'utf8'), content);
  await run('--unhide', data.hidden[0]);
  assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), { ...data, hidden: [data.hidden[1]] });
});

test('listing a damaged store reports it without moving or overwriting it', async (t) => {
  const { run, dir, path } = await setup(t);
  await mkdir(dir);
  await writeFile(path, '{broken');
  await assert.rejects(run('--list-saved'), /damaged/i);
  await assert.rejects(run('--list-hidden'), /damaged/i);
  assert.deepEqual(await readdir(dir), ['store.json']);
  assert.equal(await readFile(path, 'utf8'), '{broken');
});

test('rejects mixed or empty management requests before opening the store', async (t) => {
  const { run, path } = await setup(t);
  for (const args of [
    ['--save', 'write notes', '--hide', 'write notes'],
    ['--save', 'write notes', 'draft'],
    ['--save', '   '],
    ['--hide', ''],
    ['--unhide', '   '],
    ['--name', 'notes'],
    ['--list-saved', '--limit', '2'],
    ['--list-hidden', '--min-uses', '2'],
    ['--list-saved', 'mcp'],
    ['--hide', 'write notes', '--json'],
    ['--save', 'write notes', '--name', '   '],
  ]) await assert.rejects(run(...args), { code: 1 });
  await assert.rejects(readFile(path), { code: 'ENOENT' });
});
