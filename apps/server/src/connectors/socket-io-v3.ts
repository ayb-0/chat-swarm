/**
 * A client for old socket.io servers (Engine.IO protocol v3), as run by
 * Streamlabs and StreamElements' realtime API. The client library for that
 * version has known vulnerabilities, and the part we need is small, so it is
 * spoken here directly over a WebSocket:
 *
 *   server "0{...}"            open, with the ping interval
 *   server "40"                connected; only now does the server accept events
 *   server "44..."             refused, e.g. a wrong token; the server leaves the socket open
 *   client "2" / server "3"    ping / pong to keep the connection alive
 *   "42[name, data]"           an event, in either direction
 */
export interface SocketIoHandlers {
  /** The connection is ready; `emit` sends an event to the server. */
  opened(emit: (name: string, data: unknown) => void): void;
  event(name: string, data: unknown): void;
  /** The server does not accept this connection, e.g. because of a wrong token. `closed` follows. */
  refused(): void;
  closed(): void;
  /** A packet that could not be read or handled. It is skipped; the connection stays open. */
  invalid(error: unknown): void;
}

/** `url` is the server's origin, e.g. wss://sockets.streamlabs.com, plus optional query parameters. */
export function openSocketIoV3(url: string, handlers: SocketIoHandlers): { close(): void } {
  const target = new URL(url);
  target.pathname = "/socket.io/";
  target.searchParams.set("EIO", "3");
  target.searchParams.set("transport", "websocket");

  const socket = new WebSocket(target);
  let pinger: NodeJS.Timeout | undefined;
  const emit = (name: string, data: unknown) => socket.send(`42${JSON.stringify([name, data])}`);

  socket.addEventListener("message", (message) => {
    // A throw inside a socket listener would crash the whole server.
    try {
      handle(String(message.data));
    } catch (error) {
      handlers.invalid(error);
    }
  });
  const handle = (packet: string) => {
    if (packet.startsWith("0")) {
      const { pingInterval } = JSON.parse(packet.slice(1)) as { pingInterval: number };
      pinger = setInterval(() => socket.send("2"), pingInterval);
    } else if (packet === "40") {
      handlers.opened(emit);
    } else if (packet.startsWith("44")) {
      handlers.refused();
      socket.close();
    } else if (packet.startsWith("42")) {
      const [name, data] = JSON.parse(packet.slice(2)) as [string, unknown];
      handlers.event(name, data);
    }
  };
  socket.addEventListener("close", () => {
    clearInterval(pinger);
    handlers.closed();
  });
  return socket;
}
