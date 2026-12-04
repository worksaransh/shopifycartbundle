import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  SHOPIFY_API_KEY: z.string().min(1),
  SHOPIFY_API_SECRET: z.string().min(1),
  SHOPIFY_APP_URL: z.string().url(),
  SCOPES: z.string().min(1),
  DATABASE_URL: z.string().min(1),
  DIRECT_URL: z.string().min(1),
  /** 32 bytes, base64. Encrypts Session access/refresh tokens at rest. `openssl rand -base64 32` */
  TOKEN_ENCRYPTION_KEY: z
    .string()
    .refine((v) => Buffer.from(v, "base64").length === 32, "must be 32 bytes, base64-encoded"),
  /** Bearer secret for /api/jobs/reconcile (daily drift repair). Unset = endpoint disabled. */
  CRON_SECRET: z.string().min(32).optional(),
  /** Shown in Settings as the support contact. A business address, not personal data. */
  SUPPORT_EMAIL: z.string().email().optional(),
  LOG_LEVEL: z.enum(["trace", "debug", "info", "warn", "error", "silent"]).default("info"),
});

export type Env = z.infer<typeof schema>;

/** Parses and validates env. Throws a readable error listing every bad variable. */
export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  // `.env.example` ships optional keys with empty values (CRON_SECRET=). An empty value means "not set", so it must not
  // fail validation of an optional field. Required fields still fail, as "Required".
  const cleaned = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== undefined && v !== ""));
  const parsed = schema.safeParse(cleaned);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`);
    throw new Error(`Invalid environment:\n${lines.join("\n")}`);
  }
  return parsed.data;
}

let cached: Env | undefined;
/** Fail-fast accessor; first call validates. */
export function env(): Env {
  return (cached ??= loadEnv());
}
