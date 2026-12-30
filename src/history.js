import { existsSync } from 'node:fs';
import { open, readFile, readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

/**
 * @typedef {object} Entry
 * @property {string} text
 * @property {number} time Milliseconds since the epoch
 * @property {string} [project]
 * @property {string} [session]
 */

// Common shapes of credentials. A prompt containing one is never read into memory for suggestions.
const SECRET = new RegExp(
  [
    /\b(?:sk|pk|rk)[-_][\w-]{16,}/,
    /\bgh[pousr]_\w{20,}|\bgithub_pat_\w{20,}|\bglpat-[\w-]{16,}/,
    /\bhf_\w{20,}|\bnpm_\w{20,}/,
    /\bxox[abprs]-[\w-]{10,}/,
    /\bAKIA[A-Z0-9]{16}\b|\bAIza[\w-]{30,}/,
    /\beyJ[\w-]{10,}\.[\w-]{10,}/,
    /-----BEGIN [A-Z ]*PRIVATE KEY/,
    // postgres://user:pass@host
    /\b[a-z][a-z\d+.-]*:\/\/[^\s/:@]*:[^\s/@]+@/,
    // The digit keeps "bearer authentication-middleware" out.
    /\bbearer\s+(?=\S*\d)[\w.~+/=-]{16,}/,
    /\bSG\.[\w-]{16,}\.[\w-]{16,}/,
    /\bwhsec_[\w-]{16,}/,
    /\bGOCSPX-[\w-]{16,}/,
    /https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9]+\/[A-Za-z0-9]+\/[A-Za-z0-9]+/,
    // No \b in front: it doesn't see ş as a letter, so it would miss "şifre". Endings may be Turkish too (parolası).
    /(?:password|passwd|secret|token|api[_ -]?key|ş[iİ]fre|parola)[\wçğıöşüİ-]*\s*[:=]\s*\S+/,
  ]
    .map((pattern) => pattern.source)
    .join('|'),
  'i',
);

