import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, normalize, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isIP } from "node:net";
import { lookup } from "node:dns/promises";

/**
 * A policy sandbox for the MCP tools.
 *
 * It is defense-in-depth, not a virtual machine: it blocks the obvious
 * dangerous commands, keeps file writes inside allowed roots, hides credential
 * stores, refuses to type into terminals/UAC prompts and audits every call.
 * A real VM boundary is provided separately by Windows Sandbox.
 */

const HOME = homedir();
const LOCAL = process.env.LOCALAPPDATA ?? join(HOME, "AppData", "Local");
const ROAMING = process.env.APPDATA ?? join(HOME, "AppData", "Roaming");
const WINDIR = process.env.WINDIR ?? "C:\\Windows";
const PROGRAM_FILES = process.env.ProgramFiles ?? "C:\\Program Files";
const PROGRAM_FILES_X86 = process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)";
const PROGRAM_DATA = process.env.ProgramData ?? "C:\\ProgramData";
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const CONFIG_FILE = join(ROAMING, "computer-access", "security.json");
const AUDIT_FILE = join(LOCAL, "computer-access", "audit.log");

export class SecurityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SecurityError";
  }
}

export interface SecurityConfig {
  sandbox: {
    enabled: boolean;
    powershell: "constrained" | "full";
    allowed_write_roots: string[];
    allow_writes_outside_roots: boolean;
    block_private_networks: boolean;
    allow_terminal_input: boolean;
    read_deny: string[];
    write_deny: string[];
    input_blocked_processes: string[];
  };
  commands: {
    mode: "blocklist" | "allowlist";
    allowed_prefixes: string[];
    blocked_patterns: string[];
  };
  apps: { blocked: string[] };
  processes: { protected: string[] };
  audit: { enabled: boolean; path: string; max_arg_chars: number };
  rate_limit: { max_calls_per_minute: number };
}

const INPUT_BLOCKED = [
  "consent",
  "credentialuibroker",
  "cmd",
  "powershell",
  "pwsh",
  "windowsterminal",
  "wt",
  "conhost",
  "wsl",
  "bash",
  "ubuntu",
  "debian",
  "kali",
  "regedit",
  "mmc",
  "services",
  "taskmgr",
  "diskmgmt",
  "bcdedit",
  "diskpart",
  "msconfig",
  "gpedit",
  "secpol",
  "eventvwr",
  "autoruns",
];

const READ_DENY = [
  join(HOME, ".ssh"),
  join(HOME, ".gnupg"),
  join(HOME, ".aws"),
  join(HOME, ".azure"),
  join(HOME, ".kube"),
  join(HOME, ".docker", "config.json"),
  join(HOME, ".git-credentials"),
  join(HOME, ".npmrc"),
  join(ROAMING, "Microsoft", "Credentials"),
  join(LOCAL, "Microsoft", "Credentials"),
  join(ROAMING, "Microsoft", "Crypto"),
  join(ROAMING, "Microsoft", "Protect"),
  join(LOCAL, "Google", "Chrome", "User Data"),
  join(LOCAL, "Microsoft", "Edge", "User Data"),
  join(ROAMING, "Mozilla", "Firefox", "Profiles"),
  join(ROAMING, "Opera Software"),
  join(LOCAL, "BraveSoftware"),
  join(LOCAL, "Vivaldi"),
  join(ROAMING, "Exodus"),
  join(ROAMING, "Electrum"),
  join(ROAMING, "Ethereum"),
  join(ROAMING, "Claude"),
  join(LOCAL, "Claude"),
  join(LOCAL, "Claude-Data"),
  join(REPO_ROOT, ".git"),
];

const WRITE_DENY = [
  WINDIR,
  PROGRAM_FILES,
  PROGRAM_FILES_X86,
  PROGRAM_DATA,
  join(ROAMING, "Microsoft", "Windows", "Start Menu", "Programs", "Startup"),
  join(PROGRAM_DATA, "Microsoft", "Windows", "Start Menu", "Programs", "Startup"),
  join(WINDIR, "System32", "Tasks"),
  join(REPO_ROOT, ".git"),
  ...READ_DENY,
];

