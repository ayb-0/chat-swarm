/**
 * One stream chat the bot can read and write. Each implementation hides one
 * platform's chat protocol, so the bot itself works the same everywhere.
 */
export interface ChatChannel {
  readonly name: string;
  connect(onMessage: (message: ChatMessage) => void): Promise<void>;
  say(text: string): Promise<void>;
  disconnect(): Promise<void>;
}

export interface ChatMessage {
  /** Display name. */
  user: string;
  /** The platform's account id and login, to recognise moderators and the bot itself. */
  sender: { id: string; login: string };
  /** Moderators and the broadcaster. */
  isModerator: boolean;
  text: string;
}
