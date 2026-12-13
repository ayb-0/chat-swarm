import { useCallback, useEffect, useState } from "react";
import type { ServerFeatures, Streamer, StreamerLinks } from "@chatswarm/core";
import { api } from "../api";

export interface Dashboard {
  streamer: Streamer;
  links: StreamerLinks;
  features: ServerFeatures;
}

/** Loads everything the dashboard shows. Call `reload` after any change. */
export function useDashboard() {
  const [data, setData] = useState<Dashboard | null>(null);

  const reload = useCallback(async () => {
    const [me, features] = await Promise.all([
      api<{ streamer: Streamer; links: StreamerLinks }>("GET", "/api/me"),
      api<ServerFeatures>("GET", "/api/features"),
    ]);
    setData({ ...me, features });
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { data, reload, setLinks: (links: StreamerLinks) => setData((current) => current && { ...current, links }) };
}
