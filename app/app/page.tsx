import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/supabase/server";
import { formatDkk } from "@/lib/money";
import PayoutSetup from "@/components/PayoutSetup";
import {
  chooseRole, createCarrier, createFarm, createOrder, createPlan, setCsaEnabled, togglePlan,
} from "./actions";

export const dynamic = "force-dynamic";

const STATUS: Record<string, string> = {
  open: "Åben", invoiced: "Faktureret", paid: "Betalt", delivered: "Leveret", settled: "Afregnet", cancelled: "Annulleret",
  pending: "Afventer betaling", transferred: "Udbetalt", refunded: "Refunderet", expired: "Udløbet",
};

export default async function AppHome({ searchParams }: { searchParams: Promise<{ fejl?: string }> }) {
  const me = await currentUser();
  if (!me) redirect("/login");
  const { fejl } = await searchParams;
  const { sb, profile, user } = me;

  if (!profile) {
    return (
      <div className="card" style={{ maxWidth: 520 }}>
        <h1>Velkommen</h1>
        <p className="muted">Hvad bruger du Agelli til?</p>
        <form action={chooseRole}>
          <label htmlFor="display_name">Dit navn</label>
          <input id="display_name" name="display_name" required />
          <label htmlFor="role">Jeg er</label>
          <select id="role" name="role" required>
            <option value="farm">Landmand / gård</option>
            <option value="buyer">Køkken / restaurant</option>
            <option value="carrier">Fragtmand</option>
          </select>
          <button>Fortsæt</button>
        </form>
        {fejl && <div className="notice">{fejl}</div>}
      </div>
    );
  }

  const err = fejl ? <div className="notice">{fejl}</div> : null;

  // ── Farm ───────────────────────────────────────────────────────────────
  if (profile.role === "farm") {
    const { data: farm } = await sb.from("farms").select("*").eq("owner_id", user.id).maybeSingle();
    if (!farm) {
      return (
        <div className="card" style={{ maxWidth: 560 }}>
          <h1>Opret din gård</h1>
          {err}
          <form action={createFarm}>
            <label htmlFor="name">Gårdens navn</label>
            <input id="name" name="name" required />
            <label htmlFor="slug">Webadresse (agelli…/g/<b>dit-navn</b>)</label>
            <input id="slug" name="slug" required pattern="[a-z0-9\-]{3,60}" placeholder="fx bornholmer-mark" />
            <label htmlFor="location">Sted</label>
            <input id="location" name="location" placeholder="fx Østermarie, Bornholm" />
            <label htmlFor="description">Om gården</label>
            <textarea id="description" name="description" />
            <button>Opret gård</button>
          </form>
        </div>
      );
    }
    const [{ data: plans }, { data: members }, { data: lines }] = await Promise.all([
      sb.from("csa_plans").select("*").eq("farm_id", farm.id).order("created_at"),
      sb.from("csa_memberships").select("*").eq("farm_id", farm.id).order("created_at", { ascending: false }).limit(50),
      sb.from("order_lines").select("*, order:orders(id,title,status,delivery_date)").eq("farm_id", farm.id).order("created_at", { ascending: false }).limit(30),
    ]);
    return (
      <>
        <h1>{farm.name}</h1>
        <p className="muted">{farm.location}</p>
        {err}
        <div className="card">
          <h2>Marker og sædskifte</h2>
          <p className="muted">Tegn dine marker på kortet, læg dyrkningsplanen og registrér høst.</p>
          <Link className="btn" href="/app/marker">Gå til marker</Link>
        </div>
        <div className="card">
          <h2>Markedsplads</h2>
          <p className="muted">Køkkener, der søger råvarer. Byd ind på det, du kan levere.</p>
          <Link className="btn" href="/app/marked">Se ønsker</Link>
        </div>
        <div className="card">
          <h2>Udbetalinger</h2>
          <PayoutSetup ready={farm.payouts_ready} />
        </div>

        <div className="card">
          <h2>CSA</h2>
          <form action={setCsaEnabled}>
            <input type="hidden" name="enabled" value={farm.csa_enabled ? "0" : "1"} />
            <p>
              {farm.csa_enabled ? (
                <>CSA er slået til. Din side: <Link href={`/g/${farm.slug}`}>/g/{farm.slug}</Link></>
              ) : (
                "CSA er slået fra."
              )}
            </p>
            <button className="secondary">{farm.csa_enabled ? "Slå CSA fra" : "Slå CSA til"}</button>
          </form>

          {farm.csa_enabled && (
            <>
              <h3>Andele</h3>
              <table>
                <thead><tr><th>Andel</th><th>Sæson</th><th className="num">Pris</th><th className="num">Pladser</th><th></th></tr></thead>
                <tbody>
                  {(plans ?? []).map((p) => (
                    <tr key={p.id}>
                      <td>{p.name}</td><td>{p.season}</td><td className="num">{formatDkk(p.price_ore)}</td><td className="num">{p.capacity}</td>
                      <td>
                        <form action={togglePlan}>
                          <input type="hidden" name="plan_id" value={p.id} />
                          <input type="hidden" name="active" value={p.active ? "0" : "1"} />
                          <button className="secondary" style={{ marginTop: 0 }}>{p.active ? "Luk salg" : "Åbn salg"}</button>
                        </form>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <form action={createPlan}>
                <div className="row">
                  <div><label htmlFor="pname">Navn</label><input id="pname" name="name" required placeholder="Grøntsagskasse, hel" /></div>
                  <div><label htmlFor="season">Sæson</label><input id="season" name="season" placeholder="Maj–oktober 2027" /></div>
                  <div><label htmlFor="price">Pris (kr.)</label><input id="price" name="price" required inputMode="decimal" placeholder="3200" /></div>
                  <div><label htmlFor="capacity">Pladser</label><input id="capacity" name="capacity" type="number" min="1" defaultValue={30} /></div>
                </div>
                <label htmlFor="pdesc">Betingelser og indhold</label>
                <textarea id="pdesc" name="description" placeholder="Hvad får medlemmet, hvornår og hvor afhentes det?" />
                <button>Tilføj andel</button>
              </form>

              <h3>Medlemmer</h3>
              <table>
                <thead><tr><th>Navn</th><th>E-mail</th><th className="num">Beløb</th><th>Status</th></tr></thead>
                <tbody>
                  {(members ?? []).map((m) => (
                    <tr key={m.id}><td>{m.member_name}</td><td>{m.member_email}</td><td className="num">{formatDkk(m.amount_ore)}</td><td>{STATUS[m.status]}</td></tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>

        <div className="card">
          <h2>Bestillinger fra køkkener</h2>
          <table>
            <thead><tr><th>Ordre</th><th>Vare</th><th className="num">Mængde</th><th>Status</th></tr></thead>
            <tbody>
              {(lines ?? []).map((l: any) => (
                <tr key={l.id}>
                  <td><Link href={`/app/orders/${l.order.id}`}>{l.order.title}</Link></td>
                  <td>{l.description}</td><td className="num">{l.quantity} {l.unit}</td><td>{STATUS[l.order.status]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </>
    );
  }

  // ── Carrier ─────────────────────────────────────────────────────────────
  if (profile.role === "carrier") {
    const { data: carrier } = await sb.from("carriers").select("*").eq("owner_id", user.id).maybeSingle();
    if (!carrier) {
      return (
        <div className="card" style={{ maxWidth: 520 }}>
          <h1>Opret fragtprofil</h1>
          {err}
          <form action={createCarrier}>
            <label htmlFor="name">Firmanavn</label>
            <input id="name" name="name" required />
            <button>Opret</button>
          </form>
        </div>
      );
    }
    const { data: orders } = await sb.from("orders").select("*").order("delivery_date", { ascending: true }).limit(50);
    return (
      <>
        <h1>{carrier.name}</h1>
        {err}
        <div className="card"><h2>Udbetalinger</h2><PayoutSetup ready={carrier.payouts_ready} /></div>
        <div className="card">
          <h2>Leveringer</h2>
          <table>
            <thead><tr><th>Ordre</th><th>Dato</th><th>Status</th></tr></thead>
            <tbody>
              {(orders ?? []).map((o) => (
                <tr key={o.id}>
                  <td><Link href={`/app/orders/${o.id}`}>{o.title}</Link></td><td>{o.delivery_date ?? "–"}</td>
                  <td>{o.carrier_id === carrier.id ? <span className="pill">Din levering · {STATUS[o.status]}</span> : "Åben for bud"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </>
    );
  }

  // ── Buyer (kitchen / restaurant) ────────────────────────────────────────
  const [{ data: orders }, { data: farms }] = await Promise.all([
    sb.from("orders").select("*").eq("buyer_id", user.id).order("created_at", { ascending: false }),
    sb.from("farms").select("id,name").eq("payouts_ready", true).order("name"),
  ]);
  return (
    <>
      <h1>Bestillinger</h1>
      {err}
      <div className="card">
        <h2>Markedsplads</h2>
        <p className="muted">Slå et ønske op, så byder gårdene ind – dine favoritgårde først. Det samler sig til én ordre og én faktura.</p>
        <Link className="btn" href="/app/marked">Gå til markedspladsen</Link>
      </div>
      <div className="card">
        <h2>Mine bestillinger</h2>
        <table>
          <thead><tr><th>Ordre</th><th>Levering</th><th>Status</th></tr></thead>
          <tbody>
            {(orders ?? []).map((o) => (
              <tr key={o.id}><td><Link href={`/app/orders/${o.id}`}>{o.title}</Link></td><td>{o.delivery_date ?? "–"}</td><td>{STATUS[o.status]}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card">
        <h2>Ny bestilling direkte (uden markedsplads)</h2>
        <p className="muted">Vælg varer fra flere gårde. Fragtmænd byder på leveringen, og du får én faktura.</p>
        {(farms ?? []).length === 0 && <div className="notice">Ingen gårde har sat udbetalinger op endnu.</div>}
        <form action={createOrder}>
          <div className="row">
            <div><label htmlFor="title">Titel</label><input id="title" name="title" required placeholder="Grønt til weekendmenu" /></div>
            <div><label htmlFor="delivery_date">Leveringsdato</label><input id="delivery_date" name="delivery_date" type="date" /></div>
          </div>
          {[0, 1, 2, 3, 4].map((i) => (
            <div className="row" key={i}>
              <div>
                <label htmlFor={`farm_${i}`}>Gård</label>
                <select id={`farm_${i}`} name={`farm_${i}`} defaultValue="">
                  <option value="">–</option>
                  {(farms ?? []).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                </select>
              </div>
              <div><label htmlFor={`desc_${i}`}>Vare</label><input id={`desc_${i}`} name={`desc_${i}`} /></div>
              <div><label htmlFor={`qty_${i}`}>Mængde</label><input id={`qty_${i}`} name={`qty_${i}`} inputMode="decimal" /></div>
              <div><label htmlFor={`unit_${i}`}>Enhed</label><input id={`unit_${i}`} name={`unit_${i}`} defaultValue="kg" /></div>
              <div><label htmlFor={`price_${i}`}>Pris/enhed (kr.)</label><input id={`price_${i}`} name={`price_${i}`} inputMode="decimal" /></div>
            </div>
          ))}
          <button>Opret bestilling</button>
        </form>
      </div>
    </>
  );
}
