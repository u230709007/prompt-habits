import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fillTemplate, findHabits, keyOf, suggest, toTemplate, variablesOf } from '../src/index.js';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const NOW = Date.UTC(2026, 11, 28);

/** Repeats a run of prompts, one minute apart, once a day. */
const daily = (texts, days, extra = {}) =>
  Array.from({ length: days }, (_, day) =>
    texts.map((text, index) => ({ text, time: NOW - (day + 1) * DAY + index * MINUTE, session: `s${day}`, ...extra })),
  ).flat();

const habitsOf = (entries) => findHabits(entries, { now: NOW });

test('toTemplate replaces the parts that change', () => {
  assert.equal(toTemplate('review PR 12'), 'review PR {number}');
  assert.equal(toTemplate('summarize https://example.com/a/1?b=2'), 'summarize {url}');
  assert.equal(toTemplate('add tests for src/lib/date.ts'), 'add tests for {path}');
  assert.equal(toTemplate('explain utils.py'), 'explain {path}');
  assert.equal(toTemplate('open ./notes and ~/work/app and lib/date.ts'), 'open {path} and {path2} and {path3}');
  assert.equal(toTemplate('rename "foo" to "bar"'), 'rename {text} to {text2}');  assert.equal(toTemplate('「要約して」と「翻訳して」'), '{text}と{text2}');  assert.equal(toTemplate('『总结』和『翻译』'), '{text}和{text2}');
  assert.equal(toTemplate('compare 1 and 2'), 'compare {number} and {number2}');
});

test('single-quoted arguments group with double-quoted arguments', () => {
  assert.equal(toTemplate("rename 'foo' to 'bar'"), 'rename {text} to {text2}');
  assert.equal(toTemplate("rename 'app.js' to 'main.ts'"), 'rename {text} to {text2}');
  assert.equal(toTemplate("explain 'don't stop'"), 'explain {text}');
  assert.equal(toTemplate("compare ('foo') and 'bar'."), 'compare ({text}) and {text2}.');
  const habits = habitsOf(daily(["rename 'foo' to 'bar'", 'rename "x" to "y"', "rename 'a' to 'b'"], 1));
  assert.equal(habits.length, 1);
  assert.equal(habits[0].text, 'rename {text} to {text2}');
  assert.equal(habits[0].uses, 3);
});

test('apostrophes in ordinary words are not quote boundaries', () => {
  for (const text of ["don't change the user's name", "Ayşe'nin ve Mehmet'in dosyası", "öğrencilerin' notları", "explain 'unfinished", "a' b' c"]) {
    assert.equal(toTemplate(text), text);
  }
  assert.equal(toTemplate("don't rename 'foo' to 'bar'"), "don't rename {text} to {text2}");
});

test('Windows paths in different folders count toward one habit', () => {
  const prompts = ['open C:\\src\\app\\main.js', 'open d:\\work\\other.js', 'open E:/data/2026-12-28.md'];
  const [habit] = habitsOf(daily(prompts, 1));
  assert.equal(habit?.text, 'open {path}');
  assert.equal(habit.uses, 3);
  assert.equal(fillTemplate(habit.text, { path: 'F:\\new\\lib.js' }), 'open F:\\new\\lib.js');
});

test('Windows paths keep their position alongside other arguments', () => {
  assert.equal(toTemplate('open C:\\src\\app\\main.js'), 'open {path}');
  assert.equal(
    toTemplate('copy ./notes to \\\\server\\share\\Özet.md and C:\\build\\1.2.3\\README.'),
    'copy {path} to {path2} and {path3}.',
  );
  assert.equal(toTemplate('see "D:\\my files\\a.js" and https://example.org/C:/src'), 'see {text} and {url}');
  assert.equal(toTemplate('use C: drive and \\n for newlines'), 'use C: drive and \\n for newlines');
});

test('a version or date takes one argument', () => {
  assert.equal(toTemplate('bump to 1.2.3'), 'bump to {version}');
  assert.equal(toTemplate('summarize 2026-12-28'), 'summarize {date}');
  const template = toTemplate('compare 1.2.3 on 2026-01-02 with 10.12.30 on 2026-12-28.');
  assert.deepEqual(variablesOf(template), ['version', 'date', 'version2', 'date2']);
  assert.equal(
    fillTemplate(template, { version: '3.0.0', date: '2026-03-04', version2: '3.1.0', date2: '2026-04-05' }),
    'compare 3.0.0 on 2026-03-04 with 3.1.0 on 2026-04-05.',
  );
});

