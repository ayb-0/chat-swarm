import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * One idea from chat to the game, told with the real screens: what chat
 * types, the card mods see, the alert, the AI at work and an undo. The
 * screens are pictures of the product, not controls.
 */
export function Story() {
  return (
    <div className="story">
      <Scene title="Viewers tip with !swarm" text="With bits, Kicks, StreamElements or Streamlabs. The idea goes in the message.">
        <div className="chat">
          <p className="faded">
            <b style={{ color: "#ffc857" }}>lil_lag</b> ok hes cooking
          </p>
          <p className="faded">
            <b style={{ color: "#5ccfff" }}>tacoman</b> it needs weather
          </p>
          <p className="lit">
            <b style={{ color: "#ff7ab8" }}>rainyday</b>{" "}
            <span>
              <em>!swarm</em> make it rain
            </span>{" "}
            <strong>$5</strong>
          </p>
        </div>
      </Scene>

      <Scene title="Mods approve." text="From the queue or from chat. Nothing reaches your AI without a yes.">
        <div className="queue-card">
          <small>
            #1 · rainyday · 5 USD · <span className="queue-status" />
          </small>
          <p>make it rain</p>
          <div className="queue-buttons">
            <span className="approve">Approve</span>
            <span>Skip</span>
            <span className="block">Skip & block</span>
          </div>
          <svg className="pointer" viewBox="0 0 24 24" width="34" height="34">
            <path
              d="M4 2l15 11.2-6.6.9 3.8 7-3 1.6-3.7-7.1L4 20.2Z"
              fill="#fff"
              stroke="#111"
              strokeWidth="1.3"
              strokeLinejoin="round"
            />
          </svg>
        </div>
      </Scene>

      <Scene title="Your AI builds it." text="Claude Code or Codex works in your project. You keep streaming.">
        <div className="builder">
          <div className="builder-idea">
            <small>Viewer idea #1 from rainyday</small>make it rain
          </div>
          <code>+ uniform float uWet; // rain on the road</code>
          <code>+ float puddle = uWet * smoothstep(road);</code>
          <code>+ col += uRain * drop * streak(uv, uTime);</code>
          <p>✓ Committed: chatswarm #1</p>
        </div>
      </Scene>

      <Scene title="Everyone sees it." text="Each approved idea gets an alert on stream with the viewer's name.">
        <div className="alert-preview">
          <div className="alert-preview-inner">
            <div className="alert-preview-title">
              rainyday joined the swarm <span>$5</span>
            </div>
            <div className="alert-preview-idea">make it rain</div>
            <div className="alert-preview-label">
              <img src="/logo.svg" alt="" width={28} height={28} />
              ChatSwarm
            </div>
          </div>
        </div>
      </Scene>

      <Scene
        wide
        title="Bad idea? Undo it."
        text="Every idea is its own commit, so taking one out leaves the rest of your game alone."
      >
        <div className="chat">
          <p>
            <b style={{ color: "#ffc857" }}>a_mod</b> <em>!undo 42</em>
          </p>
          <p className="answer">
            <b style={{ color: "#8ce99a" }}>ChatSwarmBot</b> #42 was taken back out of the game.
          </p>
        </div>
      </Scene>
    </div>
  );
}

/** A tile with a big line and a screen. The screen plays its little animation once, when it scrolls into view. */
function Scene({ title, text, wide = false, children }: { title: string; text: string; wide?: boolean; children: ReactNode }) {
  const tile = useRef<HTMLElement>(null);
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => entry!.isIntersecting && setSeen(true), { threshold: 0.45 });
    observer.observe(tile.current!);
    return () => observer.disconnect();
  }, []);

  return (
    <section ref={tile} className={`scene${wide ? " wide" : ""}${seen ? " seen" : ""}`}>
      <div>
        <h3>{title}</h3>
        <p className="scene-text">{text}</p>
      </div>
      <div className="screen" aria-hidden="true">
        {children}
      </div>
    </section>
  );
}
