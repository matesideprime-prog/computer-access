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

`computer-access` exposes 33 tools, grouped by area.

**Screen and input**

| Tool | What it does |
|---|---|
| `screenshot` | Captures all monitors or a region; returns PNG + coordinate mapping |
| `screen_info` | Virtual screen bounds, every monitor, cursor position |
| `pixel_color` | Color at absolute screen coordinates |
| `list_windows` | Visible windows: hwnd, pid, process, title |
| `focus_window` | Brings a window to the foreground (hwnd, pid or title) |
| `window_action` | Minimize, maximize, restore, close, hide, show, move/resize, get position |
| `ui_tree` | Dumps UI Automation elements (buttons, edits, tabs) of a window |
| `ui_action` | Invokes/clicks/toggles/selects/expands a UI element by name, or sets its value |
| `press_keys` | Key combos: `ctrl+s`, `alt+tab`, `win+r`, `f5`, `enter`… |
| `type_text` | Unicode text into the focused window (`\n` = Enter, `\t` = Tab) |
| `mouse_move` | Moves the cursor |
| `mouse_click` | Click / double-click / right-click |
| `mouse_drag` | Drags (moves windows, selects text) |
| `scroll` | Mouse wheel |

**Programs and files**

| Tool | What it does |
|---|---|
| `run_command` | Runs PowerShell, returns stdout/stderr/exit code |
| `launch_app` | Starts an exe, document, folder or protocol (`steam://…`, `ms-settings:`) |
| `process_list` | Processes by memory: pid, name, RAM, start time, window |
| `process_kill` | Terminates a process (requires `confirm=true`) |
| `file_read` | Reads text files with offset/limit and line numbers |
| `file_write` | Creates/overwrites/appends UTF-8 files |
| `file_list` | Lists directories with glob, recursion and hidden files |
| `file_search` | Regex search inside files (ripgrep-style) |
| `file_delete` | Deletes files/folders (requires `confirm=true`) |
| `download_file` | Downloads a URL to disk |

**System and network**

| Tool | What it does |
|---|---|
| `system_info` | OS, host, uptime, CPU, RAM, disks, battery, time zone |
| `clipboard_read` / `clipboard_write` | Read or set clipboard text |
| `volume` | Get/set master volume, mute/unmute |
| `notify` | Windows toast notification |
| `http_request` | HTTP request from the machine (status, headers, body) |
| `lock_screen` | Locks the session (Win+L) |
| `power_action` | Shutdown, restart, sleep, hibernate, log off (requires `confirm=true`) |
| `wait` | Pause between UI actions |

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
4. The tools icon with `computer-access` (33 tools) appears in the chat.

Verify it started in `%LOCALAPPDATA%\Claude\logs\mcp.log` — a line like
`[computer-access] Server started and connected successfully`.

## Examples

- "Open Steam and launch Dota 2"
- "Focus Chrome, press Ctrl+T and type youtube.com"
- "Take a screenshot and tell me what's on screen"
- "Open Notepad, type 'hello' and save it to C:\Projects\test.txt"
- "Press Win+R, type calc and hit Enter"
- "Look at the Explorer window UI tree and click the 'View' tab"
- "Find every TODO in this folder"
- "Mute the sound, set the volume to 30 and show a notification"
- "Download this URL to my Downloads folder"

## How it works

- Node.js server on the official `@modelcontextprotocol/sdk`, stdio transport.
- Input, window management and audio are a small C# helper (`SendInput`,
  `SetCursorPos`, `EnumWindows`, Core Audio API) compiled once and cached in
  `%TEMP%\computer-access\Comp-*.dll`.
- UI Automation comes from the .NET `UIAutomationClient` assemblies, so Claude
  can find buttons and fields by name instead of guessing coordinates.
- PowerShell scripts are written to a temporary `.ps1` with a UTF-8 BOM, so
  Cyrillic paths and text survive the console code page.
- `type_text` uses `KEYEVENTF_UNICODE` instead of the clipboard, so any Unicode
  works without side effects.

## Security

This server runs as your user and has **no sandbox**: `run_command` can run any
command, `file_*` can touch any file you can, `power_action` can shut the machine
down, and input tools control whatever window is focused. Destructive tools
(`file_delete`, `process_kill`, `power_action`) refuse to act unless
`confirm=true`. Claude Desktop shows every tool call — check what it is about to
do. Don't run it elevated unless you really need to. See [SECURITY.md](SECURITY.md).

## Development

```powershell
npm run build      # compile to dist/
npm start          # run the server (stdio)
npm run smoke      # tools list, a command, windows, screenshot
node tests/tools-test.mjs   # exercises the v0.2 tools (files, audio, net, UIA…)
node tests/input-test.mjs   # input test in an isolated window (Unicode)
```

After changing the C# helper in `src/native.ts`, bump `NATIVE_VERSION`,
otherwise the cached DLL is reused.

---

## computer-access (RU)

MCP-сервер для Claude Desktop, который даёт Claude управление
Windows-компьютером: программы и процессы, файлы, клавиатура и мышь, буфер
обмена, звук, уведомления, сеть, UI Automation, скриншоты, переключение окон,
блокировка и питание. Всего **33 инструмента** — полный список в таблицах выше.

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
выполняет любые команды, `file_*` работают с любыми доступными файлами,
`power_action` выключает компьютер, инструменты ввода управляют активным окном.
Опасные действия (`file_delete`, `process_kill`, `power_action`) выполняются
только с `confirm=true`. Следи за тем, что Claude собирается сделать.

### Разработка

```powershell
npm run build
npm start
npm run smoke
node tests/tools-test.mjs
node tests/input-test.mjs
```

## License

MIT
