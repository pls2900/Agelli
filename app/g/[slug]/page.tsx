import { notFound, redirect } from "next/navigation";
import { headers } from "next/headers";
import { supabaseAdmin, supabaseUser } from "@/lib/supabase/server";
import { supabaseRepo } from "@/lib/repo-supabase";
import { stripe } from "@/lib/stripe";
import { formatDkk } from "@/lib/money";
import { PaymentError, startCsaCheckout } from "@/lib/payments";

export const dynamic = "force-dynamic";

// Public CSA page generated for each farm that has switched CSA on.
async function signUp(form: FormData) {
  "use server";
  const slug = String(form.get("slug") ?? "");
  const name = String(form.get("name") ?? "").trim().slice(0, 120);
  const email = String(form.get("email") ?? "").trim().slice(0, 200);
  if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) redirect(`/g/${slug}?fejl=${encodeURIComponent("Udfyld navn og e-mail")}`);
  const h = await headers();
  const origin = process.env.NEXT_PUBLIC_SITE_URL || `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  let url: string;
  try {
    url = await startCsaCheckout(stripe(), supabaseRepo(supabaseAdmin()), { planId: String(form.get("plan_id")), name, email, origin });
  } catch (e) {
    const msg = e instanceof PaymentError ? e.message : "Noget gik galt – prøv igen";
    redirect(`/g/${slug}?fejl=${encodeURIComponent(msg)}`);
  }
  redirect(url);
}

export default async function CsaPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ tak?: string; fejl?: string }> }) {
  const { slug } = await params;
  const { tak, fejl } = await searchParams;
  const sb = await supabaseUser();
  const { data: farm } = await sb.from("farms").select("id,name,slug,location,description,csa_enabled").eq("slug", slug).maybeSingle();
  if (!farm || !farm.csa_enabled) notFound();
  const { data: plans } = await sb.from("csa_plans").select("*").eq("farm_id", farm.id).eq("active", true).order("price_ore");

  return (
    <>
      <h1>{farm.name}</h1>
      <p className="muted">{farm.location}</p>
      <p style={{ whiteSpace: "pre-line" }}>{farm.description}</p>
      {tak && <div className="ok">Tak! Din betaling er modtaget, og du er nu medlem. Du får en kvittering på mail.</div>}
      {fejl && <div className="notice">{fejl}</div>}
      <h2>Bliv medlem</h2>
      <p className="muted">
        Som CSA-medlem betaler du for sæsonen på forhånd og deler både høst og risiko med gården.
      </p>
      <div className="grid">
        {(plans ?? []).map((p) => (
          <div className="card" key={p.id}>
            <h2>{p.name}</h2>
            <p className="muted">{p.season}</p>
            <p style={{ fontSize: 24, fontWeight: 700, margin: "6px 0" }}>{formatDkk(p.price_ore)}</p>
            <p style={{ whiteSpace: "pre-line" }}>{p.description}</p>
            <form action={signUp}>
              <input type="hidden" name="slug" value={farm.slug} />
              <input type="hidden" name="plan_id" value={p.id} />
              <label htmlFor={`n_${p.id}`}>Navn</label>
              <input id={`n_${p.id}`} name="name" required />
              <label htmlFor={`e_${p.id}`}>E-mail</label>
              <input id={`e_${p.id}`} name="email" type="email" required />
              <button>Tilmeld og betal</button>
            </form>
          </div>
        ))}
      </div>
      {(plans ?? []).length === 0 && <p className="muted">Der er ingen åbne andele lige nu.</p>}
    </>
  );
}
