import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { currentUser } from "@/lib/supabase/server";
import { ROLE_DA, TAGS, ago } from "@/lib/community";
import ConfirmButton from "@/components/ConfirmButton";
import { createAnswer, deleteAnswer, deleteTopic, markSolved, toggleHelpful, updateAnswer, updateTopic } from "../actions";

export const dynamic = "force-dynamic";

const byline = (x: { author_name: string; author_farm: string; author_role: string }) =>
  `${x.author_name}${x.author_farm ? `, ${x.author_farm}` : ` (${ROLE_DA[x.author_role] ?? ""})`}`;

export default async function Topic({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ fejl?: string; ret?: string }> }) {
  const me = await currentUser();
  if (!me?.profile) redirect("/login");
  const { sb, user } = me;
  const { id } = await params;
  const sp = await searchParams;

  const { data: t } = await sb.from("topics").select("*").eq("id", id).maybeSingle();
  if (!t) notFound();
  const [{ data: ans }, { data: votes }] = await Promise.all([
    sb.from("answers").select("*").eq("topic_id", id).order("created_at"),
    sb.from("answer_votes").select("answer_id").eq("user_id", user.id),
  ]);
  const voted = new Set((votes ?? []).map((v) => v.answer_id));
  const isAuthor = t.author_id === user.id;
  // Solved answer first, then most helpful, then oldest.
  const answers = [...(ans ?? [])].sort(
    (a, b) => Number(b.id === t.solved_answer_id) - Number(a.id === t.solved_answer_id) || b.helpful_count - a.helpful_count || a.created_at.localeCompare(b.created_at),
  );

  return (
    <>
      <nav className="sub"><Link href="/app/faellesskab">← Fællesskab</Link></nav>
      {sp.fejl && <div className="notice">{sp.fejl}</div>}

      {sp.ret === "spm" && isAuthor ? (
        <form action={updateTopic} className="card">
          <input type="hidden" name="id" value={t.id} />
          <label htmlFor="title">Overskrift</label><input id="title" name="title" defaultValue={t.title} required minLength={3} />
          <label htmlFor="tag">Emne</label>
          <select id="tag" name="tag" defaultValue={t.tag}>{Object.entries(TAGS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <label htmlFor="body">Tekst</label><textarea id="body" name="body" rows={6} defaultValue={t.body} />
          <button>Gem</button> <Link className="btn secondary" href={`/app/faellesskab/${t.id}`}>Annullér</Link>
        </form>
      ) : (
        <div className="card">
          <p className="muted" style={{ margin: 0 }}>
            <span className="pill ghost">{TAGS[t.tag]}</span> {t.solved_answer_id && <span className="pill">✓ Løst</span>}
          </p>
          <h1 style={{ marginTop: 8 }}>{t.title}</h1>
          <p className="muted">{byline(t)} · {ago(t.created_at)}{t.updated_at > t.created_at ? " · redigeret" : ""}</p>
          {t.body && <p style={{ whiteSpace: "pre-line" }}>{t.body}</p>}
          {isAuthor && (
            <div className="row" style={{ gap: 8, flex: "none" }}>
              <Link className="btn secondary" href={`/app/faellesskab/${t.id}?ret=spm`}>Ret</Link>
              <form action={deleteTopic} style={{ flex: "none" }}>
                <input type="hidden" name="id" value={t.id} />
                <ConfirmButton message="Slet spørgsmålet og alle svar?" style={{ marginTop: 12 }}>Slet</ConfirmButton>
              </form>
            </div>
          )}
        </div>
      )}

      <h2 id="svar">{answers.length} {answers.length === 1 ? "svar" : "svar"}</h2>
      {answers.map((a) => {
        const mine = a.author_id === user.id;
        const solved = a.id === t.solved_answer_id;
        return (
          <div key={a.id} className={`card answer${solved ? " solved" : ""}`}>
            {solved && <p className="ok" style={{ margin: "0 0 8px" }}>✓ Spørgeren markerede dette svar som løsningen</p>}
            {sp.ret === a.id && mine ? (
              <form action={updateAnswer}>
                <input type="hidden" name="id" value={a.id} /><input type="hidden" name="topic_id" value={t.id} />
                <textarea name="body" rows={5} defaultValue={a.body} required aria-label="Ret svar" />
                <button>Gem</button> <Link className="btn secondary" href={`/app/faellesskab/${t.id}`}>Annullér</Link>
              </form>
            ) : (
              <p style={{ whiteSpace: "pre-line", marginTop: 0 }}>{a.body}</p>
            )}
            <p className="muted" style={{ fontSize: 14 }}>{byline(a)} · {ago(a.created_at)}{a.updated_at > a.created_at ? " · redigeret" : ""}</p>
            <div className="row" style={{ gap: 8, flex: "none", alignItems: "center" }}>
              {!mine ? (
                <form action={toggleHelpful} style={{ flex: "none" }}>
                  <input type="hidden" name="topic_id" value={t.id} /><input type="hidden" name="answer_id" value={a.id} />
                  <input type="hidden" name="on" value={voted.has(a.id) ? "0" : "1"} />
                  <button className={voted.has(a.id) ? "" : "secondary"} style={{ marginTop: 0 }}>👍 Hjælpsom · {a.helpful_count}</button>
                </form>
              ) : (
                <span className="muted" style={{ fontSize: 14 }}>👍 {a.helpful_count}</span>
              )}
              {isAuthor && (
                <form action={markSolved} style={{ flex: "none" }}>
                  <input type="hidden" name="topic_id" value={t.id} /><input type="hidden" name="answer_id" value={solved ? "" : a.id} />
                  <button className="secondary" style={{ marginTop: 0 }}>{solved ? "Fjern som løsning" : "✓ Markér som løsning"}</button>
                </form>
              )}
              {mine && (
                <>
                  <Link className="btn secondary" style={{ marginTop: 0 }} href={`/app/faellesskab/${t.id}?ret=${a.id}`}>Ret</Link>
                  <form action={deleteAnswer} style={{ flex: "none" }}>
                    <input type="hidden" name="id" value={a.id} /><input type="hidden" name="topic_id" value={t.id} />
                    <ConfirmButton message="Slet dit svar?" style={{ marginTop: 0 }}>Slet</ConfirmButton>
                  </form>
                </>
              )}
            </div>
          </div>
        );
      })}

      <form action={createAnswer} className="card">
        <input type="hidden" name="topic_id" value={t.id} />
        <h2>Dit svar</h2>
        <textarea name="body" rows={4} required placeholder="Del hvad der har virket for dig …" aria-label="Dit svar" />
        <button>Svar</button>
      </form>
    </>
  );
}
