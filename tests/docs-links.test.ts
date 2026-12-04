import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/** Every relative link and heading anchor in README.md and docs/*.md must resolve (a broken setup guide wastes a first install). */
const ROOT = path.resolve(__dirname, "..");
const files = [
  "README.md",
  ...readdirSync(path.join(ROOT, "docs"))
    .filter((f) => f.endsWith(".md"))
    .map((f) => `docs/${f}`),
];

/** GitHub's heading anchor: lowercase, drop punctuation except hyphens, spaces to hyphens. */
const slug = (h: string) =>
  h
    .trim()
    .toLowerCase()
    .replace(/[`*_]/g, "")
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s/g, "-");
const anchorsOf = (file: string) =>
  new Set(
    readFileSync(file, "utf8")
      .split("\n")
      .filter((l) => /^#{1,6}\s/.test(l))
      .map((l) => slug(l.replace(/^#{1,6}\s+/, ""))),
  );

describe("docs links", () => {
  const broken: string[] = [];
  for (const f of files) {
    const text = readFileSync(path.join(ROOT, f), "utf8").replace(/```[\s\S]*?```/g, "");
    for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      const target = m[1];
      if (/^(https?:|mailto:)/.test(target)) continue;
      const [rel, anchor] = target.split("#");
      const resolved = rel ? path.resolve(ROOT, path.dirname(f), rel) : path.join(ROOT, f);
      if (!existsSync(resolved)) broken.push(`${f}: missing file ${target}`);
      else if (anchor && resolved.endsWith(".md") && !anchorsOf(resolved).has(anchor))
        broken.push(`${f}: missing anchor ${target}`);
    }
  }
  it("has no broken relative links or anchors", () => {
    expect(broken).toEqual([]);
  });
  it("checks something (the test itself is working)", () => {
    expect(files.length).toBeGreaterThan(8);
  });
  it("README embeds screenshots that exist", () => {
    for (const img of ["bundle-card-320.png", "bundle-card-rtl-320.png", "cart-drawer-desktop.png"]) {
      expect(existsSync(path.join(ROOT, "docs/screenshots", img)), img).toBe(true);
      expect(readFileSync(path.join(ROOT, "README.md"), "utf8")).toContain(`docs/screenshots/${img}`);
    }
  });
});