const BLOCKED_PATTERNS = [
  String.raw`\bformat(?:\.com)?\b`,
  String.raw`\bdiskpart\b`,
  String.raw`\bbcdedit\b`,
  String.raw`\bmanage-bde\b`,
  String.raw`\bvssadmin\b`,
  String.raw`\bwbadmin\b`,
  String.raw`\bcipher\s+\/w`,
  String.raw`\breg(?:\.exe)?\s+(?:add|delete|import|restore|load|unload)\b`,
  String.raw`\b(?:remove-item|rm|del|erase|rmdir|rd)\b[^\r\n]*\b[a-z]:\\(?:\s|$|["'])`,
  String.raw`\bnet(?:\.exe)?\s+(?:user|localgroup)\b[^\r\n]*\/add`,
  String.raw`\bnew-localuser\b|\badd-localgroupmember\b`,
  String.raw`\bschtasks(?:\.exe)?\s+\/create\b`,
  String.raw`\bsc(?:\.exe)?\s+(?:create|delete|config)\b`,
  String.raw`\bnew-service\b|\bset-service\b`,
  String.raw`\bshutdown(?:\.exe)?\b|\blogoff(?:\.exe)?\b|\brestart-computer\b|\bstop-computer\b`,
  String.raw`\bset-executionpolicy\b`,
  String.raw`\bset-mppreference\b|\badd-mppreference\b`,
  String.raw`\bnetsh\s+(?:advfirewall|firewall)\b`,
  String.raw`\btakeown\b|\bicacls\b[^\r\n]*\/(?:grant|setowner)`,
  String.raw`\bset-acl\b`,
  String.raw`\b(?:cmd|powershell|pwsh|wscript|cscript|mshta|rundll32|regsvr32|msiexec|bitsadmin|certutil|wmic|regedit)(?:\.exe)?\b`,
  String.raw`\badd-type\b|\binvoke-expression\b|\biex\b`,
  String.raw`\bdownloadstring\b|\bdownloadfile\b|\bwebclient\b|\binvoke-webrequest\b|\binvoke-restmethod\b|\biwr\b|\birm\b|\bstart-bitstransfer\b`,
  String.raw`\bfrombase64string\b`,
  String.raw`\binvoke-command\b|\bnew-pssession\b|\benter-pssession\b`,
  String.raw`\b(?:new|set|register|unregister|disable|enable)-scheduledtask\b`,
  String.raw`\b(?:set-itemproperty|new-itemproperty|remove-itemproperty|new-item|set-item|remove-item)\b[^\r\n]*(?:HKLM|HKCU|HKCR|HKU|HKCC):`,
  String.raw`\\microsoft\\(?:credentials|crypto|protect)\b`,
  String.raw`\\user data\\|\b(?:login data|cookies|web data)\b`,
  String.raw`\.ssh\b|\.aws\b|\.gnupg\b|\.git-credentials|claude_desktop_config`,
  String.raw`\bstart-process\b[^\r\n]*(?:cmd|powershell|pwsh|wscript|cscript|mshta|rundll32|regsvr32|msiexec|bitsadmin|certutil)`,
];

const BLOCKED_APPS = [
  "cmd",
  "powershell",
  "pwsh",
  "wscript",
  "cscript",
  "mshta",
  "rundll32",
  "regsvr32",
  "regedit",
  "mmc",
  "diskpart",
  "bcdedit",
  "reg",
  "sc",
  "net",
  "schtasks",
  "taskkill",
  "wmic",
  "certutil",
  "bitsadmin",
  "msiexec",
  "wsl",
  "bash",
  "wt",
  "windowsterminal",
  "conhost",
  "consent",
];

const PROTECTED_PROCESSES = [
  "system",
  "smss",
  "csrss",
  "wininit",
  "winlogon",
  "services",
  "lsass",
  "svchost",
  "fontdrvhost",
  "dwm",
  "explorer",
  "claude",
  "audiodg",
  "memory compression",
];

