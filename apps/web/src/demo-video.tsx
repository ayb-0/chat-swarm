import { useEffect, useRef, useState } from "react";

/** Below this width the wide clip's chat is too small to read, so phones get a vertical cut. */
const PHONE = "(max-width: 600px)";
const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

/**
 * The demo clip, as part of the page rather than a player: it plays muted and
 * loops while it is on screen, and downloads nothing before that. Visitors can
 * turn on the sound, which starts the story over, and click to pause. People
 * who asked for less motion get a still picture until they press play.
 */
export function DemoVideo({ label }: { label: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const [tall] = useState(() => matchMedia(PHONE).matches);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  /** Set by the visitor's own pause, so scrolling back does not start it again. */
  const stopped = useRef(matchMedia(REDUCED_MOTION).matches);
  const file = tall ? "/demo-tall" : "/demo";

  // A browser may refuse to play (battery or data saver). The play button is still there then.
  const play = () => void video.current?.play().catch(() => {});

  useEffect(() => {
    const element = video.current!;
    // React sets `muted` too late for browsers that only autoplay silent videos.
    element.muted = true;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry!.isIntersecting) element.pause();
        else if (!stopped.current) play();
      },
      { threshold: 0.25 },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const toggle = () => {
    stopped.current = playing;
    if (playing) video.current?.pause();
    else play();
  };

  const toggleSound = () => {
    const element = video.current!;
    element.muted = !muted;
    setMuted(!muted);
    if (muted) {
      element.currentTime = 0;
      stopped.current = false;
      play();
    }
  };

  return (
    <div className={tall ? "demo tall" : "demo"}>
      <video
        ref={video}
        src={`${file}.mp4`}
        poster={`${file}.jpg`}
        preload="none"
        loop
        playsInline
        aria-label={label}
        onClick={toggle}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
      />
      <div className="demo-buttons">
        <button className={playing ? "quiet" : ""} onClick={toggle} aria-label={playing ? "Pause the demo" : "Play the demo"}>
          <Icon path={playing ? "M7 5h4v14H7zM13 5h4v14h-4z" : "M8 5v14l11-7z"} />
        </button>
        <button onClick={toggleSound} aria-label={muted ? "Turn sound on" : "Turn sound off"}>
          <Icon path={muted ? MUTED : SOUND} />
        </button>
      </div>
    </div>
  );
}

const SPEAKER = "M4 9v6h4l5 5V4L8 9z";
const SOUND = `${SPEAKER}M16 8.5a5 5 0 0 1 0 7l1.2 1.2a6.7 6.7 0 0 0 0-9.4z`;
const MUTED = `${SPEAKER}M15.5 9.7l1.2-1.2 2.3 2.3 2.3-2.3 1.2 1.2-2.3 2.3 2.3 2.3-1.2 1.2-2.3-2.3-2.3 2.3-1.2-1.2 2.3-2.3z`;

function Icon({ path }: { path: string }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
      <path d={path} />
    </svg>
  );
}