// What Claude Code leaves in place of pasted content: [Pasted text #1 +20 lines], [Image #2]
const ATTACHMENT = /\[(?:Pasted text|Image|\.\.\.Truncated text) #\d+[^\]]*\]/g;

// The filters every history shares: real text, no slash or shell commands, no credentials.
function keep({ text, time, ...rest }) {
  if (typeof text !== 'string' || !Number.isFinite(time)) return undefined;
  const cleaned = text.replace(ATTACHMENT, ' ').trim();
  // Slash commands and ! shell commands are already one keystroke away.
  if (!cleaned || /^[/!]/.test(cleaned) || SECRET.test(cleaned)) return undefined;
  return { ...rest, text: cleaned, time };
}

/** Turns JSON-lines history into entries, skipping commands, secrets and lines it can't read. */
export function parseHistory(content, read) {
  const entries = [];
  for (const line of content.split('\n')) {
    if (!line.trim()) continue;
    let entry;
    try {
      entry = read(JSON.parse(line));
    } catch {
      continue;
    }
    const kept = keep(entry);
    if (kept) entries.push(kept);
  }
  return entries;
}

/** Reads Gemini CLI's `logs.json`: a JSON array of messages, of which only the person's are kept. */
export function parseGeminiHistory(content) {
  let logs;
  try {
    logs = JSON.parse(content);
  } catch {
    return [];
  }
  if (!Array.isArray(logs)) return [];
  const entries = [];
  for (const log of logs) {
    if (!log || log.type !== 'user') continue;
    const kept = keep({ text: log.message, time: Date.parse(log.timestamp), session: log.sessionId });
    if (kept) entries.push(kept);
  }
  return entries;
}

/** Reads Aider's plain-text `.aider.input.history`: `# timestamp` before each prompt, one `+` per line. */
export function parseAiderHistory(content, project) {
  const entries = [];
  let time = NaN;
  let lines = [];
  const add = () => {
    if (lines.length) {
      const kept = keep({ text: lines.join('\n'), time, project });
      if (kept) entries.push(kept);
    }
    lines = [];
  };
  for (const line of content.split('\n')) {
    if (line.startsWith('+')) {
      lines.push(line.slice(1));
      continue;
    }
    add();
    if (line.startsWith('# ')) time = Date.parse(line.slice(2).trim().replace(' ', 'T'));
  }
  add();
  return entries;
}

// Aider writes its history at the root of the Git project the tool runs in.
function findGitRoot(start) {
  let directory = start;
  while (directory) {
    if (existsSync(join(directory, '.git'))) return directory;
    const parent = dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  return undefined;
}

const SESSIONS = Symbol('codex sessions');
const SESSION_CHUNK = 64 * 1024;

// Codex writes a session's working folder at the start of its rollout file under sessions/.
async function sessionCwd(files, root, id) {
  const relative = files.find((name) => name.includes(id));
  if (!relative) return undefined;
  const handle = await open(join(root, relative), 'r');
  try {
    const buffer = Buffer.alloc(SESSION_CHUNK);
    const { bytesRead } = await handle.read(buffer, 0, SESSION_CHUNK, 0);
    for (const line of buffer.subarray(0, bytesRead).toString('utf8').split('\n')) {
      if (!line.trim()) continue;
      try {
        const event = JSON.parse(line);
        if (event?.type === 'session_meta' && typeof event.payload?.cwd === 'string') return event.payload.cwd;
      } catch {
        // The last line of the chunk can be cut in half; the session record comes first.
      }
    }
    return undefined;
  } finally {
    await handle.close();
  }
}

/** Working folder of each Codex session, looked up only for sessions in the history. */
async function codexProjects(directory, ids, cache) {
  let projects = cache?.get(SESSIONS);
  if (!projects) {
    projects = new Map();
    cache?.set(SESSIONS, projects);
  }
  const missing = [...new Set(ids)].filter((id) => typeof id === 'string' && !projects.has(id));
  if (!missing.length) return projects;
  const root = join(directory, 'sessions');
  let files;
  try {
    files = await readdir(root, { recursive: true });
  } catch {
    return projects; // no sessions folder: prompts keep no project
  }
  await Promise.all(missing.map(async (id) => {
    try {
      const cwd = await sessionCwd(files, root, id);
      if (cwd !== undefined) projects.set(id, cwd);
    } catch {
      // An unreadable session file only costs the project boost.
    }
  }));
  return projects;
}

// Include the file's identity and change time so a replacement with the same
// size and modification time isn't mistaken for the previous file.
const stamp = ({ dev, ino, size, mtimeMs, ctimeMs }) => [dev, ino, size, mtimeMs, ctimeMs].join(':');

async function readCached(file, parse, cache) {
  // Open even on a cache hit: a file that is no longer readable must be skipped.
  const handle = await open(file, 'r');
  try {
    const before = stamp(await handle.stat());
    const previous = cache.get(file);
    if (previous?.stamp === before) return previous.entries;
    cache.delete(file);
    const entries = parse(await handle.readFile('utf8'));
    // Don't cache a read from a history being written at the same time.
    if (stamp(await handle.stat()) === before) cache.set(file, { stamp: before, entries });
    return entries;
  } finally {
    await handle.close();
  }
}

const SOURCES = [
  {
    env: 'CLAUDE_CONFIG_DIR',
    directory: '.claude',
    files: (directory) => [{
      file: join(directory, 'history.jsonl'),
      parse: (content) => parseHistory(content, (line) => ({
        text: line.display, time: line.timestamp, project: line.project, session: line.sessionId,
      })),
    }],
  },
  {
    env: 'CODEX_HOME',
    directory: '.codex',
    files: (directory) => [{
      file: join(directory, 'history.jsonl'),
      parse: (content) => parseHistory(content, (line) => ({
        text: line.text, time: line.ts * 1000, session: line.session_id,
      })),
      complete: async (entries, cache) => {
        if (!entries.some((entry) => entry.session)) return entries;
        const projects = await codexProjects(directory, entries.map((entry) => entry.session).filter(Boolean), cache);
        return entries.map((entry) => (projects.has(entry.session) ? { ...entry, project: projects.get(entry.session) } : entry));
      },
    }],
  },
  {
    // GEMINI_CLI_HOME replaces the home directory, not the .gemini folder.
    env: 'GEMINI_CLI_HOME',
    directory: '.',
    files: async (home) => {
      const tmp = join(home, '.gemini', 'tmp');
      let names;
      try {
        names = await readdir(tmp);
      } catch {
        return [];
      }
      return names.map((name) => ({ file: join(tmp, name, 'logs.json'), parse: parseGeminiHistory }));
    },
  },
  {
    // Aider keeps one plain-text file at the root of the project.
    files: (directory, project) => {
      const root = project && findGitRoot(project);
      if (!root) return [];
      return [{
        file: join(root, '.aider.input.history'),
        parse: (content) => parseAiderHistory(content, root),
      }];
    },
  },
];

/** One cache per running server, containing only parsed and filtered entries. */
export function createHistoryLoader(options) {
  const cache = new Map();
  return () => readHistories(options, cache);
}

/** Reads every history file that exists on this computer. One that can't be read is skipped with a warning. */
export function loadHistory(options) {
  return readHistories(options);
}

async function readHistories({ home, project } = {}, cache) {
  // An explicit home keeps callers isolated from the machine's configured directories.
  const base = home ?? homedir();
  // Aider's history belongs to the project the tool runs in, not to the home directory.
  const current = project ?? (home === undefined ? process.cwd() : undefined);
  const lists = await Promise.all(
    SOURCES.map(async (source) => {
      const configured = source.env && home === undefined ? process.env[source.env] : undefined;
      const directory = configured || (source.directory ? join(base, source.directory) : undefined);
      let targets;
      try {
        targets = await source.files(directory, current);
      } catch {
        targets = [];
      }
      return Promise.all(targets.map(async ({ file, parse, complete }) => {
        try {
          const entries = cache ? await readCached(file, parse, cache) : parse(await readFile(file, 'utf8'));
          return complete ? await complete(entries, cache) : entries;
        } catch (error) {
          cache?.delete(file);
          // On stderr, because stdout carries the MCP messages.
          if (error.code !== 'ENOENT') console.error(`prompt-habits: skipped ${file} (${error.message})`);
          return [];
        }
      }));
    }),
  );
  return lists.flat(2);
}
