import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/supabase/server";
import { ROLE_DA, TAGS, ago, fmtWhen, likeTerm } from "@/lib/community";
import ConfirmButton from "@/components/ConfirmButton";
import { createEvent, createTopic, deleteEvent, toggleSignup } from "./actions";

export const dynamic = "force-dynamic";

export default async function Community({ searchParams }: { searchParams: Promise<{ emne?: string; q?: string; fejl?: string; ubesvaret?: string }> }) {
  const me = await currentUser();
  if (!me?.profile) redirect("/login");
  const { sb, user } = me;
  const sp = await searchParams;
  const emne = sp.emne && sp.emne in TAGS ? sp.emne : "";
  const q = (sp.q ?? "").trim().slice(0, 100);

  let topicsQ = sb.from("topics").select("id,title,tag,author_name,author_role,author_farm,answer_count,solved_answer_id,last_activity_at").order("last_activity_at", { ascending: false }).limit(50);
  if (emne) topicsQ = topicsQ.eq("tag", emne);
  if (sp.ubesvaret) topicsQ = topicsQ.eq("answer_count", 0);
  if (q) topicsQ = topicsQ.or(`title.ilike.${likeTerm(q)},body.ilike.${likeTerm(q)}`);
  const [{ data: topics }, { data: events }, { data: mySignups }] = await Promise.all([
    topicsQ,
    sb.from("events").select("*").gte("starts_at", new Date(Date.now() - 6 * 3600_000).toISOString()).order("starts_at").limit(20),
    sb.from("event_signups").select("event_id").eq("user_id", user.id),
  ]);
  const signed = new Set((mySignups ?? []).map((s) => s.event_id));
  const { data: attendees } = await sb.from("event_signups").select("event_id,user_name").in("event_id", (events ?? []).filter((e) => e.author_id === user.id).map((e) => e.id));

  const filterLink = (params: Record<string, string>) => {
    const u = new URLSearchParams({ ...(emne ? { emne } : {}), ...(q ? { q } : {}), ...params });
    for (const [k, v] of [...u.entries()]) if (!v) u.delete(k);
    const s = u.toString();
    return `/app/faellesskab${s ? "?" + s : ""}`;
  };

  return (
    <>
      <nav className="sub"><Link href="/app">← Min side</Link></nav>
      <h1>Fællesskab</h1>
      <p className="muted">Spørg andre regenerative landmænd, del erfaringer, og mød hinanden i marken.</p>
      {sp.fejl && <div className="notice">{sp.fejl}</div>}

      <div className="community-grid">
        <div>
          <div className="card">
            <form className="row" style={{ alignItems: "end" }}>
              {emne && <input type="hidden" name="emne" value={emne} />}
              <div><label htmlFor="q">Søg</label><input id="q" name="q" defaultValue={q} placeholder="fx jordlopper, kompost, CSA-priser" /></div>
              <div style={{ flex: "0 0 auto" }}><button className="secondary">Søg</button></div>
            </form>
            <div className="chips-row">
              <Link className={`pill${!emne ? "" : " ghost"}`} href={filterLink({ emne: "" })}>Alle</Link>
              {Object.entries(TAGS).map(([k, v]) => (
                <Link key={k} className={`pill${emne === k ? "" : " ghost"}`} href={filterLink({ emne: k })}>{v}</Link>
              ))}
              <Link className={`pill${sp.ubesvaret ? " warn" : " ghost"}`} href={filterLink({ ubesvaret: sp.ubesvaret ? "" : "1" })}>Ubesvarede</Link>
            </div>
          </div>

          <div className="card">
            {(topics ?? []).length === 0 ? (
              <p className="muted">{q || emne ? "Ingen spørgsmål matcher." : "Ingen spørgsmål endnu – stil det første nedenfor."}</p>
            ) : (
              <div className="topic-list">
                {(topics ?? []).map((t) => (
                  <Link key={t.id} href={`/app/faellesskab/${t.id}`} className="topic">
                    <span className={`count${t.solved_answer_id ? " solved" : t.answer_count === 0 ? " none" : ""}`}>
                      <b>{t.answer_count}</b>{t.solved_answer_id ? "✓ løst" : t.answer_count === 1 ? "svar" : "svar"}
                    </span>
                    <span>
                      <span className="title">{t.title}</span>
                      <span className="meta">
                        {TAGS[t.tag]} · {t.author_name}{t.author_farm ? `, ${t.author_farm}` : ` (${ROLE_DA[t.author_role] ?? ""})`} · {ago(t.last_activity_at)}
                      </span>
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </div>

          <form action={createTopic} className="card">
            <h2>Stil et spørgsmål</h2>
            <div className="row">
              <div style={{ flex: 3 }}><label htmlFor="title">Overskrift</label><input id="title" name="title" required minLength={3} maxLength={200} placeholder="fx Hvordan holder I jordlopper væk fra kålen?" /></div>
              <div><label htmlFor="tag">Emne</label>
                <select id="tag" name="tag" defaultValue={emne || "andet"}>{Object.entries(TAGS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
              </div>
            </div>
            <label htmlFor="body">Beskriv det</label>
            <textarea id="body" name="body" rows={4} placeholder="Jordtype, afgrøde, hvad du har prøvet …" />
            <button>Del spørgsmål</button>
          </form>
        </div>

        <aside id="arrangementer">
          <div className="card">
            <h2>Arrangementer</h2>
            {(events ?? []).length === 0 && <p className="muted">Ingen kommende arrangementer.</p>}
            <div className="list">
              {(events ?? []).map((e) => {
                const on = signed.has(e.id);
                const full = e.capacity != null && e.signup_count >= e.capacity && !on;
                const mine = e.author_id === user.id;
                const who = (attendees ?? []).filter((a) => a.event_id === e.id).map((a) => a.user_name);
                return (
                  <div key={e.id} className="event">
                    <p className="muted" style={{ margin: 0, fontSize: 13 }}>{fmtWhen(e.starts_at)}{e.place ? ` · ${e.place}` : ""}</p>
                    <p style={{ margin: "2px 0", fontWeight: 600 }}>{e.title}</p>
                    {e.description && <p style={{ margin: "2px 0", whiteSpace: "pre-line", fontSize: 14 }}>{e.description}</p>}
                    <p className="muted" style={{ margin: "2px 0", fontSize: 13 }}>
                      Arrangør: {e.author_name}{e.author_farm ? `, ${e.author_farm}` : ""} · {e.signup_count}{e.capacity ? ` af ${e.capacity}` : ""} tilmeldt
                    </p>
                    <div className="row" style={{ gap: 8, flex: "none" }}>
                      <form action={toggleSignup} style={{ flex: "none" }}>
                        <input type="hidden" name="event_id" value={e.id} />
                        <input type="hidden" name="on" value={on ? "0" : "1"} />
                        <button className={on ? "secondary" : ""} disabled={full} style={{ marginTop: 6 }}>{on ? "✓ Tilmeldt – afmeld" : full ? "Fuldt" : "Tilmeld"}</button>
                      </form>
                      {mine && (
                        <form action={deleteEvent} style={{ flex: "none" }}>
                          <input type="hidden" name="id" value={e.id} />
                          <ConfirmButton message="Aflys og slet arrangementet?" style={{ marginTop: 6 }}>Aflys</ConfirmButton>
                        </form>
                      )}
                    </div>
                    {mine && who.length > 0 && <p className="muted" style={{ fontSize: 13 }}>Tilmeldte: {who.join(", ")}</p>}
                  </div>
                );
              })}
            </div>
          </div>
          <form action={createEvent} className="card">
            <h2>Nyt arrangement</h2>
            <label htmlFor="etitle">Titel</label><input id="etitle" name="title" required minLength={3} placeholder="fx Markvandring: dækafgrøder" />
            <label htmlFor="starts_at">Tidspunkt</label><input id="starts_at" name="starts_at" type="datetime-local" required />
            <label htmlFor="place">Sted</label><input id="place" name="place" placeholder="fx Kildegården, Østermarie" />
            <label htmlFor="capacity">Max deltagere (valgfrit)</label><input id="capacity" name="capacity" type="number" min={1} />
            <label htmlFor="description">Beskrivelse</label><textarea id="description" name="description" rows={3} />
            <button>Opret arrangement</button>
          </form>
        </aside>
      </div>
    </>
  );
}
