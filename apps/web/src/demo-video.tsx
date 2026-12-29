import { useEffect, useRef, useState } from "react";

/** Below this width the wide clip's chat is too small to read, so phones get a vertical cut. */
const PHONE = "(max-width: 600px)";

/**
 * The demo clip: a poster with one big play button, then the clip with its
 * controls below the picture. The browser's own controls would cover the
 * captions. Nothing is downloaded before someone presses play.
 */
export function DemoVideo({ label }: { label: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const [tall] = useState(() => matchMedia(PHONE).matches);
  const [started, setStarted] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [progress, setProgress] = useState(0);
  const file = tall ? "/demo-tall" : "/demo";

  const toggle = () => {
    const { current } = video;
    if (!current) return;
    setStarted(true);
    // A refused play (some browsers' data saver) just leaves the button up.
    if (current.paused) void current.play().catch(() => {});
    else current.pause();
  };

  const seek = (share: number) => {
    const { current } = video;
    if (!current?.duration) return;
    current.currentTime = share * current.duration;
    setProgress(share);
  };

  const fullscreen = () => {
    // iPhones only offer full screen through their own method on the video.
    const element = video.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    if (element?.requestFullscreen) void element.requestFullscreen().catch(() => {});
    else element?.webkitEnterFullscreen?.();
  };

  // timeupdate fires only about four times a second; this keeps the bar smooth.
  useEffect(() => {
    if (!playing) return;
    let frame = requestAnimationFrame(function update() {
      const { current } = video;
      if (current?.duration) setProgress(current.currentTime / current.duration);
      frame = requestAnimationFrame(update);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  return (
    <div className={tall ? "demo tall" : "demo"}>
      <div className="demo-picture">
        <video
          ref={video}
          src={`${file}.mp4`}
          poster={`${file}.jpg`}
          preload="none"
          playsInline
          muted={muted}
          aria-label={label}
          onClick={toggle}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setProgress(1)}
        />
        {!playing && (
          <button className="demo-play" onClick={toggle} aria-label={started ? "Play" : "Play the demo"}>
            <svg viewBox="0 0 24 24" width="38" height="38" aria-hidden="true">
              <path d="M8 5v14l11-7z" fill="currentColor" />
            </svg>
          </button>
        )}
      </div>
      {started && (
        <div className="demo-controls">
          <button onClick={toggle}>{playing ? "Pause" : "Play"}</button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.001}
            value={progress}
            aria-label="Position in the clip"
            onChange={(event) => seek(Number(event.target.value))}
          />
          <button onClick={() => setMuted(!muted)}>{muted ? "Unmute" : "Mute"}</button>
          <button onClick={fullscreen}>Full screen</button>
        </div>
      )}
    </div>
  );
}
