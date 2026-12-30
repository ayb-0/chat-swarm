import { Fragment, useEffect, useState, type FormEvent } from "react";
import type {
  ConnectionStatus,
  DonationTool,
  Moderator,
  Platform,
  PromptStats,
  StreamerLinks,
  StreamerSettings,
} from "@chatswarm/core";
import { api } from "../api";
import { useAction } from "../toast";
import { AI_TOOLS, DEFAULT_START_MESSAGE, aiSetup, type AiTool } from "./ai-setup";
import { Card, ConnectionRow, CopyButton, Row } from "./parts";
import type { Dashboard } from "./use-dashboard";

interface SectionProps {
  data: Dashboard;
  reload: () => Promise<void>;
}

const PLATFORM_NAMES: Record<Platform, string> = { twitch: "Twitch", youtube: "YouTube", kick: "Kick" };
const TOOL_NAMES: Record<DonationTool, string> = { streamlabs: "Streamlabs", streamelements: "StreamElements" };
const CURRENCIES = ["USD", "EUR", "GBP", "BITS", "KICKS"];

/**
 * The top of the dashboard: can I go live, and the two things needed during a
 * stream. Problems are spelled out here, so a streamer sees what broke before chat does.
 */
export function Overview({ data, connections }: { data: Dashboard; connections: ConnectionStatus[] | null }) {
  const problems = connections?.filter((c) => c.state === "error") ?? [];
  const aiReady = connections?.some((c) => c.id === "ai" && c.state === "ok");
  const headline = () => {
    if (data.streamer.platforms.length === 0) return "Connect your channel to start";
    if (problems.length > 0) return problems.length === 1 ? "One thing needs fixing" : `${problems.length} things need fixing`;
    // Unknown for a moment while the page loads; no headline is better than a wrong one.
    if (!connections) return "\u00a0";
    return aiReady ? "Ready to stream" : null;
  };
  const title = headline();
  return (
    <section className="overview">
      {title && <h1>{title}</h1>}
      <div className="overview-actions">
        {/* Opens through the login, not links.dock: that URL holds a key, and this gets clicked live on stream. */}
        <a className="button primary" href={`/mod?channel=${data.streamer.id}`} target="_blank" rel="noreferrer">
          Open queue
        </a>
        <CopyButton text={`${location.origin}/mod`} label="Copy link for mods" copied="Copied. Send it to your mods." />
      </div>
      {problems.map((c) => (
        <p key={c.id} className="problem">
          <b>{c.label}:</b> {c.detail}
        </p>
      ))}
    </section>
  );
}

