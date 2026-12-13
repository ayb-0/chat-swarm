import { useEffect, useState, type FormEvent } from "react";
import type {
  ConnectionState,
  ConnectionStatus,
  Moderator,
  ModeratorSource,
  Platform,
  PromptStats,
  StreamerLinks,
  StreamerSettings,
} from "@chatswarm/core";
import { api } from "../api";
import { useAction } from "../toast";
import { Card, ConnectionRow, CopyField } from "./parts";
import type { Dashboard } from "./use-dashboard";

interface SectionProps {
  data: Dashboard;
  reload: () => Promise<void>;
}

const PLATFORM_NAMES: Record<Platform, string> = { twitch: "Twitch", youtube: "YouTube", kick: "Kick" };
const CURRENCIES = ["USD", "EUR", "GBP", "BITS", "KICKS"];

export function Channels({ data, reload }: SectionProps) {
  const run = useAction();
  const { streamer, features } = data;
  const platforms = (Object.keys(PLATFORM_NAMES) as Platform[]).filter((p) => features.logins[p]);
  // Bots on the platforms this streamer connected.
  const botsInChat = streamer.platforms.flatMap(({ platform }) => {
    const bot = features.bots[platform];
    return bot ? [{ platform, bot }] : [];
  });

  const disconnect = (platform: Platform) =>
    confirm(`Disconnect ${PLATFORM_NAMES[platform]}?`) &&
    run(async () => (await api("DELETE", `/api/platforms/${platform}`), reload()));

  return (
    <Card step={1} title="Your channels" hint="Bits, Super Chats and Kicks come in from here.">
      {platforms.length === 0 && <p className="muted">No platform logins are set up on this server yet.</p>}
      {platforms.map((platform) => {
        const account = streamer.platforms.find((p) => p.platform === platform);
        return (
          <ConnectionRow
            key={platform}
            name={PLATFORM_NAMES[platform]}
            status={account && `Connected as ${account.displayName}`}
            action={
              account ? (
                <button onClick={() => disconnect(platform)}>Disconnect</button>
              ) : (
                <a className="button" href={`/auth/${platform}`}>
                  Connect
                </a>
              )
            }
          />
        );
      })}
      {botsInChat.length > 0 && streamer.settings.chatBot && (
        <p className="hint" style={{ marginTop: 12 }}>
          The ChatSwarm bot talks in your chat as{" "}
          {botsInChat.map(({ platform, bot }, index) => (
            <span key={platform}>
              {index > 0 && ", "}
              <b>{bot}</b> on {PLATFORM_NAMES[platform]}
            </span>
          ))}
          . Make it a moderator in your chat (<code>/mod {botsInChat[0]!.bot}</code> on Twitch and Kick) so it isn't slowed down.
        </p>
      )}
    </Card>
  );
}

