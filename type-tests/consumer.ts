import type { McpServer } from '@modelcontextprotocol/server';
import {
  createServer, fillTemplate, findHabits, keyOf, loadHistory,
  parseHistory, suggest, toTemplate, variablesOf,
  type Entry, type Habit, type Suggestion,
} from 'prompt-habits';

const entry: Entry = { text: 'review PR 12', time: 1, project: 'demo', session: 'a' };
const entries: readonly Entry[] = [entry, entry, entry];
const habits: Habit[] = findHabits(entries, { minUses: 2, now: 1 });
const projectUses: number | undefined = habits[0]?.projects.get('demo');
const nextUses: number | undefined = habits[0]?.after.get('review');
const suggestions: Suggestion[] = suggest(habits, { draft: 'rev', after: 'run the tests', project: 'demo', limit: 3 });
const score: number | undefined = suggestions[0]?.score;
const reason: string | undefined = suggestions[0]?.reason;

const template: string = toTemplate(entry.text);
const key: string = keyOf(entry.text);
const variables: string[] = variablesOf(template);
const completed: string = fillTemplate(template, { number: 12 });
const unchanged: string = fillTemplate(template);
const parsed: Entry[] = parseHistory<{ display: string; timestamp: number }>(
  '{"display":"review PR 12","timestamp":1}',
  (line) => ({ text: line.display, time: line.timestamp }),
);
const loaded: Promise<Entry[]> = loadHistory({ home: '/synthetic/home' });
const loadedProject: Promise<Entry[]> = loadHistory({ project: '/synthetic/project' });
const defaults: Promise<Entry[]> = loadHistory();
const server: Promise<McpServer> = createServer({ home: '/synthetic/home', storePath: '/synthetic/store.json', project: 'demo', version: '0.1.0' });
const defaultServer: Promise<McpServer> = createServer();
const customServer: Promise<McpServer> = createServer({ minUses: 2 });

// @ts-expect-error Entries need numeric timestamps.
findHabits([{ text: 'review PR 12', time: '1' }]);
// @ts-expect-error Context limit is a number.
suggest(habits, { limit: 'three' });
// @ts-expect-error Template and key functions expect strings.
keyOf(12);
// @ts-expect-error A history reader must return an entry with text and time.
parseHistory('{}', () => ({ text: 'review PR 12' }));
// @ts-expect-error Home is a path string.
loadHistory({ home: 123 });
// @ts-expect-error Project is a path string.
loadHistory({ project: 123 });
// @ts-expect-error The server's minimum use count must be a number.
createServer({ minUses: 'two' });
// @ts-expect-error The returned server is not an arbitrary object.
defaultServer.then((value) => value.notARealMethod());