/** Where ideas come from: the streamer's channels and their tip service. */
export function Connections({ data, reload, connections }: SectionProps & { connections: ConnectionStatus[] | null }) {
  const run = useAction();
  const { streamer, features } = data;
  /** The tool whose token is being pasted. */
  const [pasting, setPasting] = useState<DonationTool | null>(null);
  const live = (id: string) => connections?.find((c) => c.id === id);

  const disconnect = (name: string, path: string) =>
    confirm(`Disconnect ${name}?`) && run(async () => (await api("DELETE", path), reload()));
  const saveToken = (tool: DonationTool, token: string) =>
    run(async () => {
      await api("PUT", `/api/tools/${tool}`, { token });
      setPasting(null);
      await reload();
    }, `${TOOL_NAMES[tool]} token saved`);

  const platforms = (Object.keys(PLATFORM_NAMES) as Platform[]).filter((p) => features.logins[p]);
  const tools = Object.keys(TOOL_NAMES) as DonationTool[];
  // Bots on the platforms this streamer connected. Twitch and Kick may use the same name.
  const bots = [...new Set(streamer.platforms.flatMap(({ platform }) => features.bots[platform]?.toLowerCase() ?? []))];

  return (
    <Card title="Connections">
      {platforms.map((platform) => {
        const name = PLATFORM_NAMES[platform];
        const account = streamer.platforms.find((p) => p.platform === platform);
        return (
          <ConnectionRow
            key={platform}
            name={name}
            account={account?.displayName}
            live={live(platform)}
            action={
              account ? (
                <button onClick={() => disconnect(name, `/api/platforms/${platform}`)}>Disconnect</button>
              ) : (
                <a className="button primary" href={`/auth/${platform}`}>
                  Connect
                </a>
              )
            }
          />
        );
      })}
      {tools.map((id) => {
        const name = TOOL_NAMES[id];
        const connected = streamer.donationTools.includes(id);
        return (
          <Fragment key={id}>
            <ConnectionRow
              name={name}
              account={connected ? "Tips become ideas too" : undefined}
              live={live(id)}
              action={
                connected ? (
                  <button onClick={() => disconnect(name, `/api/tools/${id}`)}>Disconnect</button>
                ) : features.toolLogins[id] ? (
                  <a className="button" href={`/auth/${id}`}>
                    Connect
                  </a>
                ) : (
                  <button onClick={() => setPasting(pasting === id ? null : id)}>Connect</button>
                )
              }
            />
            {pasting === id && <PasteToken tool={id} onSave={(token) => saveToken(id, token)} />}
          </Fragment>
        );
      })}
      {bots.length > 0 && streamer.settings.chatBot && (
        <p className="hint">
          Type{" "}
          {bots.map((bot) => (
            <code key={bot}>/mod {bot}</code>
          ))}{" "}
          in your chat once, so our bot isn't slowed down.
        </p>
      )}
    </Card>
  );
}

/** Where a streamer finds the token to paste, for tools without a login. */
const TOKEN_HELP: Record<DonationTool, { page: string; url: string; steps: string[]; token: string }> = {
  streamlabs: {
    page: "Streamlabs API settings",
    url: "https://streamlabs.com/dashboard#/settings/api-settings",
    steps: ["Click API Tokens on that page.", "Copy your Socket API Token. It's the second one.", "Paste it here."],
    token: "Socket API Token",
  },
  streamelements: {
    page: "StreamElements channels page",
    url: "https://streamelements.com/dashboard/account/channels",
    steps: ['Click "Show secrets" on that page.', "Copy the Overlay token.", "Paste it here."],
    token: "Overlay token",
  },
};