export function DonationTools({ data, reload }: SectionProps) {
  const run = useAction();
  const { streamer, features } = data;
  const [seToken, setSeToken] = useState("");
  const [pasting, setPasting] = useState(false);
  const connected = (tool: string) => streamer.donationTools.some((t) => t === tool);

  const disconnect = (tool: string) =>
    confirm("Disconnect?") && run(async () => (await api("DELETE", `/api/tools/${tool}`), reload()));
  const saveSeToken = () =>
    run(async () => {
      await api("PUT", "/api/tools/streamelements", { token: seToken });
      setPasting(false);
      setSeToken("");
      await reload();
    }, "StreamElements connected");

  return (
    <Card
      step={2}
      title="Donation tools"
      hint={
        <>
          Tips with <code>{streamer.settings.rules.keyword}</code> become prompts too. Their normal alerts keep working.
        </>
      }
    >
      {features.streamlabs && (
        <ConnectionRow
          name="Streamlabs"
          status={connected("streamlabs") ? "Connected" : undefined}
          action={
            connected("streamlabs") ? (
              <button onClick={() => disconnect("streamlabs")}>Disconnect</button>
            ) : (
              <a className="button" href="/auth/streamlabs">
                Connect
              </a>
            )
          }
        />
      )}
      <ConnectionRow
        name="StreamElements"
        status={connected("streamelements") ? "Connected" : undefined}
        action={
          connected("streamelements") ? (
            <button onClick={() => disconnect("streamelements")}>Disconnect</button>
          ) : features.streamelementsOAuth ? (
            <a className="button" href="/auth/streamelements">
              Connect
            </a>
          ) : (
            <button onClick={() => setPasting(!pasting)}>Connect</button>
          )
        }
      />
      {pasting && (
        <div style={{ marginTop: 8 }}>
          <ol className="hint" style={{ paddingLeft: 18 }}>
            <li>
              Open your{" "}
              <a href="https://streamelements.com/dashboard/account/channels" target="_blank" rel="noreferrer">
                StreamElements channels page
              </a>
              .
            </li>
            <li>Click "Show secrets" and copy the Overlay token. It can only read your alerts, so it is safer than the JWT.</li>
            <li>Paste it here. If the Status card says StreamElements refused it, paste the JWT token instead.</li>
          </ol>
          <div className="copy">
            <input type="password" value={seToken} onChange={(e) => setSeToken(e.target.value)} placeholder="Overlay token" />
            <button className="primary" onClick={saveSeToken} disabled={seToken.trim().length < 20}>
              Save
            </button>
          </div>
        </div>
      )}
    </Card>
  );
}

export function Rules({ data, reload }: SectionProps) {
  const run = useAction();
  const [settings, setSettings] = useState<StreamerSettings>(data.streamer.settings);
  const rules = settings.rules;

  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => (await api("PUT", "/api/settings", settings), reload()), "Saved");
  };

  return (
    <Card step={3} title="Rules" hint="The defaults are fine to start with.">
      <form onSubmit={save}>
        <label className="field">
          Keyword{" "}
          <input
            type="text"
            size={12}
            value={rules.keyword}
            onChange={(e) => setSettings({ ...settings, rules: { ...rules, keyword: e.target.value.trim() } })}
          />
        </label>
        <p className="hint">Minimum per prompt. Donations below it stay normal donations.</p>
        <div className="grid">
          {CURRENCIES.map((currency) => (
            <label key={currency}>
              {currency}
              <input
                type="number"
                min={0}
                value={rules.minimums[currency] ?? 0}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    rules: { ...rules, minimums: { ...rules.minimums, [currency]: Number(e.target.value) || 0 } },
                  })
                }
              />
            </label>
          ))}
        </div>
        <label className="field">
          Ideas waiting for the AI at most{" "}
          <input
            type="number"
            min={1}
            max={50}
            style={{ width: 70 }}
            value={settings.queueLimit}
            onChange={(e) => setSettings({ ...settings, queueLimit: Math.max(1, Number(e.target.value) || 1) })}
          />
          <span className="hint" style={{ display: "block", margin: "4px 0 0" }}>
            When that many are approved, mods can't approve more until the AI starts one. Keeps chat from waiting forever.
          </span>
        </label>
        <label className="field">
          <input
            type="checkbox"
            checked={settings.chatBot}
            onChange={(e) => setSettings({ ...settings, chatBot: e.target.checked })}
          />{" "}
          Chat bot: post prompt updates in chat and take mod commands
        </label>
        <label className="field">
          <input
            type="checkbox"
            checked={settings.autoApprove}
            onChange={(e) => setSettings({ ...settings, autoApprove: e.target.checked })}
          />{" "}
          Approve prompts automatically when the safety check finds nothing (not recommended)
        </label>
        <button className="primary" type="submit">
          Save rules
        </button>
      </form>
    </Card>
  );
}

const START_MESSAGE =
  "You are the ChatSwarm builder for this stream. Keep taking viewer ideas from chatswarm and build them, following its instructions, until I say stop.";