test('dates and versions respect other variables and dotted addresses', () => {
  assert.equal(
    toTemplate('PR 7 for 1.2.3 in /docs/2026-12-28.md at https://example.org/1.2.3 "2026-12-28"'),
    'PR {number} for {version} in {path} at {url} {text}',
  );
  assert.equal(toTemplate('check 192.0.2.1'), 'check {ip}');
});

test('toTemplate leaves ordinary text alone', () => {
  for (const text of ['use the and/or', 'move to v2 and python3', "don't stop", 'e.g. this one']) {
    assert.equal(toTemplate(text), text);
  }
});

test('variablesOf and fillTemplate', () => {
  assert.deepEqual(variablesOf('rename {text} to {text2} in {text}'), ['text', 'text2']);
  assert.equal(fillTemplate('fix {path} line {number}', { path: 'a.js' }), 'fix a.js line {number}');
  assert.equal(fillTemplate('{text}', { text: '$& {number}' }), '$& {number}');
});

test('literal braces are not inferred arguments, even beside generated placeholders', () => {
  const literal = toTemplate('explain {foo} here');
  assert.equal(literal, 'explain {{foo}} here');
  assert.deepEqual(variablesOf(literal), []);
  assert.equal(fillTemplate(literal, { foo: 'ignored' }), 'explain {foo} here');

  const mixed = toTemplate('show {number} and {number2} for PR 7 and 8');
  assert.equal(mixed, 'show {{number}} and {{number2}} for PR {number} and {number2}');
  assert.deepEqual(variablesOf(mixed), ['number', 'number2']);
  assert.equal(fillTemplate(mixed, { number: '42', number2: '43' }), 'show {number} and {number2} for PR 42 and 43');

  for (const text of ['keep {{foo}}', 'show an unmatched { brace', 'ordinary text }']) {
    assert.equal(fillTemplate(toTemplate(text)), text);
  }
  assert.deepEqual(variablesOf('save {{foo}} with {foo}'), ['foo']);
  assert.equal(fillTemplate('save {{foo}} with {foo}', { foo: '{bar}' }), 'save {foo} with {bar}');
});

test('a literal placeholder and an inferred argument remain distinct habits', () => {
  const habits = habitsOf([...daily(['review PR {number}'], 3), ...daily(['review PR 7', 'review PR 8', 'review PR 9'], 1)]);
  const texts = habits.map((habit) => habit.text).sort();
  assert.deepEqual(texts, ['review PR {number}', 'review PR {{number}}']);
  assert.notEqual(keyOf('review PR {number}'), keyOf('review PR 7'));
  assert.notEqual(keyOf('review PR {number}'), keyOf('review PR {{number}}'));
});

test('keyOf joins wordings that ask for the same thing', () => {
  assert.equal(keyOf('Run the tests!'), keyOf('please run test'));
  assert.equal(keyOf('fix issue 4'), keyOf('Fix issue 19.'));
  assert.equal(keyOf('testleri çalıştır'), keyOf('knk testleri çalıştır lütfen'));
});

test('keyOf joins dotted Turkish capital I with lowercase i', () => {
  const key = keyOf('incele bu dosyayı');
  assert.equal(keyOf('İncele bu dosyayı'), key);
  assert.equal(keyOf('I\u0307ncele bu dosyayı'), key);
  assert.equal(keyOf('i\u0307ncele bu dosyayı'), key);
  assert.notEqual(keyOf('ıncele bu dosyayı'), key);
  assert.notEqual(keyOf('incele bu dosyayi'), key);
});

test('Turkish endings on a PR number count toward one habit without changing its wording', () => {
  const prompts = ["PR 12'yi incele", "PR 15'i incele", "PR 22'yi incele"];
  const habits = habitsOf(daily(prompts, 1));
  assert.equal(habits.length, 1);
  assert.equal(habits[0].uses, 3);
  assert.equal(habits[0].text, "PR {number}'yi incele");
  assert.equal(toTemplate(prompts[1]), "PR {number}'i incele");
  assert.deepEqual(suggest(habits, { after: prompts[1] }), []);
});

