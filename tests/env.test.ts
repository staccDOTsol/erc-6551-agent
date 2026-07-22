import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/env.js";

describe("runtime modes", () => {
  it("allows read-only mode without a private key", () => {
    expect(loadConfig({ STONK_MODE: "readonly" }).mode).toBe("readonly");
  });
  it("ignores an inherited private key in read-only mode", () => {
    const config = loadConfig({ STONK_MODE: "readonly", STONK_OWNER_PRIVATE_KEY: `0x${"11".repeat(32)}` });
    expect(config.privateKey).toBeUndefined();
  });
  it("requires a private key in write mode", () => {
    expect(() => loadConfig({ STONK_MODE: "write" })).toThrow(/private key/i);
  });
  it("keeps automatic X posting disabled by default", () => {
    expect(loadConfig({ STONK_MODE: "readonly" }).autoPostToX).toBe(false);
  });
  it("rejects invalid raw trade limits", () => {
    expect(() => loadConfig({ STONK_MODE: "readonly", STONK_MAX_RAW_AAPL: "1e9" })).toThrow();
  });
});
