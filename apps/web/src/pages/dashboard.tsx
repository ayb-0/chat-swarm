import { createRoot } from "react-dom/client";
import { api } from "../api";
import {
  BlockedViewers,
  Channels,
  ConnectAI,
  DonationTools,
  ModeratorOnly,
  Moderators,
  Obs,
  PublicPage,
  Rules,
  Stats,
  Status,
  TryIt,
} from "../dashboard/sections";
import { useConnections, useDashboard } from "../dashboard/use-dashboard";
import { ThemeToggle } from "../theme";
import { ToastProvider } from "../toast";
import "../styles.css";

/** The streamer's setup page: six steps from login to a first test prompt. */
function DashboardPage() {
  const { data, reload, setLinks } = useDashboard();
  const connections = useConnections(data?.streamer.streaming ?? false);
  if (!data) return null;

  const logout = async () => {
    await api("POST", "/auth/logout");
    location.href = "/";
  };

  return (
    <main className="page">
      <header className="page-header">
        <h1>ChatSwarm · {data.streamer.displayName}</h1>
        <ThemeToggle />
        <button onClick={logout} title="Logs you out on every device">
          Log out
        </button>
      </header>
      {!data.streamer.streaming ? (
        <ModeratorOnly reload={reload} />
      ) : (
        <>
          <Status connections={connections} />
          <Channels data={data} reload={reload} />
          <DonationTools data={data} reload={reload} />
          <Rules data={data} reload={reload} />
          <ConnectAI links={data.links} connections={connections} />
          <Obs links={data.links} onReset={setLinks} />
          <TryIt links={data.links} />
          <PublicPage data={data} />
          <Moderators data={data} />
          <BlockedViewers />
          <Stats />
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
