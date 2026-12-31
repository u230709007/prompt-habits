# prompt-habits

Finds the prompts you keep repeating and suggests them inside your LLM app. It works with any [MCP](https://modelcontextprotocol.io) client, on the command line, and as a JavaScript library.

[Türkçe](#türkçe)

- **Your repeated prompts become commands.** Ask for "review PR 12", "review PR 15" and "review PR 31", and you get a `review-pr-number` command that asks for the number.
- **It knows what you usually ask next.** If you tend to say "commit and push" after "run the tests", it suggests that.
- **It works across English and Turkish.** "run the tests" one day and "testleri çalıştır" the next count as one habit.
- **There is nothing to set up.** It reads the history that Claude Code, Codex, Gemini CLI and Aider already keep on your computer.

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
| `save_prompt` | Saves a prompt as a command. `{placeholders}` become arguments; double braces preserve literal braces. If the name was in use, the reply shows the prompt it replaced. |
| `hide_prompt` | Stops suggesting a prompt. |

New habits show up in `suggest_prompts` right away, and in the command menu when the server restarts. Saved prompts also appear in MCP and command-line suggestions, with the reason `saved`, even before they have been used repeatedly.

## Command line

```sh
npx -y github:u230709007/prompt-habits                         # your most used prompts
npx -y github:u230709007/prompt-habits rev                     # complete a draft
npx -y github:u230709007/prompt-habits --after "run the tests" # what you ask next
```

Manage saved prompts and suppressed history suggestions without an MCP client
(using the installed `prompt-habits` command, or the same `npx` prefix as above):

```sh
prompt-habits --save "translate {text} to Turkish" --name translation
prompt-habits --list-saved --json
prompt-habits --hide "review PR {number}"
prompt-habits --list-hidden
prompt-habits --unhide "<key from --list-hidden>"
```

`--save` automatically makes a command name when `--name` is omitted. Saving
under an existing name replaces its text. `--hide` accepts a history
prompt (even if it is below the usual minimum-use threshold) or a saved command name/text; hiding a saved command permanently forgets its saved entry.
`--unhide` restores history suggestions by an exact listed key (not deleted saved
commands). Management options cannot be combined with a draft or suggestion
options, so plain words such as `save` still complete a draft. Hidden keys are
normalized identifiers; use a key exactly as listed. Lists read the store without
reading prompt history or modifying the store.

Add `--json` to suggestions or either list for output that other tools can read.

Use `--min-uses 2` to include prompts you have used twice. For an MCP client, add
`--min-uses 2` after `mcp` in the server command and restart the server. This affects
suggestions and commands from history. Manually saved commands stay available.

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

- Prompts are the same habit if they match after ignoring case, punctuation, plural *s*, filler words such as *please*, and the parts that change (see the table below). Rewordings such as "run tests" and "check that the tests pass" are not joined.
The changing parts are replaced with these placeholders (a repeated kind gets a number, so the second number is `{number2}`):

| Placeholder | Example |
| --- | --- |
| `{url}` | `https://example.com/page` |
| `{text}` | `"quoted text"` |
| `{date}` | `2026-12-31`, `31.12.2026`, `12/31/2026` |
| `{email}` | `name@example.com` |
| `{path}` | `src/habits.js`, `~/notes.txt`, `Dockerfile` |
| `{ip}` | `192.168.0.1` |
| `{version}` | `1.2.3`, `v1.2.3-beta.1` |
| `{time}` | `14:30` |
| `{uuid}` | `123e4567-e89b-12d3-a456-426614174000` |
| `{commit}` | `a1b2c3d` |
| `{number}` | `12`, `1.5`, `10,000` |

- A prompt counts after three uses by default. `--min-uses` accepts a positive whole number. One-word replies are ignored.
- English and Turkish prompts are joined with a [small built-in word list](src/languages.js) of common coding requests, so nothing is sent anywhere. Listed synonyms, such as *bug* and *error*, are joined too. A prompt with more than one word that isn't on the list, apart from filler, is only matched within its own language.
- Recent uses count more: a use loses half its weight every 30 days. Prompts used in the current project, or after the prompt you just sent, move up. For Codex, the project is the working folder at the start of the session file under `~/.codex/sessions`; only that start is read, and only for sessions that appear in `history.jsonl`.

No model is involved, so the same history always gives the same suggestions.

## Privacy

- It makes no network requests. It reads `history.jsonl` from `~/.claude` and `~/.codex`, `logs.json` from `~/.gemini/tmp` for Gemini CLI, and `.aider.input.history` from the current project for Aider, by default. Set `CLAUDE_CONFIG_DIR` or `CODEX_HOME` to use a different folder for that app. If you set `GEMINI_CLI_HOME`, Gemini CLI history is read from `$GEMINI_CLI_HOME/.gemini/tmp`.
- History is never copied. Only prompts you save or hide are written to `~/.prompt-habits/store.json`.
- The MCP client sees the suggestions, and may send them to its model like any other tool result.
- Prompts that contain something shaped like an API key, token or password are skipped. This can't catch every secret.

## Similar tools

[reprompt](https://pypi.org/project/reprompt-cli/) (Python) analyzes prompts from more apps, with scores, trends and digests. prompt-habits is narrower: it turns repeated prompts into commands and suggests the next one.

## Türkçe

Sürekli tekrar ettiğin promptları bulur ve kullandığın LLM uygulamasının içinde önerir. Claude Code ve Codex'in bilgisayarında zaten tuttuğu geçmişi okur, ağa istek göndermez.

- "review PR 12" ve "review PR 15" gibi istekleri tek bir komutta toplar, komut sana yalnızca numarayı sorar.
- Aynı isteği bir gün Türkçe, bir gün İngilizce yazarsan ("testleri çalıştır", "run the tests") tek alışkanlık sayar. Bunu içindeki kelime listesiyle yapar, listede olmayan kelimelerde eşleştiremeyebilir.
- Bir prompttan sonra genelde ne istediğini öğrenir ve onu önerir.

```sh
claude mcp add --scope user prompt-habits -- npx -y github:u230709007/prompt-habits mcp
```

Codex için:

```sh
codex mcp add prompt-habits -- npx -y github:u230709007/prompt-habits mcp
```

### Komut satırı

```sh
npx -y github:u230709007/prompt-habits                       # en çok kullandığın promptlar
npx -y github:u230709007/prompt-habits rev                   # bir taslağı tamamla
npx -y github:u230709007/prompt-habits --after "testleri çalıştır" # ondan sonra ne istediğini söyle
```

`--json` başka araçların okuyabileceği çıktı verir. `--min-uses 2` iki kez kullandığın promptları da listeler; MCP sunucusu için `mcp` komutundan sonra `--min-uses 2` ekle ve sunucuyu yeniden başlat.

### Gizlilik

- Ağa istek göndermez. `~/.claude` ve `~/.codex` klasörlerindeki `history.jsonl` dosyasını okur. Başka bir klasör için `CLAUDE_CONFIG_DIR` veya `CODEX_HOME` ayarla.
- Geçmişi kopyalamaz. Sadece kaydettiğin veya gizlediğin promptlar `~/.prompt-habits/store.json` dosyasına yazılır.
- API anahtarı, token veya şifre gibi görünen promptları atlar. Bu her gizli bilgiyi yakalayamaz.

Hata veya önerin varsa [issue aç](https://github.com/u230709007/prompt-habits/issues), Türkçe yazabilirsin.

## License

[MIT](LICENSE)