/**
 * Settings for the swarm's own Claude Code session. Viewer ideas are untrusted,
 * so this session gets no web access, no files outside the project, no secrets
 * from .env, and no commands that publish or send things elsewhere. The
 * streamer's normal sessions do not load this file.
 */
const CLAUDE_SETTINGS = JSON.stringify(
  {
    permissions: {
      blockReadsOutsideWorkingDirectories: true,
      blockWritesOutsideWorkingDirectories: true,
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
  },
  null,
  2,
);
const CLAUDE_SETTINGS_PATH = ".claude/chatswarm.json";

interface SetupStep {
  text: string;
  copy: string;
  multiline?: boolean;
}

/** Setup differs per AI tool; each tab is the shortest path for that tool. */
const AI_TOOLS: Record<"Claude Code" | "Codex" | "Claude app", (mcp: string) => SetupStep[]> = {
  "Claude Code": (mcp: string) => [
    {
      text: "In your game's project folder, run this to add ChatSwarm:",
      copy: `claude mcp add --transport http chatswarm ${mcpBase(mcp)} --header "Authorization: Bearer ${mcpKey(mcp)}"`,
    },
    {
      text: `Save this as ${CLAUDE_SETTINGS_PATH} in that folder. It keeps the swarm inside your project: no web, no files elsewhere, no .env, no pushing.`,
      copy: CLAUDE_SETTINGS,
      multiline: true,
    },
    {
      text: "Open a second terminal in that folder for the swarm and start it with those limits:",
      copy: `claude -n chatswarm --settings ${CLAUDE_SETTINGS_PATH}`,
    },
    { text: "Then send:", copy: START_MESSAGE },
  ],
  Codex: (mcp: string) => [
    { text: "Run:", copy: `codex mcp add chatswarm --url "${mcp}"` },
    {
      text: "Open a second terminal in your game's project folder and start the swarm inside Codex's sandbox (project files only, no network):",
      copy: "codex --sandbox workspace-write",
    },
    { text: "Then send:", copy: START_MESSAGE },
  ],
  "Claude app": (mcp: string) => [
    { text: "Go to Customize › Connectors › Add custom connector. Name it ChatSwarm and paste this URL:", copy: mcp },
    {
      text: "Open a new chat just for the swarm and give it access to your game's project folder only. Then send:",
      copy: START_MESSAGE,
    },
  ],
};
type AiTool = keyof typeof AI_TOOLS;

/** Claude Code sends the key as a header, so it stays out of URLs and logs. */
function mcpBase(mcp: string): string {
  return mcp.split("?")[0]!;
}
function mcpKey(mcp: string): string {
  return new URL(mcp).searchParams.get("key") ?? "";
}

export function ConnectAI({ links }: { links: StreamerLinks }) {
  const [tool, setTool] = useState<AiTool>("Claude Code");
  return (
    <Card
      step={4}
      title="Connect your AI"
      hint="Give chat its own AI session, next to the one you use yourself, so your own AI stays free while chat builds. Pick the one you use:"
    >
      <div className="tabs">
        {(Object.keys(AI_TOOLS) as AiTool[]).map((name) => (
          <button key={name} className={name === tool ? "primary" : ""} onClick={() => setTool(name)}>
            {name}
          </button>
        ))}
      </div>
      {AI_TOOLS[tool](links.mcp).map(({ text, copy, multiline }, index) => (
        <div key={index}>
          <p className="hint">
            {index + 1}. {text}
          </p>
          <CopyField value={copy} multiline={multiline ?? false} />
        </div>
      ))}
      <p className="muted">
        Anyone with your key receives your approved ideas. If it leaks, reset your links below. Ideas come from strangers: keep
        the swarm in a project without passwords or private files.
      </p>
    </Card>
  );
}

const STATE_TEXT: Record<ConnectionState, string> = { ok: "Working", connecting: "Connecting", error: "Problem", off: "Off" };

/** Live health of every connection, so a streamer sees what broke before chat does. */
export function Status() {
  const [connections, setConnections] = useState<ConnectionStatus[] | null>(null);

  useEffect(() => {
    let stopped = false;
    const load = () =>
      api<{ connections: ConnectionStatus[] }>("GET", "/api/status").then(
        (r) => !stopped && setConnections(r.connections),
        () => {},
      );
    void load();
    const timer = setInterval(load, 15_000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, []);

  if (!connections) return null;
  return (
    <Card title="Status" hint="Updates every 15 seconds.">
      {connections.map((c) => (
        <div key={c.id} className="row">
          <span className="grow">
            {c.label}
            {c.detail && <span className="muted"> · {c.detail}</span>}
          </span>
          <span className={`state ${c.state}`}>{STATE_TEXT[c.state]}</span>
        </div>
      ))}
    </Card>
  );
}

/** The page viewers see when they ask the bot what !swarm is. */
export function PublicPage({ data }: { data: Dashboard }) {
  const main = data.streamer.platforms[0];
  if (!main) return null;
  const url = `${location.origin}/${main.platform}/${main.login.toLowerCase()}`;
  return (
    <Card
      title="Your public page"
      hint="Viewers see what the swarm builds and what is next. The bot links it when someone types !swarm. Put it in your panels or !commands."
    >
      <CopyField value={url} />
      <a className="button" href={url} target="_blank" rel="noreferrer">
        Open
      </a>
    </Card>
  );
}

export function Obs({ links, onReset }: { links: StreamerLinks; onReset: (links: StreamerLinks) => void }) {
  const run = useAction();
  const reset = () =>
    confirm("Reset all links? Your AI, OBS overlay, OBS dock and mods need the new links after.") &&
    run(async () => onReset((await api<{ links: StreamerLinks }>("POST", "/api/keys/reset")).links), "New links created");

  return (
    <Card step={5} title="Add to OBS">
      <p className="hint">
        Overlay: add a Browser Source with this URL at 1920×1080. It is read-only, so showing it by accident is harmless. Your
        normal tip alert still plays when a tip arrives; ChatSwarm's glowing alert plays later, when the idea is approved. With
        auto-approve on they can overlap, so give them different spots on screen.
      </p>
      <CopyField value={links.overlay} />
      <p className="hint">
        Optional: a small "Now building / Up next" panel for a corner of your screen. Add it as a second Browser Source.
      </p>
      <CopyField value={`${links.overlay}&view=queue`} />
      <p className="hint">
        Queue: in OBS go to Docks › Custom Browser Docks and add this URL. Keep it to yourself: your mods log in at{" "}
        <a href="/mod">{location.host}/mod</a> instead.
      </p>
      <CopyField value={links.dock} />
      <button onClick={reset}>Reset all links</button> <span className="muted">Use this if a link leaked.</span>
    </Card>
  );
}

const SOURCE_LABEL: Record<ModeratorSource, string> = {
  platform: "from Twitch",
  chat: "seen in chat",
  manual: "added by you",
};

/** Who can moderate the queue. Mostly learned from the platforms; the streamer can add or remove people by hand. */
export function Moderators({ data }: { data: Dashboard }) {
  const run = useAction();
  const connected = data.streamer.platforms.map((p) => p.platform);
  const choices: Platform[] = connected.length ? connected : ["twitch", "kick", "youtube"];
  const [mods, setMods] = useState<Moderator[]>([]);
  const [platform, setPlatform] = useState<Platform>(choices[0]!);
  const [login, setLogin] = useState("");

  useEffect(() => {
    void api<{ moderators: Moderator[] }>("GET", "/api/moderators").then((r) => setMods(r.moderators));
  }, []);

  const change = (method: "POST" | "DELETE", body: { platform: Platform; login: string }) =>
    run(async () => setMods((await api<{ moderators: Moderator[] }>(method, "/api/moderators", body)).moderators));

  const add = (event: FormEvent) => {
    event.preventDefault();
    if (login.trim()) void change("POST", { platform, login }).then(() => setLogin(""));
  };

  return (
    <Card
      title="Moderators"
      hint={
        <>
          Your mods log in at <a href="/mod">{location.host}/mod</a> with their own account. Twitch mods are picked up
          automatically; on Kick and YouTube they show up after chatting once with their mod badge while the ChatSwarm bot is in
          your chat. You can also add someone here. Twitch mods missing? Log in with Twitch again once to give ChatSwarm access to
          your mod list.
        </>
      }
    >
      {mods.length === 0 && <p className="muted">No moderators yet.</p>}
      {mods.map((mod) => (
        <div className="row" key={`${mod.platform}:${mod.login}`}>
          <span className="grow">
            {mod.login} <span className="muted">· {PLATFORM_NAMES[mod.platform]}</span>
          </span>
          <span className="muted">{SOURCE_LABEL[mod.source]}</span>
          <button onClick={() => void change("DELETE", mod)}>Remove</button>
        </div>
      ))}
      <form onSubmit={add} className="copy" style={{ marginTop: 12 }}>
        <select value={platform} onChange={(e) => setPlatform(e.target.value as Platform)} aria-label="Platform">
          {choices.map((p) => (
            <option key={p} value={p}>
              {PLATFORM_NAMES[p]}
            </option>
          ))}
        </select>
        <input type="text" placeholder="Username" value={login} onChange={(e) => setLogin(e.target.value)} />
        <button type="submit">Add</button>
      </form>
    </Card>
  );
}

/** For accounts that only moderate others: a way to their queues, or to start with their own channel. */
export function ModeratorOnly({ reload }: { reload: () => Promise<void> }) {
  const run = useAction();
  const start = () => run(async () => (await api("POST", "/api/start-streaming"), await reload()), "Welcome to ChatSwarm");
  return (
    <Card title="You're here as a moderator" hint="Your account is set up to moderate other streamers' queues.">
      <a className="button primary" href="/mod">
        Open my mod queue
      </a>{" "}
      <button onClick={start}>Use ChatSwarm on my own channel</button>
    </Card>
  );
}

export function TryIt({ links }: { links: StreamerLinks }) {
  const run = useAction();
  const [text, setText] = useState("add a big flashing ChatSwarm sign");
  const send = () => run(() => api("POST", "/api/test-prompt", { text }), "Test prompt sent. Approve it in your queue.");

  return (
    <Card
      step={6}
      title="Try it"
      hint="Sends a free test prompt through the whole chain. Approve it in your queue and watch your AI and overlay."
    >
      <div className="copy">
        <input type="text" value={text} onChange={(e) => setText(e.target.value)} />
        <button className="primary" onClick={send} disabled={!text.trim()}>
          Send test prompt
        </button>
      </div>
      <a className="button" href={links.dock} target="_blank" rel="noreferrer">
        Open your queue
      </a>
    </Card>
  );
}

export function Stats() {
  const [stats, setStats] = useState<PromptStats | null>(null);

  useEffect(() => {
    api<PromptStats>("GET", "/api/stats").then(setStats, () => {});
  }, []);

  if (!stats) return null;

  return (
    <Card title="Stats" hint="Last 30 days, without test prompts.">
      <div className="grid" style={{ gridTemplateColumns: "repeat(3, 1fr)" }}>
        <Stat label="Prompts" value={stats.prompts} />
        <Stat label="Built" value={stats.built} />
        <Stat label="Skipped" value={stats.skipped} />
      </div>
      {stats.money.length > 0 && (
        <p className="hint" style={{ margin: "8px 0" }}>
          Through prompts: {stats.money.map(({ currency, amount }) => `${amount} ${currency}`).join(" · ")}
        </p>
      )}
      {stats.topViewers.length > 0 && (
        <p className="hint" style={{ margin: 0 }}>
          Top viewers: {stats.topViewers.map(({ viewer, prompts }) => `${viewer} (${prompts})`).join(", ")}
        </p>
      )}
    </Card>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <div style={{ fontSize: 24, fontWeight: 600 }}>{value}</div>
      <div className="muted">{label}</div>
    </div>
  );
}
