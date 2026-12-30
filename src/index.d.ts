import type { McpServer } from '@modelcontextprotocol/server';

export interface Entry {
  text: string;
  /** Milliseconds since the epoch. */
  time: number;
  project?: string;
  session?: string;
}

export interface Habit {
  id: string;
  /** The most used wording. */
  text: string;
  /** Every wording, most used first. */
  wordings: string[];
  uses: number;
  lastUsed: number;
  strength: number;
  projects: Map<string, number>;
  /** Latest distinct values seen for each placeholder, newest first. */
  values: Record<string, string[]>;
  after: Map<string, number>;
}

export interface Suggestion {
  text: string;
  uses: number;
  score: number;
  reason: string;
}

export interface SuggestContext {
  draft?: string;
  after?: string;
  project?: string;
  limit?: number;
  /** Explicitly saved prompts to suggest regardless of history use count. */
  saved?: readonly string[];
}

export function toTemplate(text: string): string;
export function variablesOf(template: string): string[];
export function fillTemplate(
  template: string,
  values?: Record<string, string | number | boolean | null | undefined>,
): string;
export function keyOf(text: string): string;
export function findHabits(entries: readonly Entry[], options?: { minUses?: number; now?: number }): Habit[];
export function suggest(habits: readonly Habit[], context?: SuggestContext): Suggestion[];

/** Reads JSON lines using a caller-provided history-entry converter. */
export function parseHistory<T = unknown>(content: string, read: (line: T) => Entry): Entry[];
export function loadHistory(options?: {
  home?: string;
  /** Project directory searched for Aider's history. Defaults to the working directory unless `home` is set. */
  project?: string;
}): Promise<Entry[]>;
export function createServer(options?: {
  home?: string;
  storePath?: string;
  project?: string;
  version?: string;
  /** Minimum uses before a repeated prompt counts as a habit. Defaults to 3. */
  minUses?: number;
}): Promise<McpServer>;
