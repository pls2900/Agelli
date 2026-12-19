import "./globals.css";
import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Agelli",
  description: "Fællesskab, gårddrift og afsætning for små regenerative gårde",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="da">
      <body>
        <div className="testbanner">Testversion · Stripe testtilstand · ingen rigtige penge</div>
        <header className="top">
          <Link href="/" className="brand">
            Agel<span>li</span>
          </Link>
          <nav>
            <Link href="/app">Min side</Link>
          </nav>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
