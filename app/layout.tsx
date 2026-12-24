import "./globals.css";
import type { Metadata } from "next";
import Link from "next/link";
import { supabaseUser } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Agelli",
  description: "Fællesskab, gårddrift og afsætning for små regenerative gårde",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  let email: string | null = null;
  try {
    const { data } = await (await supabaseUser()).auth.getUser();
    email = data.user?.email ?? null;
  } catch {
    // Missing configuration: render the page without the account menu.
  }
  return (
    <html lang="da">
      <body>
        <div className="testbanner">Testversion · Stripe testtilstand · ingen rigtige penge</div>
        <header className="top">
          <Link href="/" className="brand">
            Agel<span>li</span>
          </Link>
          <nav style={{ display: "flex", gap: 16, alignItems: "center" }}>
            {email ? (
              <>
                <Link href="/app/faellesskab">Fællesskab</Link>
                <Link href="/app/marked">Markedsplads</Link>
                <Link href="/app">Min side</Link>
                <form action="/auth/logout" method="post" style={{ margin: 0 }}>
                  <button className="secondary" style={{ marginTop: 0, padding: "6px 12px" }} title={email}>
                    Log ud
                  </button>
                </form>
              </>
            ) : (
              <Link href="/login">Log ind</Link>
            )}
          </nav>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
