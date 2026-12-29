import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";

const PRODUCTION = { NODE_ENV: "production", SESSION_SECRET: "session", ENCRYPTION_KEY: "encryption", ADMIN_KEY: "admin" };

describe("loadConfig in production", () => {
  it("uses the secrets exactly as given", () => {
    expect(loadConfig(PRODUCTION)).toMatchObject({
      sessionSecret: "session",
      encryptionKey: "encryption",
      adminKey: "admin",
    });
  });

  it.each(["SESSION_SECRET", "ENCRYPTION_KEY", "ADMIN_KEY"])("does not start when %s is missing or blank", (name) => {
    for (const value of [undefined, "", "  "]) {
      expect(() => loadConfig({ ...PRODUCTION, [name]: value })).toThrow(`Set ${name}`);
    }
  });
});