const DEFAULTS: SecurityConfig = {
  sandbox: {
    enabled: true,
    powershell: "constrained",
    allowed_write_roots: [HOME, process.env.TEMP ?? join(LOCAL, "Temp"), "C:\\Projects"],
    allow_writes_outside_roots: false,
    block_private_networks: true,
    allow_terminal_input: false,
    read_deny: READ_DENY,
    write_deny: WRITE_DENY,
    input_blocked_processes: INPUT_BLOCKED,
  },
  commands: {
    mode: "blocklist",
    allowed_prefixes: [],
    blocked_patterns: BLOCKED_PATTERNS,
  },
  apps: { blocked: BLOCKED_APPS },
  processes: { protected: PROTECTED_PROCESSES },
  audit: { enabled: true, path: AUDIT_FILE, max_arg_chars: 2000 },
  rate_limit: { max_calls_per_minute: 240 },
};

function uniqueLower(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(value);
  }
  return out;
}

function loadConfig(): SecurityConfig {
  let user: any = {};
  if (existsSync(CONFIG_FILE)) {
    try {
      user = JSON.parse(readFileSync(CONFIG_FILE, "utf8").replace(/^\uFEFF/, ""));
    } catch (err) {
      console.error(`[security] cannot parse ${CONFIG_FILE}: ${(err as Error).message}; using safe defaults`);
      user = {};
    }
  } else {
    try {
      mkdirSync(dirname(CONFIG_FILE), { recursive: true });
      writeFileSync(CONFIG_FILE, JSON.stringify(DEFAULTS, null, 2) + "\n", "utf8");
    } catch {
      /* read-only profile: defaults still apply */
    }
  }

  const sandbox = { ...DEFAULTS.sandbox, ...(user.sandbox ?? {}) };
  const commands = { ...DEFAULTS.commands, ...(user.commands ?? {}) };
  const apps = { ...DEFAULTS.apps, ...(user.apps ?? {}) };
  const processes = { ...DEFAULTS.processes, ...(user.processes ?? {}) };
  const audit = { ...DEFAULTS.audit, ...(user.audit ?? {}) };
  const rateLimit = { ...DEFAULTS.rate_limit, ...(user.rate_limit ?? {}) };

  return {
    sandbox: {
      ...sandbox,
      read_deny: uniqueLower([...READ_DENY, ...(user.sandbox?.read_deny ?? [])]),
      write_deny: uniqueLower([...WRITE_DENY, ...(user.sandbox?.write_deny ?? [])]),
      input_blocked_processes: uniqueLower([
        ...INPUT_BLOCKED,
        ...(user.sandbox?.input_blocked_processes ?? []),
      ]),
    },
    commands: {
      ...commands,
      allowed_prefixes: commands.allowed_prefixes ?? [],
      blocked_patterns: [...BLOCKED_PATTERNS, ...(user.commands?.blocked_patterns ?? [])],
    },
    apps: { blocked: uniqueLower([...BLOCKED_APPS, ...(user.apps?.blocked ?? [])]) },
    processes: { protected: uniqueLower([...PROTECTED_PROCESSES, ...(user.processes?.protected ?? [])]) },
    audit,
    rate_limit: rateLimit,
  };
}

export const security = loadConfig();

