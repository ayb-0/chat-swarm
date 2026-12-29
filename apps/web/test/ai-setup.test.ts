import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { AI_TOOLS, DEFAULT_START_MESSAGE } from "../src/dashboard/ai-setup.js";

// A realistic link, with quote characters in the key to test the shell quoting.
const MCP = "https://chatswarm.app/mcp?key=abc'1\"2";
const START = "You are the ChatSwarm builder";

/**
 * Runs a one-paste setup command for real, in a throwaway home folder, with a
 * fake `claude` first on PATH that records its arguments instead of starting.
 */
function runSetup(shell: "powershell" | "sh", command: string) {
  const dir = mkdtempSync(join(tmpdir(), "chatswarm setup "));
  const record = join(dir, "args.json");
  writeFileSync(
    join(dir, "fake-claude.cjs"),
    `require("fs").writeFileSync(${JSON.stringify(record)}, JSON.stringify(process.argv.slice(2)));`,
  );
  writeFileSync(join(dir, "claude.cmd"), `@node "%~dp0fake-claude.cjs" %*\r\n`);
  writeFileSync(join(dir, "claude"), `#!/bin/sh\nexec node "$(dirname "$0")/fake-claude.cjs" "$@"\n`);
  chmodSync(join(dir, "claude"), 0o755);
  const home = join(dir, "home");
  const sep = process.platform === "win32" ? ";" : ":";
  const env = { ...process.env, HOME: home, USERPROFILE: home, PATH: dir + sep + process.env.PATH };
  if (shell === "powershell") {
    writeFileSync(join(dir, "paste.ps1"), command);
    execFileSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", `. '${join(dir, "paste.ps1")}'`], { env });
  } else {
    execFileSync("sh", ["-c", command], { env });
  }
  const args = JSON.parse(readFileSync(record, "utf8")) as string[];
  const file = (flag: string) => JSON.parse(readFileSync(args[args.indexOf(flag) + 1]!, "utf8"));
  return { dir, args, settings: file("--settings"), mcp: file("--mcp-config") };
}

/** Whether this machine has the shell, so each command is tested where it can run. */
const has = (shell: "powershell" | "sh") =>
  spawnSync(shell, shell === "sh" ? ["-c", "exit 0"] : ["-NoProfile", "-Command", "exit 0"]).status === 0;

describe("Claude Code one-paste setup", () => {
  let dir = "";
  afterEach(() => dir && rmSync(dir, { recursive: true, force: true }));

  for (const [tool, shell] of [
    ["Terminal · Windows", "powershell"],
    ["Terminal · Mac/Linux", "sh"],
  ] as const) {
    describe(tool, () => {
      const command = AI_TOOLS[tool](MCP, DEFAULT_START_MESSAGE)[0]!.copy;

      it("ends with the start message, after a flag that takes one value", () => {
        // --mcp-config takes several files, so the message must not follow it.
        expect(command).toMatch(/--mcp-config "[^"]+" -n chatswarm '[^']+'$/);
      });

      it.skipIf(!has(shell))("writes both files and starts claude with them", () => {
        const run = runSetup(shell, command);
        dir = run.dir;
        expect(run.args.at(-1)).toMatch(new RegExp(`^${START}`));
        expect(run.settings.permissions.deny).toContain("WebFetch");
        // Every idea ends in a commit; asking for it, or for anything else, would stall the stream.
        expect(run.settings.permissions.defaultMode).toBe("dontAsk");
        expect(run.settings.permissions.allow).toEqual(expect.arrayContaining(["Bash(git commit *)", "PowerShell(git commit *)"]));
        expect(run.mcp.mcpServers.chatswarm).toEqual({
          type: "http",
          url: "https://chatswarm.app/mcp",
          headers: { Authorization: "Bearer abc'1\"2" },
        });
      });

      it.skipIf(!has(shell))("passes a streamer's own start message through intact", () => {
        const own = "Go wild, it's xqc's stream.\nNo \"boring\" ideas.";
        const run = runSetup(shell, AI_TOOLS[tool](MCP, own)[0]!.copy);
        dir = run.dir;
        // One line; Windows turns double quotes into single ones because PowerShell 5.1 would drop them.
        const expected = shell === "powershell" ? "Go wild, it's xqc's stream. No 'boring' ideas." : 'Go wild, it\'s xqc\'s stream. No "boring" ideas.';
        expect(run.args.at(-1)).toBe(expected);
      });
    });
  }
});

describe("App setup without a terminal", () => {
  it("gives Claude and Codex the full link, key included, and the start message", () => {
    const { link: button } = AI_TOOLS.Claude(MCP, "")[0]!;
    expect(new URL(button!.href).searchParams.get("connectorUrl")).toBe(MCP);
    for (const tool of ["Claude", "Codex app"] as const) {
      const [link, start] = AI_TOOLS[tool](MCP, "my own message");
      expect(link!.copy).toBe(MCP);
      expect(start).toMatchObject({ copy: "my own message", startMessage: true });
    }
  });
});
