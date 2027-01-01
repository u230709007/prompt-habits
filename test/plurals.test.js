import assert from 'node:assert/strict';
import { mkdtemp, rmdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { findHabits, keyOf, literalKeyOf } from '../src/habits.js';
import { openStore } from '../src/store.js';

test('common -es and -ies plurals match in both kinds of grouping key', () => {
  for (const key of [keyOf, literalKeyOf]) {
    assert.equal(key('fix the boxes'), key('fix the box'));
    assert.equal(key('check the entries'), key('check the entry'));
    assert.equal(key('list the processes'), key('list the process'));
    assert.equal(key('review the patches'), key('review the patch'));
    assert.equal(key('clean the caches'), key('clean the cache'));
    assert.equal(key('check the cookies'), key('check the cookie'));
    assert.equal(key('check the quizzes'), key('check the quiz'));
    assert.equal(key('check the files'), key('check the file'));
  }
});

test('plural matching leaves singular words and unrelated requests apart', () => {
  for (const key of [keyOf, literalKeyOf]) {
    assert.notEqual(key('check the series'), key('check the sery'));
    assert.notEqual(key('check the series'), key('check the serie'));
    assert.notEqual(key('check the species'), key('check the specy'));
    assert.notEqual(key('fix the process'), key('fix the proces'));
    assert.notEqual(key('fix the boxes'), key('fix the boxe'));
    assert.notEqual(key('clean the caches'), key('clean the cach'));
  }
});

test('literal matches count together without rewriting the suggested prompt', () => {
  const texts = ['inspect archived entries', 'inspect archived entry', 'inspect archived entries'];
  const [habit] = findHabits(texts.map((text, time) => ({ text, time })), { now: 3 });
  assert.ok(habit);
  assert.equal(habit.uses, 3);
  assert.equal(habit.text, texts[0]);
  assert.deepEqual(habit.wordings, texts.slice(0, 2));
});

test('prompts hidden under the old plural keys stay hidden', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'prompt-habits-plurals-'));
  const path = join(folder, 'store.json');
  await writeFile(path, JSON.stringify({ hidden: ['~ boxes fix', 'inspect archived entrie'] }));
  t.after(async () => {
    await unlink(path);
    await rmdir(folder);
  });
  const store = await openStore(path);
  assert.ok(store.isHidden('fix the boxes'));
  assert.ok(store.isHidden('inspect archived entries'));
  assert.ok(!store.isHidden('inspect archived boxes'));
});
