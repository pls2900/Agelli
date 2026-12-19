import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { currentUser } from "@/lib/supabase/server";
import { formatDkk, lineTotalOre } from "@/lib/money";
import { acceptBid, confirmDelivered, placeBid, sendInvoice } from "../../actions";

export const dynamic = "force-dynamic";

const STATUS: Record<string, string> = {
  open: "Åben for bud", invoiced: "Faktura sendt", paid: "Betalt – afventer levering",
  delivered: "Leveret – udbetaler", settled: "Afregnet", cancelled: "Annulleret",
};

export default async function OrderPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ fejl?: string }> }) {
  const me = await currentUser();
  if (!me?.profile) redirect("/login");
  const { id } = await params;
  const { fejl } = await searchParams;
  const { sb, profile } = me;

  const { data: order } = await sb.from("orders").select("*, order_lines(*, farm:farms(name))").eq("id", id).maybeSingle();
  if (!order) notFound();
  const isBuyer = order.buyer_id === profile.id;
  const { data: bids } = await sb.from("carrier_bids").select("*, carrier:carriers(name)").eq("order_id", id).order("price_ore");
  const myCarrier = profile.role === "carrier" ? (await sb.from("carriers").select("id").eq("owner_id", profile.id).maybeSingle()).data : null;
  const myBid = (bids ?? []).find((b: any) => b.carrier_id === myCarrier?.id);
  const goods = (order.order_lines as any[]).reduce((s, l) => s + lineTotalOre({ quantity: Number(l.quantity), unitPriceOre: l.unit_price_ore }), 0);

  return (
    <>
      <p><Link href="/app">← Tilbage</Link></p>
      <h1>{order.title}</h1>
      <p><span className="pill">{STATUS[order.status]}</span> {order.delivery_date && <span className="muted">Levering {order.delivery_date}</span>}</p>
      {fejl && <div className="notice">{fejl}</div>}

      <div className="card">
        <h2>Varer</h2>
        <table>
          <thead><tr><th>Gård</th><th>Vare</th><th className="num">Mængde</th><th className="num">Pris</th><th className="num">I alt</th></tr></thead>
          <tbody>
            {(order.order_lines as any[]).map((l) => (
              <tr key={l.id}>
                <td>{l.farm?.name}</td><td>{l.description}</td><td className="num">{l.quantity} {l.unit}</td>
                <td className="num">{formatDkk(l.unit_price_ore)}</td>
                <td className="num">{formatDkk(lineTotalOre({ quantity: Number(l.quantity), unitPriceOre: l.unit_price_ore }))}</td>
              </tr>
            ))}
            <tr><td colSpan={4}>Varer i alt</td><td className="num">{formatDkk(goods)}</td></tr>
            {order.carrier_price_ore != null && (
              <tr><td colSpan={4}>Levering</td><td className="num">{formatDkk(order.carrier_price_ore)}</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h2>Levering</h2>
        {(bids ?? []).length === 0 && <p className="muted">Ingen bud endnu.</p>}
        {(bids ?? []).length > 0 && (
          <table>
            <thead><tr><th>Fragtmand</th><th>Note</th><th className="num">Pris</th><th></th></tr></thead>
            <tbody>
              {(bids as any[]).map((b) => (
                <tr key={b.id}>
                  <td>{b.carrier?.name}</td><td>{b.note}</td><td className="num">{formatDkk(b.price_ore)}</td>
                  <td>
                    {order.carrier_id === b.carrier_id ? <span className="pill">Valgt</span> : isBuyer && order.status === "open" && (
                      <form action={acceptBid}>
                        <input type="hidden" name="order_id" value={order.id} />
                        <input type="hidden" name="bid_id" value={b.id} />
                        <button className="secondary" style={{ marginTop: 0 }}>Vælg</button>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {myCarrier && order.status === "open" && (
          <form action={placeBid}>
            <input type="hidden" name="order_id" value={order.id} />
            <div className="row">
              <div><label htmlFor="price">Dit bud (kr.)</label><input id="price" name="price" required inputMode="decimal" defaultValue={myBid ? String(myBid.price_ore / 100) : ""} /></div>
              <div><label htmlFor="note">Note</label><input id="note" name="note" placeholder="Elvarebil, afhenter kl. 7" defaultValue={myBid?.note ?? ""} /></div>
            </div>
            <button>{myBid ? "Opdater bud" : "Afgiv bud"}</button>
          </form>
        )}
      </div>

      {isBuyer && (
        <div className="card">
          <h2>Betaling</h2>
          {order.status === "open" && (
            order.carrier_id ? (
              <form action={sendInvoice}>
                <input type="hidden" name="order_id" value={order.id} />
                <p className="muted">Du får én faktura med 14 dages betaling. Gårde og fragtmand får deres andel, når du har bekræftet leveringen.</p>
                <button>Send faktura til mig</button>
              </form>
            ) : <p className="muted">Vælg en fragtmand først.</p>
          )}
          {order.hosted_invoice_url && order.status === "invoiced" && (
            <p><a className="btn" href={order.hosted_invoice_url} target="_blank" rel="noreferrer">Se og betal faktura</a></p>
          )}
          {order.status === "paid" && (
            <form action={confirmDelivered}>
              <input type="hidden" name="order_id" value={order.id} />
              <p className="muted">Når varerne er modtaget, udbetales pengene til gårde og fragtmand.</p>
              <button>Bekræft levering</button>
            </form>
          )}
          {order.status === "delivered" && (
            <form action={confirmDelivered}>
              <input type="hidden" name="order_id" value={order.id} />
              <p className="muted">Udbetalingen er ikke gennemført endnu, fordi en modtager mangler at sætte udbetalinger op.</p>
              <button className="secondary">Prøv udbetaling igen</button>
            </form>
          )}
          {order.status === "settled" && <div className="ok">Afregnet. Tak for handlen.</div>}
        </div>
      )}
    </>
  );
}