test('keyOf folds only complete Turkish object endings attached to numbers', () => {
  assert.equal(keyOf("PR 16'yı ve 13’ü incele"), keyOf("PR 19'u ve 15'İ incele"));
  assert.equal(keyOf("PR 15'I\u0307 incele"), keyOf("PR 13'u\u0308 incele"));
  const plain = keyOf('PR 12 incele');
  for (const text of ["PR 12's incele", "PR 12'den incele", "PR 12'yine incele", 'PR 12 yi incele']) {
    assert.notEqual(keyOf(text), plain);
  }
  assert.notEqual(keyOf("a.js'i dene"), keyOf('a.js dene'));
});

test('keyOf keeps opposites apart', () => {
  assert.notEqual(keyOf('enable dark mode'), keyOf('disable dark mode'));
  assert.notEqual(keyOf('commit and push'), keyOf("commit but don't push"));
});

test('findHabits needs three uses, and ignores one-word replies', () => {
  const habits = habitsOf([...daily(['run the tests', 'yes'], 3), ...daily(['write a poem'], 2)]);
  assert.deepEqual(habits.map((habit) => habit.text), ['run the tests']);
  assert.equal(habits[0].uses, 3);
});

test('findHabits shows the most common wording', () => {
  const habits = habitsOf([...daily(['run the tests'], 2), ...daily(['Run tests'], 3)]);
  assert.equal(habits[0].text, 'Run tests');
  assert.equal(habits[0].uses, 5);
});

test('recent habits rank above old ones', () => {
  const old = daily(['deploy to staging'], 5).map((entry) => ({ ...entry, time: entry.time - 200 * DAY }));
  assert.equal(habitsOf([...old, ...daily(['run the tests'], 3)])[0].text, 'run the tests');
});

test('suggest completes a draft', () => {
  const habits = habitsOf(daily(['run the tests', 'review this diff'], 4));
  assert.deepEqual(suggest(habits, { draft: 'rev' }).map((s) => s.text), ['review this diff']);
  assert.deepEqual(suggest(habits, { draft: 'please rev' }).map((s) => s.text), ['review this diff']);
  assert.deepEqual(suggest(habits, { draft: 'xyz' }), []);
});

test('suggest puts what usually comes next first', () => {
  const habits = habitsOf([...daily(['run the tests', 'commit and push'], 4), ...daily(['explain this file'], 12, { session: 'x' })]);
  assert.equal(suggest(habits)[0].text, 'explain this file');
  const [next] = suggest(habits, { after: 'Run tests' });
  assert.equal(next.text, 'commit and push');
  assert.equal(next.reason, 'followed that prompt 4 times');
  assert.ok(!suggest(habits, { after: 'Run tests' }).some((s) => s.text === 'run the tests'));
});

test('suggest prefers habits of the current project', () => {
  const habits = habitsOf([...daily(['run the tests'], 5, { project: '/a' }), ...daily(['build the docs'], 4, { project: '/b' })]);
  assert.equal(suggest(habits, { project: '/b' })[0].text, 'build the docs');
  assert.equal(suggest(habits, { limit: 1 }).length, 1);
});

test('stays fast on a long history', () => {
  const entries = Array.from({ length: 50_000 }, (_, i) => ({ text: `prompt about topic${i % 9000} in detail`, time: NOW - i * MINUTE }));
  const start = performance.now();
  assert.equal(habitsOf(entries).length, 9000);
  assert.ok(performance.now() - start < 5000);
});

test('git commit hashes take one distinct argument', () => {
  const long = '1234567890abcdef1234567890abcdef12345678';
  assert.equal(long.length, 40);
  const template = toTemplate(`compare a1b2c3d with 09F8E7D6 and ${long}`);
  assert.equal(template, 'compare {commit} with {commit2} and {commit3}');
  assert.deepEqual(variablesOf(template), ['commit', 'commit2', 'commit3']);
  assert.equal(fillTemplate(template, { commit: 'a123456', commit2: 'b123456', commit3: 'c123456' }),
    'compare a123456 with b123456 and c123456');
  assert.equal(toTemplate('revert (1234abc), then PR 42'), 'revert ({commit}), then PR {number}');
});

test('commit hashes do not consume hex words, partial identifiers, dates or paths', () => {
  assert.equal(toTemplate('keep defaced and deadbeef and ab12cd'), 'keep defaced and deadbeef and ab12cd');
  const long = '1' + 'abcdef'.repeat(7);
  assert.equal(toTemplate(`keep item_a1b2c3d and a1b2c3d_more and éa1b2c3d and a1b2c3d\u0301 and ${long}`),
    `keep item_a1b2c3d and a1b2c3d_more and éa1b2c3d and a1b2c3d\u0301 and ${long}`);
  assert.equal(toTemplate('see https://example.com/a1b2c3d and /tmp/a1b2c3d on 2026-12-28'),
    'see {url} and {path} on {date}');
});

