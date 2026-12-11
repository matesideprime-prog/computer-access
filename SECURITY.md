# Security Policy

## Scope

`computer-access` is a local MCP server that gives an AI assistant full control
over the Windows session it runs in:

- `run_command` executes arbitrary PowerShell with your user's privileges;
- `file_*` tools can read, write, search and delete any file you can access;
- keyboard/mouse tools act on whatever window is focused;
- `screenshot` captures the entire virtual screen;
- `launch_app` can start any executable or protocol handler;
- `power_action` can shut down, restart or log off the machine.

There is no sandbox and no allow-list. This is intentional: the server is meant
to be a local automation bridge, not a security boundary. Destructive tools
(`file_delete`, `process_kill`, `power_action`) require an explicit `confirm=true`
argument, but that is a speed bump, not a security control.

## Recommendations

- Run it only on a machine and account you control.
- Review every tool call Claude proposes before approving it.
- Do not run it elevated unless a task truly requires administrator rights.
- Do not expose the server over a network transport; it is stdio-only for a
  reason.
- Treat screenshots as sensitive: they may contain passwords, tokens and private
  conversations.

## Reporting a vulnerability

If you find a vulnerability (for example, a way for a remote party to trigger
tools without user action, or an injection in a tool argument), please open a
private security advisory on GitHub:

https://github.com/matesideprime-prog/computer-access/security/advisories/new

Please do not publish details in a public issue before a fix is available.
