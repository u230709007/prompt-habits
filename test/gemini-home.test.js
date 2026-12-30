import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { loadHistory } from '../src/index.js';

test('GEMINI_CLI_HOME replaces the home directory but keeps the .gemini subfolder', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'prompt-habits-gemini-'));
  t.after(() => rm(home, { recursive: true }));
  const custom = join(home, 'custom');
  for (const [root, message] of [[home, 'review the tests'], [custom, 'update the docs']]) {
    const dir = join(root, '.gemini', 'tmp', 'project');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'logs.json'), JSON.stringify([
      { type: 'user', message, timestamp: '2026-12-30T10:00:00.000Z' },
    ]));
  }

  for (const key of ['HOME', 'USERPROFILE', 'CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'GEMINI_CLI_HOME']) {
    const previous = process.env[key];
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
    process.env[key] = home;
  }
  process.env.GEMINI_CLI_HOME = custom;
  const prompts = async (options) => (await loadHistory(options)).map((entry) => entry.text);
  assert.deepEqual(await prompts({ project: home }), ['update the docs']);
  assert.deepEqual(await prompts({ home }), ['review the tests']);
  delete process.env.GEMINI_CLI_HOME;
  assert.deepEqual(await prompts({ project: home }), ['review the tests']);
});
