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
import { AI_TOOLS, DEFAULT_START_MESSAGE, aiSetup, type AiTool } from "./ai-setup";
import { useAction } from "../toast";
import { Card, ConnectionRow, CopyField, StartMessage } from "./parts";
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
          Tips with <code>{streamer.settings.rules.keyword}</code> become ideas too. Their normal alerts keep working.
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
            <li>Click "Show secrets" and copy the Overlay token.</li>
            <li>Paste it here.</li>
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
  const aiSafety = data.features.aiSafety;

  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => (await api("PUT", "/api/settings", settings), reload()), "Saved");
  };

  return (
    <Card step={3} title="Rules" hint="The defaults are fine to start with.">
      <form onSubmit={save}>
        <label className="field">
          What are you building?
          <input
            type="text"
            maxLength={100}
            placeholder="a 2D coin game in the browser"
            style={{ display: "block", width: "100%", marginTop: 4 }}
            value={settings.game}
            onChange={(e) => setSettings({ ...settings, game: e.target.value })}
          />
          <span className="hint" style={{ display: "block", margin: "4px 0 0" }}>
            Viewers see this before they tip and your AI makes ideas fit it. Change it when you start something new.
          </span>
        </label>
        <label className="field">
          Keyword{" "}
          <input
            type="text"
            size={12}
            value={rules.keyword}
            onChange={(e) => setSettings({ ...settings, rules: { ...rules, keyword: e.target.value.trim() } })}
          />
        </label>
        <p className="hint">Price per idea. Smaller tips stay normal tips.</p>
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
            Mods can't approve more until the AI starts one.
          </span>
        </label>
        <label className="field">
          <input
            type="checkbox"
            checked={settings.chatBot}
            onChange={(e) => setSettings({ ...settings, chatBot: e.target.checked })}
          />{" "}
          Let the ChatSwarm bot post updates in your chat
        </label>
        <label className="field">
          <input
            type="checkbox"
            disabled={!aiSafety}
            checked={settings.autoApprove && aiSafety}
            onChange={(e) => setSettings({ ...settings, autoApprove: e.target.checked })}
          />{" "}
          Approve ideas by itself when the AI safety check finds nothing (not recommended)
          {!aiSafety && (
            <span className="hint" style={{ display: "block", margin: "4px 0 0" }}>
              Not available yet: every idea needs a mod.
            </span>
          )}
        </label>
        <button className="primary" type="submit">
          Save
        </button>
      </form>
    </Card>
  );
}

/** Kept in the browser: it is the streamer's own wording, and nothing on the server needs it. */
const START_MESSAGE_KEY = "chatswarm.startMessage";