/** The field hides what is pasted: streamers may do this while they are live. */
function PasteToken({ tool, onSave }: { tool: DonationTool; onSave: (token: string) => void }) {
  const [token, setToken] = useState("");
  const help = TOKEN_HELP[tool];
  return (
    <>
      <ol className="hint">
        <li>
          Open your{" "}
          <a href={help.url} target="_blank" rel="noreferrer">
            {help.page}
          </a>
          .
        </li>
        {help.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <div className="inline">
        <input
          type="password"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder={help.token}
          aria-label={help.token}
        />
        <button className="primary" onClick={() => onSave(token)} disabled={token.trim().length < 20}>
          Save
        </button>
      </div>
    </>
  );
}

/** Kept in the browser: they are the streamer's own choices, and nothing on the server needs them. */
const START_MESSAGE_KEY = "chatswarm.startMessage";
const AI_TOOL_KEY = "chatswarm.aiTool";

export function ConnectAI({ links, connections }: { links: StreamerLinks; connections: ConnectionStatus[] | null }) {
  const ai = connections?.find((connection) => connection.id === "ai");
  const [tool, setToolState] = useState<AiTool>(
    () => AI_TOOLS.find((name) => name === localStorage.getItem(AI_TOOL_KEY)) ?? AI_TOOLS[0],
  );
  const [windows, setWindows] = useState(() => /windows/i.test(navigator.userAgent));
  const [start, setStartState] = useState(() => localStorage.getItem(START_MESSAGE_KEY) || DEFAULT_START_MESSAGE);
  const setTool = (name: AiTool) => {
    setToolState(name);
    localStorage.setItem(AI_TOOL_KEY, name);
  };
  const setStart = (text: string) => {
    setStartState(text);
    if (text === DEFAULT_START_MESSAGE) localStorage.removeItem(START_MESSAGE_KEY);
    else localStorage.setItem(START_MESSAGE_KEY, text);
  };
  const { about, steps } = aiSetup(tool, { mcp: links.mcp, start, windows });

  return (
    <Card
      title="Chat's AI"
      hint={
        ai && (
          <span className={`state ${ai.state === "ok" ? "ok" : "connecting"}`}>
            {ai.state === "ok" ? "Connected" : "Waiting for it to start"}
          </span>
        )
      }
    >
      <div className="tabs" role="group" aria-label="The app you use">
        {AI_TOOLS.map((name) => (
          <button key={name} aria-pressed={name === tool} onClick={() => setTool(name)}>
            {name}
          </button>
        ))}
      </div>
      <p className="hint">
        {about}
        {tool === "Claude Code CLI" && (
          <>
            {" "}
            <button className="link" onClick={() => setWindows(!windows)}>
              {windows ? "I'm on Mac or Linux" : "I'm on Windows"}
            </button>
          </>
        )}
      </p>
      <ol className="steps">
        {steps.map(({ when, text, copy, copyLabel, byHand, link, startMessage }, index) => (
          <li key={index}>
            <span className="when">{when}</span>
            <p>{text}</p>
            {(link || copy) && (
              <div className="buttons">
                {link && (
                  <a
                    className={startMessage ? "button" : "button primary"}
                    href={link.href}
                    {...(link.href.startsWith("https:") && { target: "_blank", rel: "noreferrer" })}
                  >
                    {link.label}
                  </a>
                )}
                {copy && (
                  <CopyButton
                    text={copy}
                    label={startMessage ? "Copy start message" : (copyLabel ?? "Copy")}
                    className={startMessage || !link ? "primary" : ""}
                  />
                )}
              </div>
            )}
            {byHand && <p className="hint">{byHand}</p>}
          </li>
        ))}
      </ol>
      <label className="field">
        Start message
        <textarea rows={4} value={start} onChange={(e) => setStart(e.target.value)} />
      </label>
      {start !== DEFAULT_START_MESSAGE && <button onClick={() => setStart(DEFAULT_START_MESSAGE)}>Reset to default</button>}
      <ul className="hint">
        <li>Keep your own AI session next to this one. Stopping yours doesn't stop chat's.</li>
        <li>Commit your own work often so it doesn't mix with chat's.</li>
        <li>Ideas come from strangers, so use a project without passwords or private files.</li>
      </ul>
    </Card>
  );
}

/** Every link a streamer hands out or adds to OBS. */
export function Links({ data, onReset }: { data: Dashboard; onReset: (links: StreamerLinks) => void }) {
  const run = useAction();
  const { links, streamer } = data;
  const reset = () =>
    confirm("Reset your links? Your AI and OBS need the new ones after.") &&
    run(async () => onReset((await api<{ links: StreamerLinks }>("POST", "/api/keys/reset")).links), "New links created");

  return (
    <Card title="Links">
      <Row name="OBS alert" hint="Browser Source, 1920×1080">
        <CopyButton text={links.overlay} />
      </Row>
      <Row name="OBS up next panel" hint="Second Browser Source, optional">
        <CopyButton text={`${links.overlay}&view=queue`} />
      </Row>
      <Row name="Queue inside OBS" hint="Docks › Custom Browser Docks. Only for you.">
        <CopyButton text={links.dock} />
      </Row>
      {streamer.platforms.map(({ platform, login }) => (
        <Row key={platform} name={`${PLATFORM_NAMES[platform]} page for viewers`} hint="For your panels">
          <CopyButton text={`${location.origin}/${platform}/${login.toLowerCase()}`} />
        </Row>
      ))}
      <Row name="Leaked a link?" hint="Makes new OBS, queue and AI links">
        <button onClick={reset}>Reset</button>
      </Row>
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
    <Card title="Price and rules">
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
        <p className="field">Lowest tip for an idea</p>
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
          Most ideas waiting for the AI{" "}
          <input
            type="number"
            min={1}
            max={50}
            style={{ width: 70 }}
            value={settings.queueLimit}
            onChange={(e) => setSettings({ ...settings, queueLimit: Math.max(1, Number(e.target.value) || 1) })}
          />
        </label>
        <label className="field">
          <input
            type="checkbox"
            checked={settings.chatBot}
            onChange={(e) => setSettings({ ...settings, chatBot: e.target.checked })}
          />{" "}
          Post updates in chat
        </label>
        {/* Only when the server has the AI check: without it, every idea needs a mod anyway. */}
        {data.features.aiSafety && (
          <label className="field">
            <input
              type="checkbox"
              checked={settings.autoApprove}
              onChange={(e) => setSettings({ ...settings, autoApprove: e.target.checked })}
            />{" "}
            Approve safe ideas without a mod (not recommended)
          </label>
        )}
        <button className="primary" type="submit">
          Save
        </button>
      </form>
    </Card>
  );
}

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
    <Card title="Mods" hint="Twitch mods are added by themselves. Kick mods after they chat once.">
      {mods.map((mod) => (
        <Row key={`${mod.platform}:${mod.login}`} name={mod.login} hint={PLATFORM_NAMES[mod.platform]}>
          <button onClick={() => void change("DELETE", mod)}>Remove</button>
        </Row>
      ))}
      <form onSubmit={add} className="inline">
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

/** Viewers whose ideas are ignored; their tips still arrive. Blocking happens in the queue, so this only shows once there is someone to unblock. */
export function BlockedViewers() {
  const run = useAction();
  const [viewers, setViewers] = useState<string[]>([]);
  const load = () =>
    api<{ viewers: string[] }>("GET", "/api/blocked").then(
      (r) => setViewers(r.viewers),
      () => {},
    );

  useEffect(() => {
    void load();
  }, []);

  if (viewers.length === 0) return null;
  return (
    <Card title="Blocked viewers">
      {viewers.map((viewer) => (
        <Row key={viewer} name={viewer}>
          <button onClick={() => run(async () => (await api("DELETE", `/api/blocked/${encodeURIComponent(viewer)}`), load()))}>
            Unblock
          </button>
        </Row>
      ))}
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

export function TryIt() {
  const run = useAction();
  const [text, setText] = useState("add a big flashing ChatSwarm sign");
  const send = () => run(() => api("POST", "/api/test-prompt", { text }), "Test idea sent. Approve it in your queue.");

  return (
    <Card title="Try it for free">
      <div className="inline">
        <input type="text" value={text} onChange={(e) => setText(e.target.value)} aria-label="Test idea" />
        <button className="primary" onClick={send} disabled={!text.trim()}>
          Send
        </button>
      </div>
      <Row name="Practice with your mods" hint="10 fake ideas in 30 seconds">
        <button onClick={() => run(() => api("POST", "/api/rehearsal"), "Practice started. Watch your queue.")}>Start</button>
      </Row>
    </Card>
  );
}

export function Stats() {
  const [stats, setStats] = useState<PromptStats | null>(null);

  useEffect(() => {
    api<PromptStats>("GET", "/api/stats").then(setStats, () => {});
  }, []);

  // All zeros say nothing to someone who just started.
  if (!stats?.prompts) return null;

  return (
    <Card title="Last 30 days">
      <div className="grid" style={{ gridTemplateColumns: "repeat(3, 1fr)" }}>
        <Stat label="Ideas" value={stats.prompts} />
        <Stat label="Built" value={stats.built} />
        <Stat label="Skipped" value={stats.skipped} />
      </div>
      {stats.money.length > 0 && (
        <p className="hint" style={{ margin: "8px 0" }}>
          From ideas: {stats.money.map(({ currency, amount }) => `${amount} ${currency}`).join(" · ")}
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
