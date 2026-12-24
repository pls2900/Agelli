import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { currentUser } from "@/lib/supabase/server";
import { formatDkk } from "@/lib/money";
import { allocate, allocationTotalOre, opensForAllAt } from "@/lib/market";
import ConfirmButton from "@/components/ConfirmButton";
import { cancelRequest, convertRequest, saveOffer, withdrawOffer } from "../actions";

export const dynamic = "force-dynamic";

const fmtDate = (d: string | null) => (d ? new Date(d + "T12:00:00").toLocaleDateString("da-DK", { weekday: "short", day: "numeric", month: "short" }) : "–");

export default async function RequestPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ fejl?: string }> }) {
  const me = await currentUser();
  if (!me?.profile) redirect("/login");
  const { sb, profile, user } = me;
  const { id } = await params;
  const { fejl } = await searchParams;

  const { data: req } = await sb.from("requests").select("*").eq("id", id).maybeSingle();
  if (!req) notFound();
  const [{ data: itemsRaw }, { data: offersRaw }] = await Promise.all([
    sb.from("request_items").select("*").eq("request_id", id).order("position"),
    sb.from("offers").select("*, farm:farms(name)").eq("request_id", id),
  ]);
  const items = (itemsRaw ?? []).map((i: any) => ({ id: i.id, product: i.product, quantity: Number(i.quantity), unit: i.unit, maxUnitPriceOre: i.max_unit_price_ore }));
  const offers = (offersRaw ?? []) as any[];
  const isBuyer = req.buyer_id === user.id;

  const header = (
    <>
      <nav className="sub"><Link href="/app/marked">← Markedsplads</Link></nav>
      <h1>{req.title}</h1>
      <p className="muted">
        {req.buyer_name || "Køkken"} · skal bruges {fmtDate(req.needed_by)}
        {req.favorites_first_hours > 0 && req.status === "open" && ` · favoritter først i ${req.favorites_first_hours} timer`}
      </p>
      {req.note && <p>{req.note}</p>}
      {fejl && <div className="notice">{fejl}</div>}
      {req.status === "converted" && (
        <div className="ok">Ønsket er blevet til en ordre.{isBuyer && req.order_id && <> <Link href={`/app/orders/${req.order_id}`}>Gå til ordren</Link> for fragt og faktura.</>}</div>
      )}
      {req.status === "cancelled" && <div className="notice">Ønsket er annulleret.</div>}
    </>
  );

  // ── Kitchen: ranked offers and conversion ────────────────────────────────
  if (isBuyer) {
    const { data: favs } = await sb.from("buyer_favorites").select("farm_id").eq("buyer_id", user.id);
    const favSet = new Set((favs ?? []).map((f) => f.farm_id));
    const alloc = allocate(
      items,
      offers.map((o) => ({ id: o.id, itemId: o.item_id, farmId: o.farm_id, quantity: Number(o.quantity), unitPriceOre: o.unit_price_ore, createdAt: o.created_at })),
      favSet,
    );
    const total = allocationTotalOre(alloc);
    const farmsInvolved = new Set(alloc.flatMap((a) => a.picks.map((p) => p.farmId))).size;
    const opensAt = opensForAllAt(req.created_at, req.favorites_first_hours);
    return (
      <>
        {header}
        {req.status === "open" && opensAt > new Date() && (
          <p className="muted">Kun dine favoritgårde kan se ønsket indtil {opensAt.toLocaleString("da-DK", { weekday: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Copenhagen" })}.</p>
        )}
        {items.map((it) => {
          const a = alloc.find((x) => x.itemId === it.id)!;
          const its = offers.filter((o) => o.item_id === it.id);
          const pickQty = (oid: string) => a.picks.find((p) => p.offerId === oid)?.quantity;
          const order = [...a.picks.map((p) => p.offerId), ...a.skipped.map((s) => s.offerId)];
          return (
            <div className="card" key={it.id}>
              <div className="row" style={{ alignItems: "center" }}>
                <h2 style={{ margin: 0 }}>{it.product} · {it.quantity} {it.unit}</h2>
                <div style={{ textAlign: "right" }}>
                  {a.missing > 0 ? <span className="pill warn">Mangler {a.missing} {it.unit}</span> : <span className="pill">Dækket</span>}
                </div>
              </div>
              {it.maxUnitPriceOre && <p className="muted">Maks. {formatDkk(it.maxUnitPriceOre)} pr. {it.unit}</p>}
              {its.length === 0 ? <p className="muted">Ingen tilbud endnu.</p> : (
                <table>
                  <thead><tr><th>Gård</th><th className="num">Tilbyder</th><th className="num">Pris/{it.unit}</th><th>Note</th><th className="num">Bruges</th></tr></thead>
                  <tbody>
                    {order.map((oid) => {
                      const o = its.find((x) => x.id === oid)!;
                      const q = pickQty(oid);
                      const skip = a.skipped.find((s) => s.offerId === oid);
                      return (
                        <tr key={oid} style={q ? undefined : { opacity: 0.6 }}>
                          <td>{favSet.has(o.farm_id) && "★ "}{o.farm?.name}</td>
                          <td className="num">{Number(o.quantity)} {it.unit}</td>
                          <td className="num">{formatDkk(o.unit_price_ore)}</td>
                          <td>{o.note}</td>
                          <td className="num">
                            {req.status === "converted" ? (o.status === "accepted" ? `${Number(o.accepted_quantity)} ${it.unit}` : "–")
                              : q ? <b>{q} {it.unit}</b> : skip?.reason === "over_max_price" ? "Over maks-pris" : "Ikke nødvendig"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          );
        })}
        {req.status === "open" && (
          <div className="card">
            <h2>Lav det til en ordre</h2>
            <p>
              Varer for <b>{formatDkk(total)}</b> fra <b>{farmsInvolved}</b> {farmsInvolved === 1 ? "gård" : "gårde"}.
              {alloc.some((x) => x.missing > 0) && " Der mangler stadig noget – du kan vente på flere tilbud eller gå videre med det, der er."}
            </p>
            <p className="muted">Bagefter byder fragtmænd på leveringen, og du får én faktura. Gårdene får deres andel, når du har bekræftet leveringen.</p>
            <div className="row" style={{ flex: "none", gap: 12 }}>
              <form action={convertRequest} style={{ flex: "none" }}>
                <input type="hidden" name="request_id" value={req.id} />
                <button disabled={total === 0}>Opret samlet ordre</button>
              </form>
              <form action={cancelRequest} style={{ flex: "none" }}>
                <input type="hidden" name="request_id" value={req.id} />
                <ConfirmButton message="Annullér ønsket? Gårdenes tilbud bortfalder.">Annullér ønske</ConfirmButton>
              </form>
            </div>
          </div>
        )}
      </>
    );
  }

  // ── Farm: make or edit offers ────────────────────────────────────────────
  if (profile.role !== "farm") redirect("/app/marked");
  const { data: farm } = await sb.from("farms").select("id").eq("owner_id", user.id).maybeSingle();
  if (!farm) redirect("/app");
  const mine = (iid: string) => offers.find((o) => o.item_id === iid && o.farm_id === farm.id);
  return (
    <>
      {header}
      {items.map((it) => {
        const o = mine(it.id);
        const editable = req.status === "open" && (!o || o.status === "pending");
        return (
          <div className="card" key={it.id}>
            <h2>{it.product} · {it.quantity} {it.unit}</h2>
            {it.maxUnitPriceOre && <p className="muted">Køkkenets maks-pris: {formatDkk(it.maxUnitPriceOre)} pr. {it.unit}</p>}
            {o && !editable && (
              <p>
                Dit tilbud: {Number(o.quantity)} {it.unit} à {formatDkk(o.unit_price_ore)} –{" "}
                {o.status === "accepted" ? <b>accepteret: {Number(o.accepted_quantity)} {it.unit}</b> : o.status === "declined" ? "ikke valgt denne gang" : "afventer"}
              </p>
            )}
            {editable && (
              <form action={saveOffer}>
                <input type="hidden" name="request_id" value={req.id} />
                <input type="hidden" name="item_id" value={it.id} />
                <div className="row">
                  <div><label htmlFor={`q-${it.id}`}>Jeg kan levere ({it.unit})</label><input id={`q-${it.id}`} name="quantity" inputMode="decimal" required defaultValue={o ? String(Number(o.quantity)) : ""} placeholder={`op til ${it.quantity}`} /></div>
                  <div><label htmlFor={`p-${it.id}`}>Pris pr. {it.unit} (kr.)</label><input id={`p-${it.id}`} name="price" inputMode="decimal" required defaultValue={o ? String(o.unit_price_ore / 100).replace(".", ",") : ""} /></div>
                  <div><label htmlFor={`n-${it.id}`}>Note</label><input id={`n-${it.id}`} name="note" defaultValue={o?.note ?? ""} placeholder="Sort, kvalitet …" /></div>
                </div>
                <button>{o ? "Opdatér tilbud" : "Send tilbud"}</button>
              </form>
            )}
            {editable && o && (
              <form action={withdrawOffer}>
                <input type="hidden" name="request_id" value={req.id} />
                <input type="hidden" name="offer_id" value={o.id} />
                <button className="secondary">Træk tilbud tilbage</button>
              </form>
            )}
          </div>
        );
      })}
    </>
  );
}
