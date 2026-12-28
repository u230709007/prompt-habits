import { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { fillTemplate, findHabits, keyOf, suggest, variablesOf } from './habits.js';
import { loadHistory } from './history.js';
import { toName } from './names.js';
import { openStore } from './store.js';

const MAX_COMMANDS = 20;

const reply = (text) => ({ content: [{ type: 'text', text }] });

/** Builds the MCP server. Reads history again on every suggestion, so new prompts count right away. */
export async function createServer({ home, storePath, project = process.cwd(), version = '0.0.0' } = {}) {
  const store = await openStore(storePath);
  const habits = async () => findHabits(await loadHistory({ home })).filter((habit) => !store.isHidden(habit.text));

  const server = new McpServer(
    { name: 'prompt-habits', version },
    {
      instructions:
        'Knows which prompts this person repeats. Call suggest_prompts when they ask what to ask or do next, ' +
        'want their usual prompt, or want prompt ideas. Show the suggestions and let them choose; never run one unasked.',
    },
  );

  const commands = new Map();
  const commandText = new Map();
  const taken = new Set();
  const addCommand = (name, text, description) => {
    commands.get(name)?.remove();
    commandText.set(name, text);
    const variables = variablesOf(text);
    const message = (values) => ({
      messages: [{ role: 'user', content: { type: 'text', text: fillTemplate(text, values) } }],
    });
    const config = { title: text.slice(0, 60), description };
    commands.set(
      name,
      variables.length
        ? server.registerPrompt(
            name,
            { ...config, argsSchema: z.object(Object.fromEntries(variables.map((v) => [v, z.string()]))) },
            (values) => message(values),
          )
        : server.registerPrompt(name, config, () => message()),
    );
  };

  for (const { name, text } of store.saved) {
    taken.add(name);
    addCommand(name, text, `Saved: ${text}`);
  }
  const initial = await habits();
  for (const { text, uses } of initial.slice(0, MAX_COMMANDS)) {
    addCommand(toName(text, taken), text, `Used ${uses} times: ${text}`);
  }

  server.registerTool(
    'suggest_prompts',
    {
      title: 'Suggest prompts',
      description:
        "Suggests prompts this person uses often, best first. Based on their own prompt history on this computer.",
      inputSchema: z.object({
        draft: z.string().optional().describe('What they have typed so far, to complete it'),
        after: z.string().optional().describe('Their previous prompt, to find what they usually ask next'),
        limit: z.number().int().min(1).max(20).default(5),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ draft, after, limit }) => {
      const found = suggest(await habits(), { draft, after, project, limit });
      if (!found.length) return reply('No repeated prompts found yet. A prompt counts once it has been used 3 times.');
      return reply(found.map(({ text, reason }, index) => `${index + 1}. ${text} (${reason})`).join('\n'));
    },
  );

  server.registerTool(
    'save_prompt',
    {
      title: 'Save prompt',
      description: 'Saves a prompt as a command. Only when the person asks. {placeholders} become arguments.',
      inputSchema: z.object({
        text: z.string().trim().min(1),
        name: z.string().optional().describe('Short command name. Made from the text by default'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ text, name }) => {
      const command = toName(name ?? text);
      await store.save(command, text);
      taken.add(command);
      addCommand(command, text, `Saved: ${text}`);
      return reply(`Saved as "${command}".`);
    },
  );

  server.registerTool(
    'hide_prompt',
    {
      title: 'Hide prompt',
      description: 'Stops suggesting a prompt, and forgets it if it was saved. Only when the person asks.',
      inputSchema: z.object({ text: z.string().min(1).describe('The prompt as suggested, or a saved command name') }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ text }) => {
      const visible = await habits();
      const id = keyOf(text);
      const saved = store.saved.some((prompt) => prompt.name === text || prompt.text === text);
      if (!saved && !visible.some((habit) => habit.id === id)) return reply('No matching prompt found.');

      await store.hide(text);
      const remaining = new Set(store.saved.map((prompt) => prompt.text));
      for (const habit of visible) {
        if (!store.isHidden(habit.text)) remaining.add(habit.text);
      }
      for (const [name, command] of commands) {
        if (name === text || !remaining.has(commandText.get(name))) {
          command.remove();
          commands.delete(name);
        }
      }
      return reply('Hidden.');
    },
  );

  return server;
}
