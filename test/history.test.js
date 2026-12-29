import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { loadHistory, parseHistory } from '../src/index.js';

const isKept = (text) => parseHistory(JSON.stringify({ text, time: 1 }), (line) => line).length === 1;

test('skips prompts that contain a credential', () => {
  // Joined here so that secret scanners don't mistake these made-up values for real ones.
  const fake = (prefix) => prefix + 'abcdefghij'.repeat(3) + '1234567890';
  for (const text of [
    'connect to postgres://admin:hunter2@db.example.com/app',
    'use redis://:hunter2@localhost:6379',
    `curl -H "Authorization: Bearer ${fake('')}"`,
    `use ${fake('glpat-')}`,
    `use ${fake('hf_')}`,
    `use ${fake('npm_')}`,
    `use ${fake('ghp_')}`,
    `use ${fake('sk-')}`,
    'deploy with token=abc123secret',
  ]) {
    assert.ok(!isKept(text), text);
  }
});

test('keeps prompts that only look a little like one', () => {
  for (const text of [
    'summarize https://example.com:8080/a@b',
    'connect to postgres://localhost:5432/app',
    'add bearer authentication-middleware to the server',
    'run npm_config_registry',
    'explain how the token refresh works',
  ]) {
    assert.ok(isKept(text), text);
  }
});

test('skips a history file it cannot read and uses the rest', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'prompt-habits-'));
  t.after(() => rm(home, { recursive: true }));
  // A folder in place of the file: reading it fails for every user, root included.
  await mkdir(join(home, '.claude', 'history.jsonl'), { recursive: true });
  await mkdir(join(home, '.codex'));
  await writeFile(join(home, '.codex', 'history.jsonl'), JSON.stringify({ text: 'run the tests', ts: 1 }));
  const warn = t.mock.method(console, 'error', () => {});

  const entries = await loadHistory({ home });

  assert.deepEqual(entries.map((entry) => entry.text), ['run the tests']);
  assert.equal(warn.mock.callCount(), 1);
  assert.ok(warn.mock.calls[0].arguments[0].includes(join(home, '.claude', 'history.jsonl')));
});

test('an explicit home ignores history directories from the environment', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'prompt-habits-'));
  t.after(() => rm(home, { recursive: true }));
  await writeFile(join(home, 'history.jsonl'), JSON.stringify({
    text: 'run the tests', ts: 1, display: 'review the tests', timestamp: 1000,
  }));
  for (const key of ['CLAUDE_CONFIG_DIR', 'CODEX_HOME']) {
    const previous = process.env[key];
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
    process.env[key] = home;
  }
  assert.deepEqual(await loadHistory({ home }), []);
});

test('says nothing about a history file that does not exist', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'prompt-habits-'));
  t.after(() => rm(home, { recursive: true }));
  const warn = t.mock.method(console, 'error', () => {});

  assert.deepEqual(await loadHistory({ home }), []);
  assert.equal(warn.mock.callCount(), 0);
});
