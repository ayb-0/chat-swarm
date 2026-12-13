import { describe, expect, it } from "vitest";
import { Secrets } from "../src/secrets.js";

describe("Secrets", () => {
  it("round-trips values", () => {
    const secrets = new Secrets("key-one");
    expect(secrets.decrypt(secrets.encrypt({ token: "abc" }))).toEqual({ token: "abc" });
  });

  it("returns undefined for values sealed with another key instead of throwing", () => {
    const sealed = new Secrets("old-key").encrypt({ token: "abc" });
    expect(new Secrets("new-key").decrypt(sealed)).toBeUndefined();
  });
});
