import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { keyOfTemplate, literalKeyOf, previousPluralKeyOf } from './habits.js';

export const defaultStorePath = (home = homedir()) => join(home, '.prompt-habits', 'store.json');

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isStore = (data) =>
  isObject(data) &&
  (data.saved === undefined || isObject(data.saved)) &&
  (data.hidden === undefined || Array.isArray(data.hidden));

/** Reads the store. A damaged file is set aside, so that nothing in it is overwritten. */
async function readStore(path, { repair = true } = {}) {
  const empty = { saved: {}, hidden: [] };
  let content;
  try {
    content = await readFile(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return empty;
    throw new Error(`Can't read ${path}: ${error.message}`, { cause: error });
  }
  try {
    const data = JSON.parse(content);
    if (isStore(data)) return { ...empty, ...data };
  } catch {
    // Handled below, like valid JSON of the wrong shape.
  }
  if (!repair) throw new Error(`${path} is damaged. No changes were made.`);
  const aside = `${path}.${Date.now()}.bad`;
  await rename(path, aside);
  // stdout belongs to the MCP protocol.
  console.error(`${path} is damaged, so saved prompts were not loaded. The file was moved to ${aside}`);
  return empty;
}

// Older stores counted each date or version as three numbers, shifting any later numbers too.
function hiddenKeys(text) {
  const id = literalKeyOf(text);
  const expanded = id.replace(/(?<!\{)\{(?:date|version)\d*\}(?!\})/g, '{number} {number} {number}');
  if (expanded === id) return [id];
  let n = 0;
  const legacy = expanded.replace(/(?<!\{)\{number\d*\}(?!\})/g, () => {
    n += 1;
    return n === 1 ? '{number}' : `{number${n}}`;
  });
  return [id, legacy];
}

const HAS_ES_ENDING = /es\b/i;

// Older keys kept a Turkish number ending as a separate word, without
// the apostrophe. The most common wording may now have a different ending.
function matchesHidden(text) {
  const key = keyOfTemplate(text);
  const keys = hiddenKeys(text);
  const hasEnding = /(?:\d|\{number\d*\})['’]/u.test(text);
  // Compute the old key at most once per prompt, only if a stored key needs it.
  let previous;
  return (id) => {
    if (typeof id !== 'string') return false;
    if (id === key || keys.includes(id)) return true;
    if (previous === undefined) previous = HAS_ES_ENDING.test(text) ? previousPluralKeyOf(text) : null;
    if (id === previous) return true;
    // Keys that start with ~ already hold the meaning. Older ones hold words in one language.
    if (id.startsWith('~')) return false;
    const plain = hasEnding ? id.replace(/(\{number\d*\}) y?[ıiuü](?= |$)/gu, '$1') : id;
    return keys.includes(plain) || keyOfTemplate(plain) === key;
  };
}

/** Prompts the person saved or hid on purpose. Everything else is derived from history. */
export async function openStore(path = defaultStorePath(), options) {
  let data = await readStore(path, options);
  let queue = Promise.resolve();

  /** Applies a change to the file as it is now, since another client may have written to it. */
  const update = (change) => {
    const result = queue.then(async () => {
      const latest = await readStore(path, options);
      if (change(latest) === false) {
        data = latest;
        return;
      }
      const temporary = `${path}.${process.pid}.tmp`;
      await mkdir(dirname(path), { recursive: true });
      await writeFile(temporary, JSON.stringify(latest, null, 2), { mode: 0o600 });
      await rename(temporary, path);
      data = latest;
    });
    // A failed write is reported to its caller, and must not block the next one.
    queue = result.catch(() => {});
    return result;
  };

  return {
    get saved() {
      return Object.entries(data.saved).map(([name, text]) => ({ name, text }));
    },
    get hidden() {
      return [...data.hidden];
    },
    isHidden: (text) => data.hidden.some(matchesHidden(text)),
    /** Returns the text that was saved under this name before, if any. */
    save: async (name, text) => {
      let previous;
      await update((latest) => {
        if (Object.hasOwn(latest.saved, name)) previous = latest.saved[name];
        latest.saved[name] = text;
        const matches = matchesHidden(text);
        latest.hidden = latest.hidden.filter((id) => !matches(id));
      });
      return previous;
    },
    /** Restores a suppressed history prompt by the exact key shown in the hidden list. */
    unhide: async (key) => {
      let removed = false;
      await update((latest) => {
        if (!latest.hidden.includes(key)) return false;
        latest.hidden = latest.hidden.filter((id) => id !== key);
        removed = true;
      });
      return removed;
    },
    /** Forgets a saved prompt, or stops suggesting one found in history. */
    hide: (text) =>
      update((latest) => {
        const id = keyOfTemplate(text);
        for (const [name, saved] of Object.entries(latest.saved)) {
          if (name === text || saved === text) delete latest.saved[name];
        }
        if (id && !latest.hidden.includes(id)) latest.hidden.push(id);
      }),
  };
}
