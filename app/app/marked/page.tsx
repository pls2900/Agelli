import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/supabase/server";
import { formatDkk } from "@/lib/money";
import { opensForAllAt } from "@/lib/market";
import { createRequest, toggleFavorite } from "./actions";

export const dynamic = "force-dynamic";

const REQ_STATUS: Record<string, string> = { open: "Åben for tilbud", converted: "Blevet til ordre", cancelled: "Annulleret" };
const OFFER_STATUS: Record<string, string> = { pending: "Afventer", accepted: "Accepteret", declined: "Ikke valgt" };
const fmtDate = (d: string | null) => (d ? new Date(d + "T12:00:00").toLocaleDateString("da-DK", { day: "numeric", month: "short" }) : "–");

export default async function Market({ searchParams }: { searchParams: Promise<{ fejl?: string }> }) {
  const me = await currentUser();
  if (!me?.profile) redirect("/login");
  const { sb, profile, user } = me;
  const { fejl } = await searchParams;
  const err = fejl ? <div className="notice">{fejl}</div> : null;

  // ── Kitchen ──────────────────────────────────────────────────────────────
  if (profile.role === "buyer") {
    const [{ data: reqs }, { data: farms }, { data: favs }] = await Promise.all([
      sb.from("requests").select("*, request_items(id), offers(id)").eq("buyer_id", user.id).order("created_at", { ascending: false }),
      sb.from("farms").select("id,name,location,payouts_ready").order("name"),
      sb.from("buyer_favorites").select("farm_id").eq("buyer_id", user.id),
    ]);
    const favSet = new Set((favs ?? []).map((f) => f.farm_id));
    return (
      <>
        <nav className="sub"><Link href="/app">← Min side</Link></nav>
        <h1>Markedsplads</h1>
        <p className="muted">Slå et ønske op. Gårdene byder ind, dine favoritgårde kommer først, og du laver det til én samlet ordre med ét klik.</p>
        {err}
        <div className="card">
          <h2>Mine ønsker</h2>
          {(reqs ?? []).length === 0 ? <p className="muted">Ingen ønsker endnu.</p> : (
            <table>
              <thead><tr><th>Ønske</th><th>Skal bruges</th><th className="num">Varer</th><th className="num">Tilbud</th><th>Status</th></tr></thead>
              <tbody>
                {(reqs ?? []).map((r: any) => (
                  <tr key={r.id}>
                    <td><Link href={`/app/marked/${r.id}`}>{r.title}</Link></td>
                    <td>{fmtDate(r.needed_by)}</td>
                    <td className="num">{r.request_items.length}</td>
                    <td className="num">{r.offers.length}</td>
                    <td><span className={`pill${r.status === "cancelled" ? " warn" : ""}`}>{REQ_STATUS[r.status]}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="card">
          <h2>Nyt ønske</h2>
          <form action={createRequest}>
            <div className="row">
              <div><label htmlFor="title">Titel</label><input id="title" name="title" required placeholder="fx Grønt til weekendmenuen" /></div>
              <div><label htmlFor="needed_by">Skal bruges</label><input id="needed_by" name="needed_by" type="date" /></div>
              <div>
                <label htmlFor="favorites_first_hours">Favoritter først</label>
                <select id="favorites_first_hours" name="favorites_first_hours" defaultValue="24">
                  <option value="0">Alle gårde med det samme</option>
                  <option value="12">Favoritter får 12 timers forspring</option>
                  <option value="24">Favoritter får 24 timers forspring</option>
                  <option value="48">Favoritter får 48 timers forspring</option>
                </select>
              </div>
            </div>
            {[0, 1, 2, 3, 4].map((i) => (
              <div className="row" key={i}>
                <div><label htmlFor={`product_${i}`}>Vare</label><input id={`product_${i}`} name={`product_${i}`} placeholder={i === 0 ? "fx Gulerødder" : ""} required={i === 0} /></div>
                <div style={{ flex: "0 0 110px" }}><label htmlFor={`qty_${i}`}>Mængde</label><input id={`qty_${i}`} name={`qty_${i}`} inputMode="decimal" /></div>
                <div style={{ flex: "0 0 90px" }}><label htmlFor={`unit_${i}`}>Enhed</label><input id={`unit_${i}`} name={`unit_${i}`} defaultValue="kg" /></div>
                <div style={{ flex: "0 0 160px" }}><label htmlFor={`max_${i}`}>Maks. pris/enhed (kr.)</label><input id={`max_${i}`} name={`max_${i}`} inputMode="decimal" placeholder="valgfri" /></div>
              </div>
            ))}
            <label htmlFor="note">Note til gårdene</label>
            <input id="note" name="note" placeholder="Kvalitet, sortering, levering …" />
            <button>Slå ønsket op</button>
          </form>
        </div>

        <div className="card">
          <h2>Favoritgårde</h2>
          <p className="muted">Favoritter ser dine ønsker først, og deres tilbud vælges før andres – også hvis de er lidt dyrere.</p>
          <table>
            <tbody>
              {(farms ?? []).map((f) => (
                <tr key={f.id}>
                  <td>{favSet.has(f.id) ? "★ " : ""}<b>{f.name}</b> <span className="muted">{f.location}</span></td>
                  <td>{!f.payouts_ready && <span className="pill warn">Ikke klar til betaling</span>}</td>
                  <td style={{ textAlign: "right" }}>
                    <form action={toggleFavorite}>
                      <input type="hidden" name="farm_id" value={f.id} />
                      <input type="hidden" name="on" value={favSet.has(f.id) ? "0" : "1"} />
                      <button className="secondary" style={{ marginTop: 0 }}>{favSet.has(f.id) ? "Fjern favorit" : "☆ Gør til favorit"}</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </>
    );
  }

  // ── Farm ─────────────────────────────────────────────────────────────────
  if (profile.role === "farm") {
    const { data: farm } = await sb.from("farms").select("id").eq("owner_id", user.id).maybeSingle();
    if (!farm) redirect("/app");
    const [{ data: reqs }, { data: favOf }, { data: mine }] = await Promise.all([
      sb.from("requests").select("*, request_items(*)").order("needed_by", { ascending: true, nullsFirst: false }),
      sb.from("buyer_favorites").select("buyer_id").eq("farm_id", farm.id),
      sb.from("offers").select("*, request_items(product,unit)").eq("farm_id", farm.id).order("created_at", { ascending: false }),
    ]);
    const favBuyers = new Set((favOf ?? []).map((f) => f.buyer_id));
    const open = (reqs ?? []).filter((r: any) => r.status === "open");
    return (
      <>
        <nav className="sub"><Link href="/app">← Min side</Link></nav>
        <h1>Markedsplads</h1>
        <p className="muted">Køkkener, der søger råvarer. Byd ind på det, du kan levere – flere gårde kan dele én leverance.</p>
        {err}
        <div className="card">
          <h2>Åbne ønsker</h2>
          {open.length === 0 ? <p className="muted">Ingen åbne ønsker lige nu.</p> : (
            <table>
              <thead><tr><th>Køkken</th><th>Ønske</th><th>Varer</th><th>Skal bruges</th><th></th></tr></thead>
              <tbody>
                {open.map((r: any) => {
                  const fav = favBuyers.has(r.buyer_id);
                  const early = fav && opensForAllAt(r.created_at, r.favorites_first_hours) > new Date();
                  return (
                    <tr key={r.id}>
                      <td>{r.buyer_name || "Køkken"} {fav && <span className="pill">★ Du er favorit</span>}</td>
                      <td><Link href={`/app/marked/${r.id}`}>{r.title}</Link>{early && <div className="muted" style={{ fontSize: 13 }}>Kun favoritter ser det endnu</div>}</td>
                      <td>{r.request_items.map((i: any) => `${i.product} ${Number(i.quantity)} ${i.unit}`).join(", ")}</td>
                      <td>{fmtDate(r.needed_by)}</td>
                      <td><Link className="btn secondary" style={{ marginTop: 0 }} href={`/app/marked/${r.id}`}>Byd</Link></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
        <div className="card">
          <h2>Mine tilbud</h2>
          {(mine ?? []).length === 0 ? <p className="muted">Ingen tilbud endnu.</p> : (
            <table>
              <thead><tr><th>Vare</th><th className="num">Mængde</th><th className="num">Pris</th><th>Status</th></tr></thead>
              <tbody>
                {(mine ?? []).map((o: any) => (
                  <tr key={o.id}>
                    <td><Link href={`/app/marked/${o.request_id}`}>{o.request_items?.product}</Link></td>
                    <td className="num">{o.status === "accepted" && o.accepted_quantity != null ? `${Number(o.accepted_quantity)} af ${Number(o.quantity)}` : Number(o.quantity)} {o.request_items?.unit}</td>
                    <td className="num">{formatDkk(o.unit_price_ore)}</td>
                    <td><span className={`pill${o.status === "declined" ? " warn" : ""}`}>{OFFER_STATUS[o.status]}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </>
    );
  }

  return (
    <>
      <h1>Markedsplads</h1>
      <p className="muted">Som fragtmand finder du leveringerne under <Link href="/app">Min side</Link>, når et ønske er blevet til en ordre.</p>
    </>
  );
}