/** Expands ~ and %ENV% in a user-supplied path. */
export function expandValue(value: string): string {
  let text = value.trim().replace(/^["']|["']$/g, "");
  text = text.replace(/%([^%]+)%/g, (_, name: string) => process.env[name] ?? `%${name}%`);
  if (text === "~") text = HOME;
  else if (text.startsWith("~/") || text.startsWith("~\\")) text = join(HOME, text.slice(2));
  if (!isAbsolute(text)) text = resolve(HOME, text);
  return normalize(text);
}

function inside(child: string, parent: string): boolean {
  const rel = relative(parent.toLowerCase(), child.toLowerCase());
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

function matchesAny(path: string, list: string[]): string | null {
  const resolved = expandValue(path);
  for (const entry of list) {
    const root = expandValue(entry);
    if (inside(resolved, root)) return root;
  }
  return null;
}

export function isReadDenied(path: string): boolean {
  return matchesAny(path, security.sandbox.read_deny) !== null;
}

/**
 * Throws if a path may not be read or written under the current policy.
 * Returns the expanded absolute path for convenience.
 */
export function assertPathAllowed(path: string, mode: "read" | "write"): string {
  if (!security.sandbox.enabled) return expandValue(path);
  const resolved = expandValue(path);

  const deniedRead = matchesAny(resolved, security.sandbox.read_deny);
  if (deniedRead) {
    throw new SecurityError(`path is protected by the sandbox (credential/private store): ${resolved}`);
  }

  if (mode === "write") {
    const deniedWrite = matchesAny(resolved, security.sandbox.write_deny);
    if (deniedWrite) {
      throw new SecurityError(`writing here is blocked by the sandbox (protected system location): ${resolved}`);
    }
    if (!security.sandbox.allow_writes_outside_roots && !matchesAny(resolved, security.sandbox.allowed_write_roots)) {
      throw new SecurityError(
        `writing outside the allowed roots is blocked: ${resolved}. ` +
          `Add it to sandbox.allowed_write_roots in ${CONFIG_FILE} if you really need it.`,
      );
    }
  }

  return resolved;
}

function compileUserPatterns(): RegExp[] {
  const patterns = security.commands.blocked_patterns;
  const result: RegExp[] = [];
  for (const source of patterns) {
    try {
      result.push(new RegExp(source, "i"));
    } catch {
      /* ignore an invalid user pattern instead of opening a hole */
    }
  }
  return result;
}

function extractAbsolutePaths(command: string): string[] {
  const found = command.match(/(?:[A-Za-z]:[\\/][^\s"'|;<>]*|\\\\[^\s"'|;<>]+|~[\\/][^\s"'|;<>]*)/g) ?? [];
  return found.map((raw) => raw.replace(/[),.;\]]+$/, ""));
}

const WRITE_INTENT =
  /\b(?:set-content|add-content|out-file|tee-object|new-item|remove-item|copy-item|move-item|rename-item|clear-content|mkdir|md|del|erase|rmdir|rd|copy|move|ren|new-itemproperty|set-itemproperty|remove-itemproperty|export-csv|export-clixml|set-item|copy|move)\b/i;

/** Rejects commands that match the denylist / allowlist. */
export function assertCommandAllowed(command: string): void {
  if (!security.sandbox.enabled) return;
  for (const regex of compileUserPatterns()) {
    const match = regex.exec(command);
    if (match) {
      throw new SecurityError(
        `command blocked by the sandbox (matched "${match[0]}"). ` +
          `Use a dedicated tool or edit ${CONFIG_FILE}.`,
      );
    }
  }
  if (security.commands.mode === "allowlist") {
    const normalized = command.trimStart().toLowerCase();
    const allowed = security.commands.allowed_prefixes.some((prefix) =>
      normalized.startsWith(prefix.toLowerCase()),
    );
    if (!allowed) {
      throw new SecurityError(
        `command not in the allowlist. Allowed prefixes: ${security.commands.allowed_prefixes.join(", ")}`,
      );
    }
  }
}

/** Rejects write commands that touch protected paths or leave allowed roots. */
export function assertCommandPathsAllowed(command: string): void {
  if (!security.sandbox.enabled) return;
  const paths = extractAbsolutePaths(command);
  if (paths.length === 0) return;
  const wantsWrite = WRITE_INTENT.test(command) || /(?:^|[^0-9&])>>?\s*["']?(?:[A-Za-z]:[\\/]|~[\\/]|\\\\)/.test(command);
  for (const path of paths) {
    assertPathAllowed(path, "read");
    if (wantsWrite) assertPathAllowed(path, "write");
  }
}

/** Checks a program that launch_app is asked to start. */
export function assertAppAllowed(target: string): void {
  if (!security.sandbox.enabled) return;
  const lower = target.trim().toLowerCase();
  if (/^(javascript|data|vbscript|file):/i.test(lower)) {
    throw new SecurityError(`protocol is blocked by the sandbox: ${target}`);
  }
  const base = basename(lower).replace(/\.(exe|com|bat|cmd|ps1|vbs|js|msi|scr|lnk)$/i, "");
  if (security.apps.blocked.some((name) => name.toLowerCase().replace(/\.exe$/, "") === base)) {
    throw new SecurityError(
      `launching "${base}" is blocked by the sandbox. ` +
        `Terminals and administrative tools are not available through launch_app.`,
    );
  }
}

/** Checks a process name against the protected list (process_kill). */
export function assertProcessAllowed(name: string): void {
  if (!security.sandbox.enabled) return;
  const normalized = name.trim().toLowerCase().replace(/\.exe$/, "");
  if (security.processes.protected.some((entry) => entry === normalized)) {
    throw new SecurityError(`"${normalized}" is a protected system process and cannot be killed.`);
  }
}

/** Refuses keyboard/mouse input into terminals, UAC and admin tools. */
export function assertProcessInputAllowed(processName: string): void {
  if (!security.sandbox.enabled || security.sandbox.allow_terminal_input) return;
  const normalized = processName.trim().toLowerCase().replace(/\.exe$/, "");
  if (!normalized) return;
  if (security.sandbox.input_blocked_processes.some((entry) => entry === normalized)) {
    throw new SecurityError(
      `input into "${normalized}" is blocked by the sandbox ` +
        `(terminals, UAC and admin tools can bypass the other guards). ` +
        `Set sandbox.allow_terminal_input=true in ${CONFIG_FILE} to allow it.`,
    );
  }
}

function privateIpv4(ip: string): boolean {
  const p = ip.split(".").map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  return (
    p[0] === 0 ||
    p[0] === 10 ||
    p[0] === 127 ||
    (p[0] === 169 && p[1] === 254) ||
    (p[0] === 192 && p[1] === 168) ||
    (p[0] === 172 && p[1] >= 16 && p[1] <= 31) ||
    (p[0] === 100 && p[1] >= 64 && p[1] <= 127)
  );
}

function privateIp(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower.startsWith("::ffff:")) return privateIpv4(lower.slice(7));
  if (lower.includes(":")) {
    return (
      lower === "::1" ||
      lower === "::" ||
      lower.startsWith("fc") ||
      lower.startsWith("fd") ||
      lower.startsWith("fe80")
    );
  }
  return privateIpv4(lower);
}

/** Blocks localhost, link-local, private ranges and cloud metadata hosts. */
export async function assertUrlAllowed(rawUrl: string): Promise<URL> {
  if (!security.sandbox.enabled || !security.sandbox.block_private_networks) return new URL(rawUrl);
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new SecurityError(`invalid URL: ${rawUrl}`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new SecurityError(`only http(s) URLs are allowed, got ${url.protocol}`);
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "metadata.google.internal"
  ) {
    throw new SecurityError(`requests to ${host} are blocked by the sandbox (private network).`);
  }
  if (isIP(host)) {
    if (privateIp(host)) {
      throw new SecurityError(`requests to the private address ${host} are blocked by the sandbox.`);
    }
    return url;
  }
  try {
    const addresses = await lookup(host, { all: true });
    if (addresses.some((entry) => privateIp(entry.address))) {
      throw new SecurityError(
        `requests to ${host} resolve to a private address and are blocked by the sandbox.`,
      );
    }
  } catch (err) {
    if (err instanceof SecurityError) throw err;
    /* DNS failure will surface in fetch with a clearer error */
  }
  return url;
}

/** fetch() with per-redirect SSRF checks. */
export async function safeFetch(
  input: string,
  init: RequestInit = {},
  maxRedirects = 5,
): Promise<Response> {
  let url = await assertUrlAllowed(input);
  let method = (init.method ?? "GET").toUpperCase();
  let body = init.body;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const response = await fetch(url, { ...init, method, body, redirect: "manual" });
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    const location = response.headers.get("location");
    if (!location) return response;
    if (response.status === 303 || ((response.status === 301 || response.status === 302) && method !== "GET" && method !== "HEAD")) {
      method = "GET";
      body = undefined;
    }
    url = await assertUrlAllowed(new URL(location, url).href);
  }
  throw new SecurityError(`too many redirects (more than ${maxRedirects})`);
}

