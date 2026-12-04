import { describe, expect, it } from "vitest";
import { loadEnv } from "../app/lib/env.server";

const good = {
  SHOPIFY_API_KEY: "k",
  SHOPIFY_API_SECRET: "s",
  SHOPIFY_APP_URL: "https://x.example.com",
  SCOPES: "read_products",
  DATABASE_URL: "postgresql://a",
  DIRECT_URL: "postgresql://a",
  TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
};

describe("loadEnv", () => {
  it("accepts a valid environment", () => {
    expect(loadEnv(good).LOG_LEVEL).toBe("info");
  });
  it("fails fast listing every bad variable", () => {
    expect(() => loadEnv({ ...good, SHOPIFY_API_KEY: "", TOKEN_ENCRYPTION_KEY: "short" })).toThrow(
      /SHOPIFY_API_KEY[\s\S]*TOKEN_ENCRYPTION_KEY/,
    );
  });

  it("treats empty optional values (as in .env.example) as not set, instead of crashing at boot", () => {
    const env = loadEnv({ ...good, CRON_SECRET: "", SUPPORT_EMAIL: "", LOG_LEVEL: "" });
    expect(env.CRON_SECRET).toBeUndefined();
    expect(env.SUPPORT_EMAIL).toBeUndefined();
    expect(env.LOG_LEVEL).toBe("info");
  });
  it("still rejects a bad optional value, and an empty required one", () => {
    expect(() => loadEnv({ ...good, SUPPORT_EMAIL: "not-an-email" })).toThrow(/SUPPORT_EMAIL/);
    expect(() => loadEnv({ ...good, SHOPIFY_API_KEY: "" })).toThrow(/SHOPIFY_API_KEY/);
  });
  it("the shipped .env.example, with the required values filled in, loads", async () => {
    const { readFileSync } = await import("node:fs");
    const lines = readFileSync(new URL("../.env.example", import.meta.url), "utf8").split("\n");
    const parsed = Object.fromEntries(
      lines
        .filter((l) => /^[A-Z_]+=/.test(l))
        .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
    );
    const filled = {
      ...parsed,
      SHOPIFY_API_KEY: "k",
      SHOPIFY_API_SECRET: "s",
      SHOPIFY_APP_URL: "https://x.example.com",
      TOKEN_ENCRYPTION_KEY: good.TOKEN_ENCRYPTION_KEY,
    };
    expect(() => loadEnv(filled)).not.toThrow();
  });
});
