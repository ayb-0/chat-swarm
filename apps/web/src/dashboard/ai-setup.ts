/**
 * How a streamer connects their AI. Each tool gets the fewest steps possible;
 * for Claude Code that is one command that writes the swarm's config and
 * starts a restricted session with the first message already sent.
 */

export interface SetupStep {
  text: string;
  copy: string;
  multiline?: boolean;
}

const START_MESSAGE =
  "You are the ChatSwarm builder for this stream. Keep taking viewer ideas from chatswarm and build them, following its instructions, until I say stop.";

/**
 * Settings for the swarm's own Claude Code session only. Viewer ideas are
 * untrusted, so this session gets no web access, no files outside the project,
 * no secrets from .env, and no commands that publish or send things elsewhere.
 * File edits and ChatSwarm's tools need no approval, so the swarm does not
 * stall mid-stream; other commands still ask.
 */
const CLAUDE_SETTINGS = {
  permissions: {
    defaultMode: "acceptEdits",
    blockReadsOutsideWorkingDirectories: true,
    blockWritesOutsideWorkingDirectories: true,
    allow: ["mcp__chatswarm"],
    deny: [
      "WebFetch",
      "WebSearch",
      "Read(./.env)",
      "Read(./.env.*)",
      "Read(**/.env)",
      "Bash(curl *)",
      "Bash(wget *)",
      "Bash(ssh *)",
      "Bash(scp *)",
      "Bash(git push *)",
      "Bash(git remote *)",
      "Bash(npm publish *)",
      "Bash(npm login *)",
      "Bash(Invoke-WebRequest *)",
      "Bash(Invoke-RestMethod *)",
    ],
  },
};

/** Only ChatSwarm, with the key in a header so it stays out of URLs and logs. */
function mcpConfig(mcp: string) {
  const url = new URL(mcp);
  const key = url.searchParams.get("key") ?? "";
  url.search = "";
  return { mcpServers: { chatswarm: { type: "http", url: url.toString(), headers: { Authorization: `Bearer ${key}` } } } };
}

/**
 * The flags that start the swarm session: its own settings, and no MCP servers
 * except ChatSwarm. The start message comes right after these. --mcp-config
 * takes any number of files, so it must not be the last flag: it would read
 * the message as a second config file. "--" would not help, because
 * PowerShell drops it when claude is an npm .ps1 shim.
 */
const claudeArgs = (settings: string, mcp: string) =>
  `claude --settings "${settings}" --strict-mcp-config --mcp-config "${mcp}" -n chatswarm`;

/** PowerShell: one paste writes both files to ~/.chatswarm and starts the session. */
function windowsCommand(mcp: string): string {
  const quote = (text: string) => `'${text.replace(/'/g, "''")}'`;
  const dir = "$HOME\\.chatswarm";
  return [
    `New-Item -ItemType Directory -Force "${dir}" | Out-Null`,
    `Set-Content -Encoding ascii "${dir}\\settings.json" ${quote(JSON.stringify(CLAUDE_SETTINGS))}`,
    `Set-Content -Encoding ascii "${dir}\\mcp.json" ${quote(JSON.stringify(mcpConfig(mcp)))}`,
    `${claudeArgs(`${dir}\\settings.json`, `${dir}\\mcp.json`)} ${quote(START_MESSAGE)}`,
  ].join("; ");
}

/** bash and zsh: the same, with POSIX quoting. */
function unixCommand(mcp: string): string {
  const quote = (text: string) => `'${text.replace(/'/g, "'\\''")}'`;
  const dir = "$HOME/.chatswarm";
  return [
    `mkdir -p "${dir}"`,
    `printf '%s' ${quote(JSON.stringify(CLAUDE_SETTINGS))} > "${dir}/settings.json"`,
    `printf '%s' ${quote(JSON.stringify(mcpConfig(mcp)))} > "${dir}/mcp.json"`,
    `${claudeArgs(`${dir}/settings.json`, `${dir}/mcp.json`)} ${quote(START_MESSAGE)}`,
  ].join(" && ");
}

const claudeCodeText = (terminal: string) =>
  `Open a second ${terminal} in your game's project folder, paste this and press Enter. It starts a separate Claude Code session for chat that can only touch this project: no web, no other folders, no .env, no pushing. Paste it again at the start of every stream. Run "claude update" first if your Claude Code is older than a few weeks.`;

export const AI_TOOLS: Record<
  "Claude Code · Windows" | "Claude Code · Mac/Linux" | "Codex" | "Claude app",
  (mcp: string) => SetupStep[]
> = {
  "Claude Code · Windows": (mcp) => [{ text: claudeCodeText("PowerShell window"), copy: windowsCommand(mcp) }],
  "Claude Code · Mac/Linux": (mcp) => [{ text: claudeCodeText("terminal"), copy: unixCommand(mcp) }],
  Codex: (mcp) => [
    { text: "Once, in a terminal:", copy: `codex mcp add chatswarm --url "${mcp}"` },
    {
      text: "Every stream: open a second terminal in your game's project folder and start the swarm inside Codex's sandbox (project files only, no network):",
      copy: `codex --sandbox workspace-write "${START_MESSAGE}"`,
    },
  ],
  "Claude app": (mcp) => [
    { text: "Go to Customize › Connectors › Add custom connector. Name it ChatSwarm and paste this URL:", copy: mcp },
    {
      text: "Open a new chat just for the swarm and give it access to your game's project folder only. Then send:",
      copy: START_MESSAGE,
    },
  ],
};
export type AiTool = keyof typeof AI_TOOLS;

export function defaultAiTool(): AiTool {
  return navigator.userAgent.includes("Windows") ? "Claude Code · Windows" : "Claude Code · Mac/Linux";
}
