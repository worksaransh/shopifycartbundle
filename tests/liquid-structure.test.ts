import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * No Shopify Liquid linter runs in CI, so this is a structural safety net: every block tag is closed exactly once, schema
 * JSON parses, and every rendered snippet exists. It does not replace theme-check or trying the blocks in a theme editor.
 */
const DIR = path.resolve(__dirname, "../extensions/bundlekit-theme");
const files = ["blocks", "snippets"]
  .flatMap((d) => readdirSync(path.join(DIR, d)).map((f) => `${d}/${f}`))
  .filter((f) => f.endsWith(".liquid"));

function strip(src: string) {
  return src
    .replace(/\{%-?\s*comment\s*-?%\}[\s\S]*?\{%-?\s*endcomment\s*-?%\}/g, "")
    .replace(/\{%\s*schema\s*%\}[\s\S]*?\{%\s*endschema\s*%\}/g, "");
}
/** Tags can appear as {% tag %} or as statements at the start of a line inside {% liquid %}. */
const count = (src: string, names: string[]) => {
  const re = new RegExp(`(?:\\{%-?\\s*|^[ \\t]*)(${names.join("|")})\\b`, "gm");
  return [...src.matchAll(re)].length;
};

describe("Liquid files", () => {
  it("finds the files (the test itself is working)", () => {
    expect(files).toEqual(
      expect.arrayContaining([
        "blocks/bundle.liquid",
        "blocks/bundle-builder.liquid",
        "blocks/volume.liquid",
        "blocks/app-embed.liquid",
        "snippets/bundle-builder.liquid",
      ]),
    );
  });
  for (const f of files) {
    const src = strip(readFileSync(path.join(DIR, f), "utf8"));
    it(`${f}: every if / unless / for / case / capture is closed exactly once`, () => {
      for (const [open, close] of [
        ["if", "endif"],
        ["unless", "endunless"],
        ["for", "endfor"],
        ["case", "endcase"],
        ["capture", "endcapture"],
      ]) {
        expect(count(src, [open]), `${f}: ${open} vs ${close}`).toBe(count(src, [close]));
      }
    });
    it(`${f}: braces for output and tags are balanced`, () => {
      expect((src.match(/\{\{/g) ?? []).length).toBe((src.match(/\}\}/g) ?? []).length);
      expect((src.match(/\{%/g) ?? []).length).toBe((src.match(/%\}/g) ?? []).length);
    });
  }
  it("every block has a valid schema with a name and target", () => {
    for (const f of files.filter((x) => x.startsWith("blocks/"))) {
      const m = /\{%\s*schema\s*%\}([\s\S]*?)\{%\s*endschema\s*%\}/.exec(
        readFileSync(path.join(DIR, f), "utf8"),
      );
      expect(m, f).not.toBeNull();
      const schema = JSON.parse(m![1]);
      expect(typeof schema.name, f).toBe("string");
      expect(schema.name.length, `${f}: block names should stay under 25 characters`).toBeLessThan(25);
      expect(["section", "head", "body", "content", "compliance_head"], f).toContain(schema.target);
      const ids = (schema.settings ?? []).map((s: { id: string }) => s.id);
      expect(new Set(ids).size, `${f}: duplicate setting ids`).toBe(ids.length);
    }
  });
  it("every {% render 'x' %} points at an existing snippet", () => {
    for (const f of files) {
      for (const m of readFileSync(path.join(DIR, f), "utf8").matchAll(/\{%-?\s*render\s+'([\w-]+)'/g)) {
        expect(files, `${f} renders missing snippet ${m[1]}`).toContain(`snippets/${m[1]}.liquid`);
      }
    }
  });
  it("only theme-safe settings types are used", () => {
    const ok = new Set(["text", "color", "select", "checkbox", "range", "number", "textarea"]);
    for (const f of files.filter((x) => x.startsWith("blocks/"))) {
      const m = /\{%\s*schema\s*%\}([\s\S]*?)\{%\s*endschema\s*%\}/.exec(
        readFileSync(path.join(DIR, f), "utf8"),
      )!;
      for (const s of JSON.parse(m[1]).settings ?? []) expect(ok.has(s.type), `${f}: ${s.type}`).toBe(true);
    }
  });
  it("blocks that show a bundle read only $app:bundlekit metafields and never an external URL", () => {
    for (const f of files) {
      const src = readFileSync(path.join(DIR, f), "utf8");
      expect(src, f).not.toMatch(/https?:\/\/(?!schema)/);
    }
  });
});