test('different git commits count toward the same habit', () => {
  const [habit] = habitsOf(daily(['revert a1b2c3d', 'revert 9f8e7d6', 'revert 7acbdef'], 1));
  assert.equal(habit?.text, 'revert {commit}');
  assert.equal(habit.uses, 3);
});

test('suggest counts a project and its nested folders together', () => {
  const habits = habitsOf([
    ...daily(['run all tests'], 5, { project: '/work/application' }),
    ...daily(['build the docs'], 2, { project: '/work/app/api' }),
    ...daily(['build the docs'], 2, { project: '/work/app' }),
    ...daily(['build the docs'], 1, { project: '/work/app/ui' }),
  ]);
  const [here, other] = suggest(habits, { project: '/work/app' });
  assert.equal(here.text, 'build the docs');
  assert.equal(here.reason, 'used 5 times, 5 in this project');
  assert.equal(other.reason, 'used 5 times');

  const nested = suggest(habits, { project: '/work/app/api/' });
  assert.equal(nested[0].reason, 'used 5 times, 4 in this project');
});

test('project matching uses path boundaries on both platforms without guessing relative paths', () => {
  const habits = habitsOf([
    ...daily(['build the docs'], 3, { project: 'C:\\Work\\App\\api' }),
    ...daily(['run all tests'], 3, { project: 'C:\\Work\\Application' }),
    ...daily(['check build logs'], 3, { project: 'D:\\Work\\App\\api' }),
    ...daily(['inspect output'], 3, { project: 'app' }),
    ...daily(['check release notes'], 3, { project: 123 }),
  ]);
  const found = suggest(habits, { project: 'c:/work/app' });
  assert.equal(found[0].text, 'build the docs');
  assert.equal(found[0].reason, 'used 3 times, 3 in this project');
  assert.ok(found.slice(1).every((entry) => entry.reason === 'used 3 times'));
  assert.ok(!suggest(habits, { project: 'app/sub' }).some((entry) => entry.reason.includes('in this project')));
});

test('recognizes additional bare file names as path arguments', () => {
  for (const filename of ['App.vue', 'notes.txt', 'data.csv', 'x.ipynb', 'a.swift', 'main.dart', 'Dockerfile']) {
    assert.equal(toTemplate(`open ${filename}`), 'open {path}', filename);
  }
  assert.equal(toTemplate('read docker/Dockerfile before src/App.vue.'), 'read {path} before {path2}.');
});

test('extra path types leave ordinary words and unrelated extensions alone', () => {
  assert.equal(toTemplate('explain Dockerfiles and Dockerfile.dev and my-Dockerfile'), 'explain Dockerfiles and Dockerfile.dev and my-Dockerfile');
  assert.equal(toTemplate('keep App.vuex and data.csvx'), 'keep App.vuex and data.csvx');
  assert.equal(toTemplate('edit Dockerfile.'), 'edit {path}.');
});

test('additional file names are grouped as a single habit', () => {
  const [habit] = habitsOf(daily(['explain App.vue', 'explain notes.txt', 'explain Dockerfile'], 1));
  assert.equal(habit?.text, 'explain {path}');
  assert.equal(habit.uses, 3);
  assert.equal(fillTemplate(habit.text, { path: 'main.dart' }), 'explain main.dart');
});

test('saved suggestions take precedence and do not duplicate an equivalent history habit', () => {
  const habits = findHabits([
    { text: 'review PR 1', time: 1 },
    { text: 'review PR 2', time: 2 },
    { text: 'review PR 3', time: 3 },
  ], { now: 3 });
  const saved = ['review PR {number}', 'write release notes', 'write release notes'];
  assert.deepEqual(suggest(habits, { saved }).map(({ text, reason }) => ({ text, reason })), [
    { text: 'review PR {number}', reason: 'saved' },
    { text: 'write release notes', reason: 'saved' },
  ]);
  assert.equal(suggest(habits, { saved, limit: 1 }).length, 1);
  assert.deepEqual(suggest(habits, { saved, draft: 'release' }).map(({ text }) => text), ['write release notes']);
  assert.deepEqual(suggest(habits, { saved, after: 'review PR 4' }).map(({ text }) => text), ['write release notes']);
});
