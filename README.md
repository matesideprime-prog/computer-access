# computer-access

[![build](https://github.com/matesideprime-prog/computer-access/actions/workflows/build.yml/badge.svg)](https://github.com/matesideprime-prog/computer-access/actions/workflows/build.yml)

An MCP server for **Claude Desktop** that lets Claude control a Windows PC:
launch apps, press keys, type Unicode text, move/click/drag the mouse, take
screenshots and switch windows.

No native npm modules, no clipboard tricks: input is injected through Win32
`SendInput`, and screenshots come from .NET `System.Drawing`. Everything runs
as your own user — **there is no sandbox** (see [Security](#security)).

> Русская версия — [ниже](#computer-access-ru).

## Tools

| Tool | What it does |
|---|---|
| `run_command` | Runs a PowerShell command, returns stdout/stderr/exit code |
| `launch_app` | Starts an exe, document, folder or protocol (`steam://rungameid/730`, `ms-settings:`) |
| `list_windows` | Lists visible windows: hwnd, pid, process, title |
| `focus_window` | Brings a window to the foreground (by hwnd, pid or title substring) |
| `press_keys` | Presses keys and combos: `ctrl+s`, `alt+tab`, `win+r`, `f5`, `enter`… |
| `type_text` | Types text into the focused window (Unicode, `\n` = Enter, `\t` = Tab) |
| `mouse_move` | Moves the cursor to absolute screen coordinates |
| `mouse_click` | Click / double-click / right-click (optionally at coordinates) |
| `scroll` | Scrolls the wheel |
| `mouse_drag` | Drags (move windows, select text) |
| `screenshot` | Captures all monitors and returns the image plus coordinate mapping |

## Requirements

- Windows 10 or 11
- Node.js 20+
- Claude Desktop

## Install

```powershell
git clone https://github.com/matesideprime-prog/computer-access.git
cd computer-access
npm install
npm run build
```

## Connect to Claude Desktop

1. Find the config Claude Desktop actually reads:

   - **new MSIX builds**: `%LOCALAPPDATA%\Claude-Data\<package>\claude_desktop_config.json`;
   - **older builds**: `%APPDATA%\Claude\claude_desktop_config.json`
     (**Settings → Developer → Edit Config**).

2. Add the server:

```json
{
  "mcpServers": {
    "computer-access": {
      "command": "C:/Program Files/nodejs/node.exe",
      "args": ["C:/path/to/computer-access/dist/index.js"]
    }
  }
}
```

Or let the script do it (it finds both config locations, updates the entry and
keeps a `.bak`):

```powershell
node scripts/register.mjs
```

3. Fully quit Claude Desktop (tray → Quit) and start it again.
4. The tools icon with `computer-access` (11 tools) appears in the chat.

Verify it started in `%LOCALAPPDATA%\Claude\logs\mcp.log` — a line like
`[computer-access] Server started and connected successfully`.

## Examples

- "Open Steam and launch Dota 2"
- "Focus Chrome, press Ctrl+T and type youtube.com"
- "Take a screenshot and tell me what's on screen"
- "Open Notepad, type 'hello' and save it to C:\Projects\test.txt"
- "Press Win+R, type calc and hit Enter"

## How it works

- Node.js server on the official `@modelcontextprotocol/sdk`, stdio transport.
- Input and window management are a small C# helper (`SendInput`,
  `SetCursorPos`, `EnumWindows`) compiled once and cached in
  `%TEMP%\computer-access\Comp-*.dll`.
- PowerShell scripts are written to a temporary `.ps1` with a UTF-8 BOM, so
  Cyrillic paths and text survive the console code page.
- `type_text` uses `KEYEVENTF_UNICODE` instead of the clipboard, so any Unicode
  works without side effects.

## Security

This server runs as your user and has **no sandbox**: `run_command` can run any
command, and input tools control whatever window is focused. Claude Desktop
shows every tool call — check what it is about to do. Don't run it elevated
unless you really need to. See [SECURITY.md](SECURITY.md).

## Development

```powershell
npm run build      # compile to dist/
npm start          # run the server (stdio)
npm run smoke      # tools list, a command, windows, screenshot
node tests/input-test.mjs   # input test in an isolated window (Unicode)
```

After changing the C# helper in `src/native.ts`, bump `NATIVE_VERSION`,
otherwise the cached DLL is reused.

---

## computer-access (RU)

MCP-сервер для Claude Desktop, который даёт Claude управление
Windows-компьютером: запуск программ, нажатия клавиш, ввод текста (включая
кириллицу и эмодзи), мышь, скриншоты и переключение окон.

### Установка

Нужен Windows 10/11 и Node.js 20+.

```powershell
git clone https://github.com/matesideprime-prog/computer-access.git
cd computer-access
npm install
npm run build
```

### Подключение

Добавь сервер в конфиг Claude Desktop:

- новые MSIX-сборки: `%LOCALAPPDATA%\Claude-Data\<пакет>\claude_desktop_config.json`;
- старые сборки: `%APPDATA%\Claude\claude_desktop_config.json`.

```json
{
  "mcpServers": {
    "computer-access": {
      "command": "C:/Program Files/nodejs/node.exe",
      "args": ["C:/path/to/computer-access/dist/index.js"]
    }
  }
}
```

Или просто:

```powershell
node scripts/register.mjs
```

Затем полностью перезапусти Claude Desktop и проверь лог
`%LOCALAPPDATA%\Claude\logs\mcp.log` (строка
`[computer-access] Server started and connected successfully`).

### Безопасность

Сервер работает от твоего пользователя и **не имеет песочницы**. `run_command`
выполняет любые команды, инструменты ввода управляют активным окном. Следи за
тем, что Claude собирается сделать.

### Разработка

```powershell
npm run build
npm start
npm run smoke
node tests/input-test.mjs
```

## License

MIT