interface AuditEntry {
  tool: string;
  args: unknown;
  decision: "ok" | "error" | "blocked";
  detail?: string;
  durationMs?: number;
}

function redact(value: any, depth = 0): any {
  if (depth > 6) return "…";
  if (typeof value === "string") {
    return value.length > 500 ? value.slice(0, 500) + "…" : value;
  }
  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      out[key] = /token|password|passwd|secret|api[_-]?key|authorization|cookie|credential/i.test(key)
        ? "***"
        : redact(item, depth + 1);
    }
    return out;
  }
  return value;
}

export function auditCall(entry: AuditEntry): void {
  if (!security.audit.enabled) return;
  try {
    mkdirSync(dirname(security.audit.path), { recursive: true });
    const args = JSON.stringify(redact(entry.args ?? {}));
    const line = JSON.stringify({
      ts: new Date().toISOString(),
      tool: entry.tool,
      decision: entry.decision,
      duration_ms: entry.durationMs,
      detail: entry.detail,
      args: args.length > security.audit.max_arg_chars ? args.slice(0, security.audit.max_arg_chars) + "…" : args,
    });
    appendFileSync(security.audit.path, line + "\n", "utf8");
  } catch {
    /* auditing must never break a tool call */
  }
}

let rateWindowStart = Date.now();
let rateWindowCount = 0;