export function ConnectAI({ links, connections }: { links: StreamerLinks; connections: ConnectionStatus[] | null }) {
  const ai = connections?.find((connection) => connection.id === "ai");
  const [tool, setTool] = useState<AiTool>(AI_TOOLS[0]);
  const [windows, setWindows] = useState(() => /windows/i.test(navigator.userAgent));
  const [start, setStartState] = useState(() => localStorage.getItem(START_MESSAGE_KEY) || DEFAULT_START_MESSAGE);
  const setStart = (text: string) => {
    setStartState(text);
    if (text === DEFAULT_START_MESSAGE) localStorage.removeItem(START_MESSAGE_KEY);
    else localStorage.setItem(START_MESSAGE_KEY, text);
  };
  const { about, steps } = aiSetup(tool, { mcp: links.mcp, start, windows });
  const editor = <StartMessage value={start} defaultValue={DEFAULT_START_MESSAGE} onChange={setStart} />;
  return (
    <Card step={4} title="Connect your AI" hint="Chat gets its own AI session next to yours. Pick the app you use:">
      <div className="tabs">
        {AI_TOOLS.map((name) => (
          <button key={name} className={name === tool ? "primary" : ""} onClick={() => setTool(name)}>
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
      {/* The Claude Code CLI command sends the message itself, so its editor goes above the command. */}
      {!steps.some((step) => step.startMessage) && (
        <>
          <p className="hint">Your start message:</p>
          {editor}
        </>
      )}
      {steps.map(({ text, copy, link, multiline, startMessage }, index) => (
        <div key={index}>
          <p className="hint">
            {steps.length > 1 && `${index + 1}. `}
            {text}
          </p>
          {link && (
            <a
              className="button primary"
              style={{ display: "inline-block", marginBottom: 8 }}
              href={link.href}
              {...(link.href.startsWith("https:") && { target: "_blank", rel: "noreferrer" })}
            >
              {link.label}
            </a>
          )}
          {startMessage ? editor : copy && <CopyField value={copy} multiline={multiline ?? false} />}
        </div>
      ))}
      <p className="hint">
        <b>While you stream:</b> keep two sessions open in your game's folder. One is yours and one is only for chat.
      </p>
      <ul className="hint">
        <li>Stop or restart your own session whenever you want. Chat's session keeps building.</li>
        <li>
          Need a break from chat? Click <b>Pause</b> in the queue or type <code>!pause</code> in your chat. New ideas wait until
          you resume.
        </li>
        <li>Commit your own work often so it doesn't mix with chat's.</li>
      </ul>
      {ai && (
        <div className="row" role="status">
          <span className="grow">
            {ai.state === "ok" ? "Your AI is connected." : "Waiting for your AI. This changes by itself once it starts."}
            {ai.state === "ok" && ai.detail && <span className="muted"> {ai.detail}</span>}
          </span>
          <span className={`state ${ai.state === "ok" ? "ok" : "connecting"}`}>
            {ai.state === "ok" ? "Connected" : "Waiting"}
          </span>
        </div>
      )}
      <p className="muted">Keep this private. Ideas come from strangers, so use a project without passwords or private files.</p>
    </Card>
  );
}

const STATE_TEXT: Record<ConnectionState, string> = { ok: "Working", connecting: "Connecting", error: "Problem", off: "Off" };

/** Live health of every connection, so a streamer sees what broke before chat does. */
export function Status({ connections }: { connections: ConnectionStatus[] | null }) {
  if (!connections) return null;
  return (
    <Card title="Status">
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

/** Viewers whose ideas are ignored. Their donations still count as normal donations. */
export function BlockedViewers() {
  const run = useAction();
  const [viewers, setViewers] = useState<string[] | null>(null);
  const load = () =>
    api<{ viewers: string[] }>("GET", "/api/blocked").then(
      (r) => setViewers(r.viewers),
      () => {},
    );

  useEffect(() => {
    void load();
  }, []);

  if (!viewers) return null;
  return (
    <Card
      title="Blocked viewers"
      hint="Their ideas are ignored. Their tips still reach you. Mods block with the Block button in the queue or !swarmblock 12 in chat."
    >
      {viewers.length === 0 && <p className="muted">Nobody is blocked.</p>}
      {viewers.map((viewer) => (
        <div key={viewer} className="row">
          <span className="grow">{viewer}</span>
          <button onClick={() => run(async () => (await api("DELETE", `/api/blocked/${encodeURIComponent(viewer)}`), load()))}>
            Unblock
          </button>
        </div>
      ))}
    </Card>
  );
}

/** The page viewers see when they ask the bot what !swarm is: one per platform, each linked in its own chat. */
export function PublicPage({ data }: { data: Dashboard }) {
  const { platforms } = data.streamer;
  if (platforms.length === 0) return null;
  return (
    <Card title="Your public page" hint="Shows viewers what's building and what's next. Put it in your panels.">
      {platforms.map(({ platform, login }) => {
        const url = `${location.origin}/${platform}/${login.toLowerCase()}`;
        return (
          <div key={platform}>
            <p className="hint">{PLATFORM_NAMES[platform]}</p>
            <div className="copy">
              <input type="text" readOnly value={url} />
              <a className="button" href={url} target="_blank" rel="noreferrer">
                Open
              </a>
            </div>
          </div>
        );
      })}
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
      <p className="hint">Alert: add a Browser Source in OBS with this link, size 1920×1080.</p>
      <CopyField value={links.overlay} />
      <p className="hint">Optional: a small "Now building / Up next" panel. Add it as a second Browser Source.</p>
      <CopyField value={`${links.overlay}&view=queue`} />
      <p className="hint">Your queue: in OBS go to Docks › Custom Browser Docks and add this link. Keep it to yourself.</p>
      <CopyField value={links.dock} />
      <button onClick={reset}>Reset all links</button> <span className="muted">Only if a link leaked.</span>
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
          Your mods log in at <a href="/mod">{location.host}/mod</a>. Twitch mods are added by themselves. Kick mods show up after
          they chat once. You can also add someone here.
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
  const send = () => run(() => api("POST", "/api/test-prompt", { text }), "Test idea sent. Approve it in your queue.");

  return (
    <Card step={6} title="Try it" hint="Sends a free test idea. Approve it in your queue, then watch your AI and your alert.">
      <div className="copy">
        <input type="text" value={text} onChange={(e) => setText(e.target.value)} />
        <button className="primary" onClick={send} disabled={!text.trim()}>
          Send test idea
        </button>
      </div>
      <a className="button" href={links.dock} target="_blank" rel="noreferrer">
        Open your queue
      </a>
      <p className="hint" style={{ marginTop: 16 }}>
        Practice with your mods before going live: 10 fake ideas arrive over 30 seconds. Some are meant to be skipped.
      </p>
      <button onClick={() => run(() => api("POST", "/api/rehearsal"), "Rehearsal started. Watch your queue.")}>
        Rehearse a busy chat
      </button>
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
    <Card title="Stats" hint="Last 30 days, without test ideas.">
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
