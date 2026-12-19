// Server-side configuration. Secrets are read from environment variables
// (Netlify → Site configuration → Environment variables) and never sent to the browser.
function req(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing environment variable ${name}`);
  return v;
}

export const env = {
  siteUrl: () => process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000",
  supabaseUrl: () => req("NEXT_PUBLIC_SUPABASE_URL"),
  supabaseAnonKey: () => req("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
  supabaseServiceKey: () => req("SUPABASE_SERVICE_ROLE_KEY"),
  stripeSecretKey: () => {
    const k = req("STRIPE_SECRET_KEY");
    // v0.1 runs in test mode only. Remove this guard deliberately when going live.
    if (!k.startsWith("sk_test_") && !k.startsWith("rk_test_")) throw new Error("Agelli v0.1 only runs with Stripe TEST keys");
    return k;
  },
  stripeWebhookSecret: () => req("STRIPE_WEBHOOK_SECRET"),
  feeBps: () => {
    const n = Number(process.env.PLATFORM_FEE_BPS ?? "1000");
    if (!Number.isInteger(n) || n < 0 || n > 5000) throw new Error("PLATFORM_FEE_BPS must be 0–5000");
    return n;
  },
};
