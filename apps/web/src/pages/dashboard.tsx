import { createRoot } from "react-dom/client";
import { api } from "../api";
import {
  BlockedViewers,
  ConnectAI,
  Connections,
  Links,
  ModeratorOnly,
  Moderators,
  Overview,
  Rules,
  Stats,
  TryIt,
} from "../dashboard/sections";
import { useConnections, useDashboard } from "../dashboard/use-dashboard";
import { ToastProvider } from "../toast";
import "../styles.css";

/** The streamer's page: what they need during a stream on top, everything else in plain sight below it. */
function DashboardPage() {
  const { data, reload, setLinks } = useDashboard();
  const connections = useConnections(data?.streamer.streaming ?? false);
  if (!data) return null;

  const logout = async () => {
    await api("POST", "/auth/logout");
    location.href = "/";
  };

  return (
    <main className="page app wide">
      <header className="page-header">
        <span className="brand">
          <a href="/" aria-label="ChatSwarm homepage" title="Homepage">
            <img src="/logo.svg" alt="" width={28} height={28} />
          </a>
          {data.streamer.displayName}
        </span>
        <button onClick={logout} title="Logs you out on every device">
          Log out
        </button>
      </header>
      {!data.streamer.streaming ? (
        <ModeratorOnly reload={reload} />
      ) : (
        <>
          <Overview data={data} connections={connections} />
          <div className="columns">
            <div>
              <Connections data={data} reload={reload} connections={connections} />
              <ConnectAI links={data.links} connections={connections} />
              <Stats />
            </div>
            <div>
              <Links data={data} onReset={setLinks} />
              <Rules data={data} reload={reload} />
              <TryIt />
              <Moderators data={data} />
              <BlockedViewers />
            </div>
          </div>
        </>
      )}
      <p className="muted">
        <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a>
      </p>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <ToastProvider>
    <DashboardPage />
  </ToastProvider>,
);
