import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keyOf } from '../src/index.js';

const SAME = [
  ['fix the first error', 'ilk hatayı düzelt'],
  ['only fix the error', 'sadece hatayı düzelt'],
  ['only fix the error', 'yalnızca hatayı düzelt'],
  ['fix every old file', 'her eski dosyayı düzelt'],
];

test('small English words match their Turkish equivalents', () => {
  for (const [english, turkish] of SAME) {
    assert.equal(keyOf(english), keyOf(turkish), `${english} | ${turkish}`);
  }
});

test('first and last remain different meanings', () => {
  assert.notEqual(keyOf('fix the first error'), keyOf('fix the last error'));
});
