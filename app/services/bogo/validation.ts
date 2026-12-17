import { z } from "zod";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-12-31.");
const gidOf = (kind: string) => new RegExp(`^gid://shopify/${kind}/\\d+$`);

export const BOGO_GET_TYPES = ["SAME", "PRODUCT", "COLLECTION"] as const;

export const bogoInputSchema = z
  .object({
    title: z.string().trim().max(60, "Keep the name under 60 characters.").optional(),
    buyType: z.enum(["PRODUCT", "COLLECTION"]),
    buyGids: z.array(z.string()).min(1, "Pick what the shopper must buy.").max(20, "Pick at most 20."),
    buyQty: z
      .number()
      .int("Quantity must be a whole number.")
      .min(1, "Buy at least 1.")
      .max(20, "Buy at most 20."),
    getType: z.enum(BOGO_GET_TYPES),
    getGids: z.array(z.string()).max(20, "Pick at most 20.").default([]),
    getQty: z
      .number()
      .int("Quantity must be a whole number.")
      .min(1, "Get at least 1.")
      .max(20, "Get at most 20."),
    percentOff: z
      .number()
      .int("Percent must be a whole number.")
      .min(1, "Percent off must be at least 1.")
      .max(100, "Percent off can be at most 100."),
    startsAt: date.optional(),
    endsAt: date.optional(),
  })
  .superRefine((v, ctx) => {
    const add = (message: string, path: string) => ctx.addIssue({ code: "custom", message, path: [path] });
    const buyKind = gidOf(v.buyType === "PRODUCT" ? "Product" : "Collection");
    if (v.buyGids.some((g) => !buyKind.test(g))) add("Pick from the list.", "buyGids");
    if (v.buyType === "COLLECTION" && v.buyGids.length > 1) add("Pick one collection.", "buyGids");
    if (v.getType === "SAME") {
      if (v.getGids.length > 0) add("A same-item offer has no separate free item.", "getGids");
    } else {
      if (v.getGids.length === 0) add("Pick what the shopper gets.", "getGids");
      const getKind = gidOf(v.getType === "PRODUCT" ? "Product" : "Collection");
      if (v.getGids.some((g) => !getKind.test(g))) add("Pick from the list.", "getGids");
      if (v.getType === "COLLECTION" && v.getGids.length > 1) add("Pick one collection.", "getGids");
      if (v.getType === v.buyType && v.getGids.some((g) => v.buyGids.includes(g)))
        add('The free item is also in the buy list. Use "Same items" instead.', "getGids");
    }
    if (v.startsAt && v.endsAt && v.endsAt < v.startsAt)
      add("The end date is before the start date.", "endsAt");
  });

export type BogoInput = z.infer<typeof bogoInputSchema>;

export function bogoFieldErrors(err: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of err.issues) out[String(i.path[0] ?? "form")] ??= i.message;
  return out;
}

/** One line a merchant can read: "Buy 2, get 1 free" / "Buy 3, get 1 at 50% off (gift)". */
export function bogoSummary(r: {
  buyQty: number;
  getQty: number;
  percentOff: number;
  getType: string;
}): string {
  const deal = r.percentOff === 100 ? "free" : `at ${r.percentOff}% off`;
  return `Buy ${r.buyQty}, get ${r.getQty} ${deal}${r.getType === "SAME" ? " (cheapest items)" : ""}`;
}
