# Security Policy

## Scope and threat model

`computer-access` is a local MCP server that gives an AI assistant control over
the Windows session it runs in. It is meant for a machine you own and control;
it is **not** a multi-tenant service and must never be exposed over a network
transport.

Mitigated threats:

- **Prompt injection** in a web page, document or file the model reads, trying to
  get Claude to run destructive commands, read credentials or disable protections.
- **Unintended destructive actions** (formatting disks, deleting files, shutting
  the machine down, killing critical processes).
- **Credential and private-data exfiltration** through file access or HTTP.
- **SSRF** against localhost, private networks and cloud metadata endpoints.
- **Repository compromise** through leaked secrets or malicious dependencies.

Out of scope: a compromised OS account, malware already running as your user, a
compromised Claude Desktop or model, and a user who deliberately edits the policy
to remove protections.

## Layer 1 — policy sandbox (always on)

Implemented in `src/security.ts`; the policy is loaded once at startup.

- **Constrained PowerShell.** `run_command` executes in
  `ConstrainedLanguage` mode, so .NET/`Add-Type` access is unavailable there.
- **Command denylist / optional allowlist.** Blocks disk formatting, partition
  and boot edits, service/user/scheduled-task creation, registry hive edits,
  execution-policy and Defender changes, firewall changes, download-and-execute
  chains, lateral movement (`Invoke-Command`, PS sessions) and shell wrappers
  (`cmd`, `wscript`, `mshta`, …). Set `commands.mode` to `allowlist` and list
  prefixes for a stricter posture.
- **Path jail.** Reads of `.ssh`, `.aws`, `.gnupg`, `.azure`, `.kube`,
  `.git-credentials`, `.npmrc`, Windows Credential Manager/Crypto/Protect,
  browser profiles, wallet data, Claude configs and this repository's `.git` are
  blocked. Writes are limited to `sandbox.allowed_write_roots` (home, `%TEMP%`,
  `C:\Projects` by default) unless `sandbox.allow_writes_outside_roots` is set to
  `true`; even then system directories, Startup, scheduled-task storage, the
  credential stores and the repository `.git` stay write-protected via
  `write_deny`. Tools such as `file_move`, `file_copy`, `file_mkdir`, `file_zip`,
  `file_unzip` and `download_file` operate within the same rules.
- **Input guard.** Keyboard, mouse, `type_text` and UI Automation actions are
  refused while the foreground window belongs to a terminal, UAC prompt, Task
  Manager, registry editor, disk tool or similar administrative surface. This
  prevents typing into an elevated shell.
- **App/process guard.** Known dangerous launchers are blocked, and core system
  processes (including `lsass`, `winlogon`, `csrss`, Explorer and Claude itself)
  cannot be killed.
- **SSRF protection.** `http_request`, `download_file` and any in-command URL are
  rejected when they resolve to loopback, private, link-local, multicast or cloud
  metadata addresses. Redirect hops are re-checked.
- **Audit and rate limit.** Every tool call is logged to
  `%LOCALAPPDATA%\computer-access\audit.log` with a truncated argument preview,
  and calls are capped at 240/minute.

### The policy is not writable by tools

The config lives at `%APPDATA%\computer-access\security.json`. It is created on
first run and read at startup. No MCP tool can read, write or reload it, so a
prompt injection cannot disable the sandbox — only a human editing the file on
disk (and restarting the server) can.

## Layer 2 — Windows Sandbox VM (optional)

`sandbox_run` starts a disposable Windows Sandbox VM, maps only a per-job
temporary folder, and turns networking, clipboard and printers off by default.
The VM is destroyed after each job. Enable the Windows feature once and reboot:

```powershell
dism.exe /online /enable-feature /featurename:Containers-DisposableClientVM /all /norestart
```

Use it for untrusted code and risky experiments. Normal automation should use
`run_command`.

## Destructive tools

`file_delete`, `process_kill` and `power_action` require an explicit
`confirm=true` argument. This is a speed bump against accidental clicks, not a
security boundary; the policy sandbox is what constrains them.

## Repository hardening

The public repository applies defense in depth so it cannot be silently
compromised:

- `main` is protected: pull requests required, the `build` check must pass,
  force pushes and branch deletion disabled, conversation resolution required,
  protections enforced for admins.
- Secret scanning and push protection are enabled, with Dependabot alerts and
  security updates.
- CodeQL (JavaScript/TypeScript) and `npm audit --omit=dev --audit-level=high`
  run on every push, pull request and weekly schedule.
- Dependency review blocks pull requests that add high-severity vulnerable
  dependencies.
- `.github/CODEOWNERS` requires the owner's review.
- A pre-commit hook (`scripts/check-secrets.mjs`) blocks commits containing
  private keys or provider tokens; CI runs the same scan.
- GitHub Actions use a read-only `GITHUB_TOKEN` by default.
- Tag rules prevent moving or deleting release tags.

If you fork the project, enable the same settings in your fork.

## Reporting a vulnerability

Please open a private security advisory:

https://github.com/matesideprime-prog/computer-access/security/advisories/new

Do not publish details in a public issue before a fix is available. Include the
version, the tool call involved and reproduction steps.

## Known limitations

- The policy sandbox is a guardrail, not an OS isolation boundary. A sufficiently
  creative command that avoids every pattern and stays inside the allowed roots
  can still do harm; the optional Windows Sandbox VM is the real boundary.
- Pattern matching on PowerShell text is heuristic and can produce false
  positives (edit `blocked_patterns` if a legitimate command is blocked).
- UI input is blocked based on the current foreground process; a fast focus
  change between the check and the injection is a theoretical race.
- Screenshots capture the whole screen and may contain secrets. Treat them as
  sensitive.
- The audit log is local and not tamper-evident against a user with file access.
