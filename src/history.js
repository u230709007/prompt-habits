import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

/**
 * @typedef {object} Entry
 * @property {string} text
 * @property {number} time Milliseconds since the epoch
 * @property {string} [project]
 * @property {string} [session]
 */

const SOURCES = [
  {
    env: 'CLAUDE_CONFIG_DIR',
    directory: '.claude',
    read: (line) => ({ text: line.display, time: line.timestamp, project: line.project, session: line.sessionId }),
  },
  {
    env: 'CODEX_HOME',
    directory: '.codex',
    read: (line) => ({ text: line.text, time: line.ts * 1000, session: line.session_id }),
  },
];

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
    /\b(?:password|passwd|secret|token|api[_ -]?key|şifre|parola)\s*[:=]\s*\S+/,
  ]
    .map((pattern) => pattern.source)
    .join('|'),
  'i',
);

// What Claude Code leaves in place of pasted content: [Pasted text #1 +20 lines], [Image #2]
const ATTACHMENT = /\[(?:Pasted text|Image|\.\.\.Truncated text) #\d+[^\]]*\]/g;

/** Turns history lines into entries, skipping commands, secrets and lines it can't read. */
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
    if (typeof entry.text !== 'string' || !Number.isFinite(entry.time)) continue;
    const text = entry.text.replace(ATTACHMENT, ' ').trim();
    // Slash commands and ! shell commands are already one keystroke away.
    if (!text || /^[/!]/.test(text) || SECRET.test(text)) continue;
    entries.push({ ...entry, text });
  }
  return entries;
}

/** Reads every history file that exists on this computer. One that can't be read is skipped with a warning. */
export async function loadHistory({ home } = {}) {
  // An explicit home keeps callers isolated from the machine's configured directories.
  const base = home ?? homedir();
  const lists = await Promise.all(
    SOURCES.map(async ({ env, directory, read }) => {
      const configured = home === undefined ? process.env[env] : undefined;
      const file = join(configured || join(base, directory), 'history.jsonl');
      try {
        return parseHistory(await readFile(file, 'utf8'), read);
      } catch (error) {
        // On stderr, because stdout carries the MCP messages.
        if (error.code !== 'ENOENT') console.error(`prompt-habits: skipped ${file} (${error.message})`);
        return [];
      }
    }),
  );
  return lists.flat();
}
