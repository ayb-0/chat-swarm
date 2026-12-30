import { useCallback, useEffect, useState } from "react";
import type { ConnectionStatus, ServerFeatures, Streamer, StreamerLinks } from "@chatswarm/core";
import { api } from "../api";

export interface Dashboard {
  streamer: Streamer;
  links: StreamerLinks;
  features: ServerFeatures;
  /** The server checks ideas with AI. Without it, auto-approve is off and only the built-in rules run. */
  aiSafety: boolean;
}

/** Loads everything the dashboard shows. Call `reload` after any change. */
export function useDashboard() {
  const [data, setData] = useState<Dashboard | null>(null);

  const reload = useCallback(async () => {
    const [me, features] = await Promise.all([
      api<Omit<Dashboard, "features">>("GET", "/api/me"),
      api<ServerFeatures>("GET", "/api/features"),
    ]);
    setData({ ...me, features });
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { data, reload, setLinks: (links: StreamerLinks) => setData((current) => current && { ...current, links }) };
}

const STATUS_REFRESH_MS = 5000;

/** How every connection is doing, kept fresh. Null until known, and for accounts without a swarm (`enabled` false). */
export function useConnections(enabled: boolean): ConnectionStatus[] | null {
  const [connections, setConnections] = useState<ConnectionStatus[] | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    const load = () =>
      api<{ connections: ConnectionStatus[] }>("GET", "/api/status").then(
        (r) => !stopped && setConnections(r.connections),
        () => {},
      );
    void load();
    const timer = setInterval(load, STATUS_REFRESH_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [enabled]);

  return connections;
}
