import type { CSSProperties } from "react";

/**
 * Invented tips around the headline. `x` is the distance from the logo in
 * halves of the screen, `y` in pixels: everything is placed from the logo,
 * because that is where every tip ends up.
 */
const TIPS: { viewer: string; amount: string; idea: string; x: number; y: number; turn: number }[] = [
  { viewer: "rainyday", amount: "$5", idea: "make it rain", x: -0.62, y: 20, turn: -4 },
  { viewer: "ThomasX72", amount: "€15", idea: "make the floor lava", x: 0.64, y: -10, turn: 3 },
  { viewer: "goldie", amount: "$10", idea: "a gold car with underglow", x: -0.74, y: 170, turn: 3 },
  { viewer: "juicer_99", amount: "500 bits", idea: "a boss as tall as the city", x: 0.77, y: 145, turn: -3 },
  { viewer: "kekw_enjoyer", amount: "1000 Kicks", idea: "music speeds up when you jump", x: -0.66, y: 325, turn: -2 },
  { viewer: "frogking", amount: "€5", idea: "frogs. everywhere", x: 0.66, y: 300, turn: 4 },
  { viewer: "dj_dan", amount: "$10", idea: "turn the city into a rave", x: -0.78, y: 480, turn: 4 },
  { viewer: "modcheck", amount: "$10", idea: "rubber chicken, 9999 damage", x: 0.76, y: 455, turn: -4 },
];

/** The logo with tips landing around it and getting pulled in, one after the other. Only decoration, so screen readers skip it. */
export function Swarm() {
  return (
    <div className="swarm" aria-hidden="true">
      {TIPS.map(({ viewer, amount, idea, x, y, turn }, i) => (
        <div
          key={viewer}
          className="swarm-tip"
          style={{ "--x": x, "--y": `${y}px`, "--turn": `${turn}deg`, "--i": i } as CSSProperties}
        >
          <span>{viewer}</span>
          <b>{amount}</b>
          <p>{idea}</p>
        </div>
      ))}
      <img className="swarm-logo" src="/logo.svg" alt="" width="176" height="176" />
    </div>
  );
}
