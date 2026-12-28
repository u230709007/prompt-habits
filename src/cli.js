#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { findHabits, suggest } from './habits.js';
import { loadHistory } from './history.js';
import { createServer } from './server.js';
import { openStore } from './store.js';

const HELP = `Suggests the prompts you use most, from your own history.

Usage:
  prompt-habits [draft]    List your most used prompts, or complete a draft
  prompt-habits mcp        Run the MCP server over stdio

Options:
  --after <prompt>   Suggest what you usually ask after this prompt
  --limit <number>   How many to show (default 10)
  --json             Print JSON
  --help             Show this help
  --version          Show the version`;

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      after: { type: 'string' },
      limit: { type: 'string', default: '10' },
      json: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
  });
  if (values.help) return console.log(HELP);
  const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  if (values.version) return console.log(version);

  if (positionals.length === 1 && positionals[0] === 'mcp') {
    // stdout belongs to the protocol from here on.
    serveStdio(() => createServer({ version }), { onerror: (error) => console.error(error.message) });
    return undefined;
  }

  const limit = Number(values.limit);
  if (!Number.isInteger(limit) || limit < 1) throw new Error('--limit must be a whole number above 0');
  const store = await openStore();
  const habits = findHabits(await loadHistory()).filter((habit) => !store.isHidden(habit.text));
  const found = suggest(habits, { draft: positionals.join(' '), after: values.after, project: process.cwd(), limit });

  if (values.json) return console.log(JSON.stringify(found, null, 2));
  if (!found.length) return console.log('No repeated prompts found. A prompt counts once it has been used 3 times.');
  for (const { text, reason } of found) console.log(`${text.replace(/\s+/g, ' ')}\n    ${reason}`);
  return undefined;
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
