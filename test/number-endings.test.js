import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findHabits, keyOf, toTemplate } from '../src/habits.js';

test('number endings with the same case share a key in literal Turkish prompts', () => {
  const pairs = [
    ["PR 12'ye bak", "PR 15'e bak"],
    ["PR 12'nin testleri", "PR 15'in testleri"],
    ["PR 12'den al", "PR 13'ten al"],
    ["PR 12’de bekle", "PR 13’te bekle"],
    ["PR 6'ya ve 12'ye bak", "PR 9'a ve 15'e bak"],
    ["PR 6'nın testleri", "PR 3'ün testleri"],
  ];
  for (const [a, b] of pairs) assert.equal(keyOf(a), keyOf(b), `${a} | ${b}`);
});

test('different Turkish cases still describe different requests', () => {
  const prompts = ["PR 12'ye bak", "PR 12'nin bak", "PR 12'den bak", "PR 12'de bak", "PR 12'yi bak"];
  assert.equal(new Set(prompts.map(keyOf)).size, prompts.length);
  assert.notEqual(keyOf("PR 12'ye bak"), keyOf("PR 12'yeni bak"));
});

test('grouping keeps the original suffix in displayed templates', () => {
  const prompts = ["PR 12'ye bak", "PR 22'ye bak", "PR 15'e bak"];
  const now = Date.UTC(2026, 11, 30);
  const [habit, ...others] = findHabits(prompts.map((text, i) => ({ text, time: now - i * 60_000, session: `s${i}` })), { now });
  assert.equal(others.length, 0);
  assert.equal(habit.uses, 3);
  assert.equal(habit.text, "PR {number}'ye bak");
  assert.equal(toTemplate(prompts[2]), "PR {number}'e bak");
});
