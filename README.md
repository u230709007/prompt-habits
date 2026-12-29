# prompt-habits

Finds the prompts you keep repeating and suggests them inside your LLM app. It works with any [MCP](https://modelcontextprotocol.io) client, on the command line, and as a JavaScript library.

[Türkçe](#türkçe)

- **Your repeated prompts become commands.** Ask for "review PR 12", "review PR 15" and "review PR 31", and you get a `review-pr-number` command that asks for the number.
- **It knows what you usually ask next.** If you tend to say "commit and push" after "run the tests", it suggests that.
- **There is nothing to set up.** It reads the history that Claude Code and Codex already keep on your computer.

## Install

It isn't on npm yet, so these commands run it from GitHub. It needs Node.js 20 or later.

**Claude Code**

```sh
claude mcp add --scope user prompt-habits -- npx -y github:u230709007/prompt-habits mcp
```

**Codex**

```sh
codex mcp add prompt-habits -- npx -y github:u230709007/prompt-habits mcp
```

**Other MCP clients**

```json
{
  "mcpServers": {
    "prompt-habits": {
      "command": "npx",
      "args": ["-y", "github:u230709007/prompt-habits", "mcp"]
    }
  }
}
```

Then ask "what do I usually ask next?", or pick a command from your client's prompt menu.

## What the server offers

| | |
| --- | --- |
| Prompts | Your 20 strongest habits and everything you saved, as commands. Clients that support MCP prompts show them in a menu. |
| `suggest_prompts` | Suggests prompts, optionally to complete a `draft` or to follow the prompt in `after`. |
| `save_prompt` | Saves a prompt as a command. `{placeholders}` become arguments. |
| `hide_prompt` | Stops suggesting a prompt. |

New habits show up in `suggest_prompts` right away, and in the command menu when the server restarts.

## Command line

```sh
npx -y github:u230709007/prompt-habits                         # your most used prompts
npx -y github:u230709007/prompt-habits rev                     # complete a draft
npx -y github:u230709007/prompt-habits --after "run the tests" # what you ask next
```

Add `--json` for output that other tools can read.

## Library

To add suggestions to your own chat app, pass in the messages your users sent:

```js
import { findHabits, suggest } from 'prompt-habits';

const habits = findHabits([
  { text: 'run the tests', time: 1798455600000, session: 'a', project: 'web' },
  // ...
]);

suggest(habits, { draft: 'ru', after: 'fix the login bug', project: 'web', limit: 3 });
// [{ text: 'run the tests', uses: 12, score: 9.1, reason: 'used 12 times, 8 in this project' }, ...]
```

## How it decides

- Prompts are the same habit if they match after ignoring case, punctuation, plural *s*, filler words such as *please*, and the parts that change (numbers, paths, URLs, quoted text). Rewordings such as "run tests" and "check that the tests pass" are not joined.
- A prompt counts after three uses. One-word replies are ignored.
- Recent uses count more: a use loses half its weight every 30 days. Prompts used in the current project, or after the prompt you just sent, move up.

No model is involved, so the same history always gives the same suggestions.

## Privacy

- It makes no network requests. It reads `history.jsonl` from `~/.claude` and `~/.codex` by default. Set `CLAUDE_CONFIG_DIR` or `CODEX_HOME` to use a different folder for that app.
- History is never copied. Only prompts you save or hide are written to `~/.prompt-habits/store.json`.
- The MCP client sees the suggestions, and may send them to its model like any other tool result.
- Prompts that contain something shaped like an API key, token or password are skipped. This can't catch every secret.

## Similar tools

[reprompt](https://pypi.org/project/reprompt-cli/) (Python) analyzes prompts from more apps, with scores, trends and digests. prompt-habits is narrower: it turns repeated prompts into commands and suggests the next one.

## Türkçe

Sürekli tekrar ettiğin promptları bulur ve kullandığın LLM uygulamasının içinde önerir. Claude Code ve Codex'in bilgisayarında zaten tuttuğu geçmişi okur, ağa istek göndermez.

- "review PR 12" ve "review PR 15" gibi istekleri tek bir komutta toplar, komut sana yalnızca numarayı sorar.
- Bir prompttan sonra genelde ne istediğini öğrenir ve onu önerir.

```sh
claude mcp add --scope user prompt-habits -- npx -y github:u230709007/prompt-habits mcp
```

Hata veya önerin varsa [issue aç](https://github.com/u230709007/prompt-habits/issues), Türkçe yazabilirsin.

## License

[MIT](LICENSE)