export function rateLimitOk(): boolean {
  const now = Date.now();
  if (now - rateWindowStart > 60_000) {
    rateWindowStart = now;
    rateWindowCount = 0;
  }
  rateWindowCount++;
  return rateWindowCount <= security.rate_limit.max_calls_per_minute;
}

export function securitySummary(): string {
  const sandbox = security.sandbox;
  const lines = [
    `sandbox: ${sandbox.enabled ? "enabled" : "DISABLED"}`,
    `windows sandbox VM: ${
      existsSync(join(WINDIR, "System32", "WindowsSandbox.exe"))
        ? "installed (a reboot may be required after enabling the feature)"
        : "not installed"
    }`,
    `powershell mode: ${sandbox.powershell}`,
    `write roots: ${sandbox.allowed_write_roots.join(", ")}`,
    `writes outside roots: ${sandbox.allow_writes_outside_roots ? "ALLOWED" : "blocked"}`,
    `private network requests: ${sandbox.block_private_networks ? "blocked" : "allowed"}`,
    `terminal/UAC input: ${sandbox.allow_terminal_input ? "ALLOWED" : "blocked"}`,
    `protected read paths: ${sandbox.read_deny.length}`,
    `protected write paths: ${sandbox.write_deny.length}`,
    `blocked command patterns: ${security.commands.blocked_patterns.length} (${security.commands.mode})`,
    `blocked apps: ${security.apps.blocked.length}`,
    `protected processes: ${security.processes.protected.length}`,
    `rate limit: ${security.rate_limit.max_calls_per_minute} calls/minute`,
    `audit log: ${security.audit.enabled ? security.audit.path : "disabled"}`,
    `config: ${CONFIG_FILE}`,
  ];
  return lines.join("\n");
}

export function auditTail(lines = 10): string {
  if (!security.audit.enabled) return "audit log is disabled";
  try {
    const text = readFileSync(security.audit.path, "utf8");
    const rows = text.trimEnd().split(/\r?\n/);
    return rows.slice(-Math.max(1, Math.min(lines, 100))).join("\n");
  } catch {
    return "audit log is empty or unreadable";
  }
}
