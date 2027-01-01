/**
 * How a streamer connects their AI, in the fewest steps each tool allows.
 * Streamers using the Claude or Codex apps paste one link into the app's
 * settings once; no terminal. The terminal commands are for those who want
 * the most locked-down session: they write the swarm's config and start a
 * restricted Claude Code session with the first message already sent.
 */

export interface SetupStep {
  when: "Once" | "Every stream";
  text: string;
  /** What to paste, if this step has anything to paste. */
  copy?: string;
  /** What the copy button says. */
  copyLabel?: string;
  /** How to do this step by hand if the main button fails. */
  byHand?: string;
  /** A button that does this step in one click. */
  link?: { label: string; href: string };
  /** This step's copy is the start message, which the streamer may rewrite. */
  startMessage?: boolean;
}

/** What the swarm's AI is told at the start of a stream. Streamers may rewrite it on the dashboard. */
export const DEFAULT_START_MESSAGE =
  "You are the ChatSwarm builder for this stream. Chat pays, you build. Keep grabbing viewer ideas from chatswarm and ship them fast and loud, one after another, following its instructions. Go big, touch whatever the idea needs, never ask me anything. Make every idea fit the project in this folder. If it does not fit, build the closest version that does. Just never wipe or commit my own unfinished work. Do not stop until I say stop.";

/**
 * Settings for the swarm's own Claude Code session only. Viewer ideas are
 * untrusted, so this session gets no web access, no files outside the project,
 * no secrets from .env, and no commands that publish or send things elsewhere.
 * File edits, ChatSwarm's tools and the git commands every idea ends with are
 * allowed. Anything else is refused instead of asked ("dontAsk"): a question
 * would stall the swarm mid-stream until the streamer noticed it.
 */
const SWARM_GIT = ["status", "diff", "log", "add", "commit", "revert"];
const CLAUDE_SETTINGS = {
  permissions: {
    defaultMode: "dontAsk",
    blockReadsOutsideWorkingDirectories: true,
    blockWritesOutsideWorkingDirectories: true,
    // Claude Code runs commands through PowerShell or Bash, depending on the computer.
    allow: [
      "mcp__chatswarm",
      "Edit",
      "Write",
      ...["Bash", "PowerShell"].flatMap((shell) => SWARM_GIT.map((git) => `${shell}(git ${git} *)`)),
    ],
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

/** Opens Claude's "Add custom connector" dialog with everything filled in. The streamer still confirms it there. */
function claudeConnectorLink(mcp: string): string {
  const params = new URLSearchParams({ modal: "add-custom-connector", connectorName: "ChatSwarm", connectorUrl: mcp });
  return `https://claude.ai/customize/connectors?${params}`;
}

/** Opens Codex in the ChatGPT desktop app, which still answers to codex:// links. The message is filled in but not sent. */
const codexNewChatLink = (start: string) => `codex://threads/new?prompt=${encodeURIComponent(start)}`;

/** The apps a streamer can connect, as they know them. Apps come first: most streamers never open a terminal. */
export const AI_TOOLS = ["Claude Code app", "Codex app", "Claude Code CLI", "Codex CLI"] as const;
export type AiTool = (typeof AI_TOOLS)[number];

export interface AiSetup {
  /** One line that helps a streamer see whether this is the app they use. */
  about: string;
  steps: SetupStep[];
}

/** How to connect `tool`. `windows` picks the commands for the streamer's computer; only the Claude Code CLI needs it. */
export function aiSetup(tool: AiTool, { mcp, start, windows }: { mcp: string; start: string; windows: boolean }): AiSetup {
  switch (tool) {
    case "Claude Code app":
      return {
        about: "The Claude app on your computer, where you open Code.",
        steps: [
          {
            when: "Once",
            text: "Click the button and confirm in your browser.",
            byHand: "Button not working? In Claude go to Connectors, click Add custom connector and paste the link.",
            copyLabel: "Copy link",
            link: { label: "Add ChatSwarm to Claude", href: claudeConnectorLink(mcp) },
            copy: mcp,
          },
          { when: "Once", text: "In the Claude app open Manage plugins and click Add next to ChatSwarm." },
          {
            when: "Every stream",
            text: "In the Claude app open Code, start a new session in your project's folder and send the start message.",
            copy: start,
            startMessage: true,
          },
        ],
      };
    case "Codex app":
      return {
        about: "The ChatGPT app on your computer, where you open Codex.",
        steps: [
          {
            when: "Once",
            text: "Open the settings, go to MCP servers and click Add server. Name it chatswarm, pick Streamable HTTP and paste the link. Then save and click Restart.",
            link: { label: "Open Codex settings", href: "codex://settings" },
            copy: mcp,
            copyLabel: "Copy link",
          },
          {
            when: "Every stream",
            text: "Open a new chat, pick your project's folder and send the start message.",
            link: { label: "Open a new chat", href: codexNewChatLink(start) },
            copy: start,
            startMessage: true,
          },
        ],
      };
    case "Claude Code CLI":
      return {
        about:
          "For when you type claude in a terminal. This is the safest option: chat's AI can't use the web or your other folders.",
        steps: [
          {
            when: "Every stream",
            text: `Open a new ${windows ? "PowerShell" : "terminal"} window in your project's folder, paste the command and press Enter.`,
            copy: windows ? windowsCommand(mcp, start) : unixCommand(mcp, start),
            copyLabel: "Copy command",
          },
        ],
      };
    case "Codex CLI":
      return {
        about: "For when you type codex in a terminal.",
        steps: [
          // The key is letters, digits, "-" and "_" only, so double quotes are safe in every shell.
          {
            when: "Once",
            text: "Paste the command in a terminal and press Enter.",
            copy: `codex mcp add chatswarm --url "${mcp}"`,
            copyLabel: "Copy command",
          },
          {
            when: "Every stream",
            text: "Open a new terminal in your project's folder, type codex, press Enter and send the start message.",
            copy: start,
            startMessage: true,
          },
        ],
      };
  }
}
