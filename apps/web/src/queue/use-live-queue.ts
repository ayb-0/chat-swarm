import { useEffect, useState } from "react";
import type { Prompt } from "@chatswarm/core";

export interface LiveQueue {
  prompts: Prompt[];
  paused: boolean;
  connected: boolean;
}

type Message =
  | { type: "snapshot"; prompts: Prompt[]; paused: boolean }
  | { type: "prompt"; prompt: Prompt }
  | { type: "paused"; paused: boolean };

/** The streamer's queue, kept up to date over a WebSocket that reconnects by itself. */
export function useLiveQueue(key: string): LiveQueue {
  const [prompts, setPrompts] = useState(new Map<string, Prompt>());
  const [paused, setPaused] = useState(false);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    let socket: WebSocket;
    let retry: ReturnType<typeof setTimeout>;
    let closed = false;
    // A message every few minutes keeps idle connections, and hosts that sleep when idle, awake.
    const ping = setInterval(() => socket?.readyState === WebSocket.OPEN && socket.send("ping"), 240_000);

    const connect = () => {
      socket = new WebSocket(`${location.origin.replace("http", "ws")}/live?key=${encodeURIComponent(key)}`);
      socket.onopen = () => setConnected(true);
      socket.onclose = () => {
        setConnected(false);
        if (!closed) retry = setTimeout(connect, 2000);
      };
      socket.onmessage = (event) => {
        const message = JSON.parse(String(event.data)) as Message;
        if (message.type === "snapshot") {
          setPrompts(new Map(message.prompts.map((p) => [p.id, p])));
          setPaused(message.paused);
        }
        if (message.type === "prompt") setPrompts((current) => new Map(current).set(message.prompt.id, message.prompt));
        if (message.type === "paused") setPaused(message.paused);
      };
    };
    connect();

    return () => {
      closed = true;
      clearTimeout(retry);
      clearInterval(ping);
      socket.close();
    };
  }, [key]);

  return { prompts: [...prompts.values()].sort((a, b) => b.number - a.number), paused, connected };
}
