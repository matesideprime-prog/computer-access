# computer-access

[![build](https://github.com/matesideprime-prog/computer-access/actions/workflows/build.yml/badge.svg)](https://github.com/matesideprime-prog/computer-access/actions/workflows/build.yml)
[![Glama score](https://glama.ai/mcp/servers/matesideprime-prog/computer-access/badges/score.svg)](https://glama.ai/mcp/servers/matesideprime-prog/computer-access)

An MCP server for **Claude Desktop** that lets Claude control a Windows PC:
launch apps, press keys, type Unicode text, move/click/drag the mouse, take
screenshots and switch windows.

No native npm modules, no clipboard tricks: input is injected through Win32
`SendInput`, and screenshots come from .NET `System.Drawing`. Everything runs
as your own user behind a **policy sandbox** (dangerous commands, protected
paths, terminal input and private networks are blocked), plus an optional
**Windows Sandbox VM** for untrusted code. See [Security](#security).

Inspect the tool list and quality score on
[Glama](https://glama.ai/mcp/servers/matesideprime-prog/computer-access).

**Why this one:** 42 tools instead of a screenshot loop — real Win32 input, UI
Automation by element name, Core Audio, files and archives, network and power,
with an audit log and a sandbox you cannot disable from a tool call.

![Demo: Claude opened Calculator, pressed 2 + 2 = and got 4](docs/demo.gif)

*Recorded by `npm run demo`: the server launched Calculator, sent the keys and
captured the window — no manual steps. Static frame: [docs/demo.png](docs/demo.png).*

- Docs and pricing: https://matesideprime-prog.github.io/computer-access/
- 42 tools · Windows 10/11 · MIT core · Node.js 20+ · no native modules

> Русская версия — [ниже](#computer-access-ru).

## Tools

`computer-access` exposes 42 tools, grouped by area.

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
| `file_write` | Creates/overwrites/appends UTF-8 files, creating parent folders |
| `file_list` | Lists directories with glob, recursion and hidden files |
| `file_search` | Regex search inside files (ripgrep-style) |
| `file_move` | Moves or renames a file/folder between any two allowed locations |
| `file_copy` | Copies a file/folder (also between disks) |
| `file_mkdir` | Creates a folder and missing parents |
| `file_info` | Size, type and timestamps of a file/folder |
| `file_hash` | SHA-256/512, SHA-1 or MD5 checksum |
| `file_zip` / `file_unzip` | Compress a file/folder to .zip or extract an archive |
| `file_delete` | Deletes files/folders (requires `confirm=true`) |
| `download_file` | Downloads a URL to a file or folder (creates parent dirs) |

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

**Security**

| Tool | What it does |
|---|---|
| `security_status` | Shows the active sandbox policy, protected paths, rate limit and recent audit entries |
| `sandbox_run` | Runs PowerShell inside a disposable Windows Sandbox VM (needs the optional Windows feature) |

## Requirements

- Windows 10 or 11
- Node.js 20+
- Claude Desktop

## Install

From source:

```powershell
git clone https://github.com/matesideprime-prog/computer-access.git
cd computer-access
npm install
npm run build
```

No npm account? Install the prebuilt release tarball (Node.js 20+):

```powershell
Invoke-WebRequest https://github.com/matesideprime-prog/computer-access/releases/download/v0.5.0/computer-access-0.5.0.tgz -OutFile computer-access.tgz
npm install -g .\computer-access.tgz
```

The npm package is `computer-access`, so after publishing the one-liner will be
`npx computer-access`. For the global tarball install, use
`"command": "computer-access"` in the Claude config below.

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

With the global tarball install, use `"command": "computer-access"` and no
`args`. Then continue with the register script or restart Claude.

Or let the script do it (it finds both config locations, updates the entry and
keeps a `.bak`):

```powershell
node scripts/register.mjs
```

3. Fully quit Claude Desktop (tray → Quit) and start it again.
4. The tools icon with `computer-access` (42 tools) appears in the chat.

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
- "Move every .mp4 from Downloads to D:\Movies and rename them by date"
- "Zip the project folder and put the archive on the Desktop"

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

The server runs as your user. Two layers reduce the blast radius:

**1. Policy sandbox (always on).** `src/security.ts` enforces:

- PowerShell runs in `ConstrainedLanguage` mode, and destructive patterns
  (disk formatting, service/user creation, registry edits, `Add-Type`,
  download-and-execute, scheduled tasks, firewall changes, …) are rejected.
- Paths like `.ssh`, `.aws`, `.gnupg`, browser profiles, Windows Credential
  Manager, Claude configs and the repository `.git` are read-protected; writes
  are limited to your home, `%TEMP%` and `C:\Projects` by default.
- Keyboard/mouse/UI input is blocked while a terminal, UAC prompt or admin tool
  is focused, so Claude cannot type into an elevated shell.
- `http_request`/`download_file` block private, loopback, link-local and cloud
  metadata addresses (SSRF protection).
- Every tool call is rate-limited (240/min by default) and written to
  `%LOCALAPPDATA%\computer-access\audit.log`.

The policy lives in `%APPDATA%\computer-access\security.json` (a full example is
in [`security.example.json`](security.example.json)). It is created on first run
and **can only be changed on disk by you** — no tool can edit or disable it, so a
prompt injection cannot turn the sandbox off. Call `security_status` to inspect
the active policy and the audit tail.

To let Claude write to every disk and user folder (moving/copying files between
folders, saving generated apps and videos where you ask), set
`sandbox.allow_writes_outside_roots` to `true` in that file. System directories,
Startup, scheduled tasks, credential stores and the repo `.git` stay write-protected
unless you remove them from `write_deny` yourself. Destructive tools still require
`confirm=true`.

Claude Desktop asks for tool approval itself — that prompt is client-side and no
server can switch it off. Choose **Always allow** once for this server (or for the
safe tools) and the confirmations stop; read-only tools are marked with
`readOnlyHint`, and only `file_delete`, `process_kill` and `power_action` ask for an
explicit `confirm=true`.

**2. Windows Sandbox (optional, for untrusted code).** `sandbox_run` executes a
command inside a disposable Windows VM with networking, clipboard and devices off
by default. Enable the Windows feature once (elevated PowerShell), then reboot:

```powershell
dism.exe /online /enable-feature /featurename:Containers-DisposableClientVM /all /norestart
```

Until the reboot the tool reports that the sandbox executable is missing.

Destructive tools (`file_delete`, `process_kill`, `power_action`) still require
`confirm=true`. Claude Desktop shows every tool call — check what it is about to
do. Don't run the server elevated unless a task really needs it. See
[SECURITY.md](SECURITY.md) for the threat model, repository hardening and known
limitations.

## Development

```powershell
npm run build          # compile to dist/
npm start              # run the server (stdio)
npm run smoke          # tools list, a command, windows, screenshot
npm run test:tools     # exercises the functional tools (files, audio, net, UIA…)
npm run test:files     # move/copy/mkdir/hash/zip/unzip/download regression
npm run test:security  # sandbox regression suite
npm run check:secrets  # scan tracked files for leaked credentials
node tests/input-test.mjs   # input test in an isolated window (Unicode)
```

After changing the C# helper in `src/native.ts`, bump `NATIVE_VERSION`,
otherwise the cached DLL is reused.

```powershell
npm run demo            # opens Calculator, does 2+2=, writes docs/demo.gif + .png
```

## Commercial support and Pro

The core is MIT and stays free. Paid work happens around it:

- **Setup** — install, connect to Claude Desktop, review the security policy.
- **Automation** — custom scenarios for files, Excel, the browser, 1C, CRM.
- **Pro** — multi-PC dashboard, scheduler and triggers, RPA recorder, OCR,
  audit export. Offline signed licenses, no phone-home. Skeleton and license
  tooling: [`pro/`](pro/README.md).
- **Support** — response SLA, updates, new scenarios.

The pricing page lives in [`docs/`](docs/) and is published at
https://matesideprime-prog.github.io/computer-access/. Start a
[discussion](https://github.com/matesideprime-prog/computer-access/discussions)
to discuss a task. Pro code stays outside this MIT repository and is licensed
separately.

---

## computer-access (RU)

MCP-сервер для Claude Desktop, который даёт Claude управление
Windows-компьютером: программы и процессы, файлы, клавиатура и мышь, буфер
обмена, звук, уведомления, сеть, UI Automation, скриншоты, переключение окон,
блокировка и питание, плюс инструменты песочницы. Всего **42 инструмента** —
полный список в таблицах выше.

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

Работают два уровня защиты.

**Песочница политик (всегда включена).** PowerShell выполняется в режиме
`ConstrainedLanguage`, опасные команды (форматирование дисков, создание
пользователей и служб, правка реестра, `Add-Type`, скачивание-и-запуск,
планировщик, брандмауэр и т. п.) блокируются. Защищены `.ssh`, `.aws`,
`.gnupg`, профили браузеров, хранилище учётных данных Windows, конфиги Claude
и `.git` репозитория. Запись по умолчанию разрешена только в домашнюю папку,
`%TEMP%` и `C:\Projects`. Ввод с клавиатуры/мыши блокируется, когда в фокусе
терминал, UAC или админ-утилита. Запросы к локальным и метаданным адресам
блокируются (SSRF). Все вызовы пишутся в
`%LOCALAPPDATA%\computer-access\audit.log` и ограничены по частоте.

Политика лежит в `%APPDATA%\computer-access\security.json` (пример —
[`security.example.json`](security.example.json)). Её можно менять только
вручную на диске: ни один инструмент не может отключить песочницу, поэтому
prompt injection этого не сделает. Инструмент `security_status` показывает
активную политику и хвост аудита.

Чтобы Claude мог писать на любой диск и в любую пользовательскую папку
(переносить и копировать файлы между папками, сохранять созданные приложения и
видео туда, куда вы скажете), поставьте `sandbox.allow_writes_outside_roots` в
`true` в этом файле. Системные папки, автозагрузка, планировщик, хранилища
паролей и `.git` репозитория остаются защищёнными от записи, пока вы сами не
уберёте их из `write_deny`. Опасные действия по-прежнему требуют
`confirm=true`.

Claude Desktop сам спрашивает разрешение на инструменты — это настройка
клиента, сервер не может её отключить. Выберите **Always allow** один раз для
этого сервера (или для безопасных инструментов), и подтверждения прекратятся;
инструменты только для чтения помечены `readOnlyHint`, а явный `confirm=true`
спрашивают только `file_delete`, `process_kill` и `power_action`.

**Windows Sandbox (опционально, для недоверенного кода).** `sandbox_run`
выполняет команду в одноразовой виртуальной машине Windows без сети, буфера
обмена и устройств (по умолчанию). Включи компонент Windows один раз в
PowerShell от администратора и перезагрузись:

```powershell
dism.exe /online /enable-feature /featurename:Containers-DisposableClientVM /all /norestart
```

До перезагрузки инструмент будет сообщать, что исполняемый файл песочницы
отсутствует.

Опасные действия (`file_delete`, `process_kill`, `power_action`) по-прежнему
требуют `confirm=true`. Следи за тем, что Claude собирается сделать. Не
запускай сервер с правами администратора без необходимости. Подробности —
в [SECURITY.md](SECURITY.md).

### Разработка

```powershell
npm run build
npm start
npm run smoke
npm run test:tools
npm run test:files
npm run test:security
npm run check:secrets
node tests/input-test.mjs
```

### Поддержка и Pro

Ядро под MIT остаётся бесплатным. Платная работа — вокруг него:

- **Установка под ключ** — настройка, подключение к Claude Desktop, аудит безопасности.
- **Автоматизация** — сценарии для файлов, Excel, браузера, 1С и CRM.
- **Pro** — панель нескольких ПК, планировщик и триггеры, RPA-рекордер, OCR,
  экспорт аудита. Офлайн-лицензии с подписью, без обращений домой. Скелет и
  инструменты лицензий: [`pro/`](pro/README.md).
- **Поддержка** — SLA, обновления, новые сценарии.

Страница с ценами: https://matesideprime-prog.github.io/computer-access/.
Задачу можно обсудить в
[Discussions](https://github.com/matesideprime-prog/computer-access/discussions).
Код Pro живёт отдельно от MIT-репозитория и лицензируется отдельно.

## License

MIT
