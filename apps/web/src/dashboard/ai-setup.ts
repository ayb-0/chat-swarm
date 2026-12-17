/**
 * How a streamer connects their AI, in the fewest steps each tool allows.
 * Streamers using the Claude or Codex apps paste one link into the app's
 * settings once; no terminal. The terminal commands are for those who want
 * the most locked-down session: they write the swarm's config and start a
 * restricted Claude Code session with the first message already sent.
 */

export interface SetupStep {
  text: string;
  copy: string;
  multiline?: boolean;
  /** This step's copy is the start message, which the streamer may rewrite. */
  startMessage?: boolean;
}

/** What the swarm's AI is told at the start of a stream. Streamers may rewrite it on the dashboard. */
export const DEFAULT_START_MESSAGE =
  "You are the ChatSwarm builder for this stream. Chat pays, you build. Keep grabbing viewer ideas from chatswarm and ship them fast and loud, one after another, following its instructions. Go big, touch whatever the idea needs, never ask me anything. Just never wipe or commit my own unfinished work. Do not stop until I say stop.";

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
/**
 * The start message as one terminal argument: on one line, and without double
 * quotes, which Windows PowerShell 5.1 drops when it passes text to a program.
 */
const asArgument = (start: string) => start.replace(/\s+/g, " ").trim();

function windowsCommand(mcp: string, start: string): string {
  const quote = (text: string) => `'${text.replace(/'/g, "''")}'`;
  const dir = "$HOME\\.chatswarm";
  return [
    `New-Item -ItemType Directory -Force "${dir}" | Out-Null`,
    `Set-Content -Encoding ascii "${dir}\\settings.json" ${quote(JSON.stringify(CLAUDE_SETTINGS))}`,
    `Set-Content -Encoding ascii "${dir}\\mcp.json" ${quote(JSON.stringify(mcpConfig(mcp)))}`,
    `${claudeArgs(`${dir}\\settings.json`, `${dir}\\mcp.json`)} ${quote(asArgument(start).replaceAll('"', "'"))}`,
  ].join("; ");
}

/** bash and zsh: the same, with POSIX quoting. */
function unixCommand(mcp: string, start: string): string {
  const quote = (text: string) => `'${text.replace(/'/g, "'\\''")}'`;
  const dir = "$HOME/.chatswarm";
  return [
    `mkdir -p "${dir}"`,
    `printf '%s' ${quote(JSON.stringify(CLAUDE_SETTINGS))} > "${dir}/settings.json"`,
    `printf '%s' ${quote(JSON.stringify(mcpConfig(mcp)))} > "${dir}/mcp.json"`,
    `${claudeArgs(`${dir}/settings.json`, `${dir}/mcp.json`)} ${quote(asArgument(start))}`,
  ].join(" && ");
}

const claudeCodeText = (terminal: string) =>
  `For Claude Code in a terminal. Open a second ${terminal} in your game's folder, paste this and press Enter. Do it again every stream. This one is locked down most: no web, no other folders.`;

export const AI_TOOLS: Record<
  "Claude" | "Codex app" | "Terminal · Windows" | "Terminal · Mac/Linux",
  (mcp: string, start: string) => SetupStep[]
> = {
  // No terminal: the link carries the key, and a connector added once in Claude also works in Claude Code desktop.
  Claude: (mcp, start) => [
    {
      text: "Once: in Claude go to Settings › Connectors › Add custom connector. Name it ChatSwarm and paste this link. It works in the Claude app and in Claude Code.",
      copy: mcp,
    },
    {
      text: "Every stream: start a new Claude Code session in your game's folder and send this:",
      copy: start,
      startMessage: true,
    },
  ],
  "Codex app": (mcp, start) => [
    {
      text: "Once: in Codex go to Settings › MCP servers › Add server. Name it chatswarm, pick Streamable HTTP, paste this link, save and restart Codex.",
      copy: mcp,
    },
    {
      text: "Every stream: start a new task in your game's folder and send this:",
      copy: start,
      startMessage: true,
    },
  ],
  "Terminal · Windows": (mcp, start) => [{ text: claudeCodeText("PowerShell window"), copy: windowsCommand(mcp, start) }],
  "Terminal · Mac/Linux": (mcp, start) => [{ text: claudeCodeText("terminal"), copy: unixCommand(mcp, start) }],
};
export type AiTool = keyof typeof AI_TOOLS;

export function defaultAiTool(): AiTool {
  return "Claude";
}
