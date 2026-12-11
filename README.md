# computer-access

MCP-сервер для Claude Desktop, который даёт Claude управление Windows-компьютером:
запуск программ, нажатия клавиш, ввод текста (включая кириллицу и эмодзи),
мышь, скриншоты и переключение окон.

> **English:** an MCP server for Claude Desktop that lets Claude control a Windows PC:
> launch apps, press keys, type Unicode text, move/click/drag the mouse, take screenshots
> and switch windows. No native modules, no clipboard tricks — input is injected via
> Win32 `SendInput`. ⚠️ No sandbox: it runs commands as your user.

## Инструменты

| Инструмент | Что делает |
|---|---|
| `run_command` | Выполняет PowerShell-команду и возвращает stdout/stderr/код выхода |
| `launch_app` | Запускает exe, документ, папку или протокол (`steam://rungameid/730`, `ms-settings:`) |
| `list_windows` | Список видимых окон: hwnd, pid, процесс, заголовок |
| `focus_window` | Выводит окно на передний план (по hwnd, pid или части заголовка) |
| `press_keys` | Нажатие клавиш и комбинаций: `ctrl+s`, `alt+tab`, `win+r`, `f5`, `enter`… |
| `type_text` | Ввод текста в активное окно (Unicode, `\n` = Enter, `\t` = Tab) |
| `mouse_move` | Перемещение курсора в абсолютные координаты экрана |
| `mouse_click` | Клик/двойной клик/правый клик (можно сразу с координатами) |
| `scroll` | Прокрутка колесом |
| `mouse_drag` | Перетаскивание (окна, выделение текста) |
| `screenshot` | Скриншот всех мониторов + подсказка, как перевести пиксели картинки в координаты экрана |

## Установка

Нужен Windows 10/11 и Node.js 20+ (проверить: `node --version`).

```powershell
git clone https://github.com/matesideprime-prog/computer-access.git
cd computer-access
npm install
npm run build
```

`npm install` не собирает нативные модули — зависимостей с компиляцией нет.

## Подключение к Claude Desktop

1. Найди конфиг Claude Desktop:

   - **новые версии (MSIX из Store)**: `%LOCALAPPDATA%\Claude-Data\<пакет>\claude_desktop_config.json`
     (например `Claude-Data\claude_pzs8sxrjxfjjc`), у этой версии именно этот файл — рабочий;
   - **старые версии**: `%APPDATA%\Claude\claude_desktop_config.json`
     (в приложении: **Settings → Developer → Edit Config**).

2. Добавь сервер в `mcpServers`:

```json
{
  "mcpServers": {
    "computer-access": {
      "command": "C:/Program Files/nodejs/node.exe",
      "args": ["C:/Projects/computer-access/dist/index.js"]
    }
  }
}
```

Проще всего один раз запустить:

```powershell
node scripts/register.mjs
```

— скрипт сам найдёт оба файла, добавит (или обновит) запись и сделает `.bak`.

3. Полностью перезапусти Claude Desktop (выйди из трея, затем открой заново).
4. В чате появится иконка инструментов — сервер `computer-access` с 11 инструментами.

Проверить, что всё поднялось, можно по логу
`%LOCALAPPDATA%\Claude\logs\mcp-server-computer-access.log` и строке
`Server started and connected successfully` в `mcp.log`.

Готовый пример: [`claude_desktop_config.example.json`](claude_desktop_config.example.json).

## Примеры запросов Claude

- «Открой Steam и запусти Dota 2»
- «Найди окно Chrome, нажми Ctrl+T и набери youtube.com»
- «Сделай скриншот и скажи, что на экране»
- «Открой блокнот, напиши "привет" и сохрани в C:\Projects\test.txt»
- «Нажми Win+R, введи calc и Enter»

## Как это устроено

- Node.js-сервер на официальном `@modelcontextprotocol/sdk`, транспорт — stdio.
- Ввод и работа с окнами — C#-хелпер (`SendInput`, `SetCursorPos`, `EnumWindows`),
  который компилируется один раз и кэшируется в `%TEMP%\computer-access\Comp-*.dll`.
- Скрипты PowerShell пишутся во временный `.ps1` с UTF-8 BOM — поэтому кириллица
  в путях и тексте не ломается.
- `type_text` использует `KEYEVENTF_UNICODE`, а не буфер обмена, поэтому вставляет
  любой Unicode без побочных эффектов.

## Безопасность

Сервер выполняется от твоего пользователя и **не имеет песочницы**: `run_command`
может выполнить любую команду, а инструменты ввода управляют любым активным окном.
Claude Desktop показывает каждый вызов инструмента — проверяй, что он собирается делать.
Не запускай сервер от имени администратора без необходимости.

## Разработка

```powershell
npm run build      # сборка в dist/
npm start          # запуск сервера (stdio)
npm run smoke      # проверка: список инструментов, команда, окна, скриншот
node tests/input-test.mjs   # проверка ввода: тестовое окно + Unicode-текст
```

После правок C#-кода в `src/native.ts` увеличь `NATIVE_VERSION`, иначе будет
использована старая закэшированная DLL.
