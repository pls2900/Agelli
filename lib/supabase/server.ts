import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { env } from "../env";

/** Acts as the signed-in user; Row Level Security applies. */
export async function supabaseUser() {
  const store = await cookies();
  return createServerClient(env.supabaseUrl(), env.supabaseAnonKey(), {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          list.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          // Called from a Server Component; middleware refreshes the session.
        }
      },
    },
  });
}

/** Service role: bypasses RLS. Only for webhooks and payment state. Never import in client code. */
export function supabaseAdmin() {
  return createClient(env.supabaseUrl(), env.supabaseServiceKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function currentUser() {
  const sb = await supabaseUser();
  const { data } = await sb.auth.getUser();
  if (!data.user) return null;
  const { data: profile } = await sb.from("profiles").select("*").eq("id", data.user.id).maybeSingle();
  return { user: data.user, profile: profile as Profile | null, sb };
}

export type Profile = {
  id: string;
  email: string;
  display_name: string;
  role: "farm" | "buyer" | "carrier";
  stripe_customer_id: string | null;
};
