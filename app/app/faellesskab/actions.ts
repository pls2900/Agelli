"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { currentUser } from "@/lib/supabase/server";
import { TAGS, copenhagenLocalToIso } from "@/lib/community";

const str = (f: FormData, k: string, max = 10000) => String(f.get(k) ?? "").trim().slice(0, max);

async function me() {
  const u = await currentUser();
  if (!u?.profile) redirect("/login");
  return u;
}
function fail(path: string, msg: string): never {
  const [p, hash] = path.split("#");
  redirect(`${p}?fejl=${encodeURIComponent(msg)}${hash ? "#" + hash : ""}`);
}
const BASE = "/app/faellesskab";

export async function createTopic(form: FormData) {
  const { sb } = await me();
  const title = str(form, "title", 200);
  const tag = str(form, "tag");
  if (title.length < 3) fail(BASE, "Skriv en overskrift på mindst 3 tegn");
  const { data, error } = await sb
    .from("topics")
    .insert({ title, body: str(form, "body"), tag: tag in TAGS ? tag : "andet" })
    .select("id")
    .single();
  if (error || !data) fail(BASE, error?.message ?? "Kunne ikke oprette spørgsmålet");
  redirect(`${BASE}/${data.id}`);
}

export async function updateTopic(form: FormData) {
  const { sb } = await me();
  const id = str(form, "id");
  const tag = str(form, "tag");
  const { error } = await sb.from("topics").update({ title: str(form, "title", 200), body: str(form, "body"), tag: tag in TAGS ? tag : "andet" }).eq("id", id);
  if (error) fail(`${BASE}/${id}`, error.message);
  revalidatePath(`${BASE}/${id}`);
  redirect(`${BASE}/${id}`);
}

export async function deleteTopic(form: FormData) {
  const { sb } = await me();
  await sb.from("topics").delete().eq("id", str(form, "id"));
  revalidatePath(BASE);
  redirect(BASE);
}

export async function createAnswer(form: FormData) {
  const { sb } = await me();
  const topicId = str(form, "topic_id");
  const body = str(form, "body");
  if (!body) fail(`${BASE}/${topicId}`, "Skriv et svar");
  const { error } = await sb.from("answers").insert({ topic_id: topicId, body });
  if (error) fail(`${BASE}/${topicId}`, error.message);
  revalidatePath(`${BASE}/${topicId}`);
  redirect(`${BASE}/${topicId}#svar`);
}

export async function updateAnswer(form: FormData) {
  const { sb } = await me();
  const topicId = str(form, "topic_id");
  const { error } = await sb.from("answers").update({ body: str(form, "body") }).eq("id", str(form, "id"));
  if (error) fail(`${BASE}/${topicId}`, error.message);
  revalidatePath(`${BASE}/${topicId}`);
  redirect(`${BASE}/${topicId}`);
}

export async function deleteAnswer(form: FormData) {
  const { sb } = await me();
  const topicId = str(form, "topic_id");
  await sb.from("answers").delete().eq("id", str(form, "id"));
  revalidatePath(`${BASE}/${topicId}`);
  redirect(`${BASE}/${topicId}`);
}

export async function toggleHelpful(form: FormData) {
  const { sb, user } = await me();
  const topicId = str(form, "topic_id");
  const answerId = str(form, "answer_id");
  const { error } =
    form.get("on") === "1"
      ? await sb.from("answer_votes").insert({ answer_id: answerId, user_id: user.id })
      : await sb.from("answer_votes").delete().eq("answer_id", answerId).eq("user_id", user.id);
  if (error && !error.message.includes("duplicate")) fail(`${BASE}/${topicId}`, error.message);
  revalidatePath(`${BASE}/${topicId}`);
}

export async function markSolved(form: FormData) {
  const { sb } = await me();
  const topicId = str(form, "topic_id");
  const answerId = str(form, "answer_id") || null;
  const { error } = await sb.from("topics").update({ solved_answer_id: answerId }).eq("id", topicId);
  if (error) fail(`${BASE}/${topicId}`, error.message);
  revalidatePath(`${BASE}/${topicId}`);
}

export async function createEvent(form: FormData) {
  const { sb } = await me();
  const startsAt = copenhagenLocalToIso(str(form, "starts_at"));
  if (!startsAt || new Date(startsAt) < new Date()) fail(BASE, "Vælg et tidspunkt i fremtiden");
  const cap = Number(str(form, "capacity"));
  const { error } = await sb.from("events").insert({
    title: str(form, "title", 200),
    starts_at: startsAt,
    place: str(form, "place", 200),
    description: str(form, "description", 5000),
    capacity: cap > 0 ? Math.floor(cap) : null,
  });
  if (error) fail(BASE, error.message.includes("check constraint") ? "Skriv en titel på mindst 3 tegn" : error.message);
  revalidatePath(BASE);
  redirect(`${BASE}#arrangementer`);
}

export async function deleteEvent(form: FormData) {
  const { sb } = await me();
  await sb.from("events").delete().eq("id", str(form, "id"));
  revalidatePath(BASE);
  redirect(`${BASE}#arrangementer`);
}

export async function toggleSignup(form: FormData) {
  const { sb, user } = await me();
  const eventId = str(form, "event_id");
  const { error } =
    form.get("on") === "1"
      ? await sb.from("event_signups").insert({ event_id: eventId })
      : await sb.from("event_signups").delete().eq("event_id", eventId).eq("user_id", user.id);
  if (error && !error.message.includes("duplicate")) fail(`${BASE}#arrangementer`, error.message.includes("fuldt") ? "Arrangementet er fuldt" : error.message);
  revalidatePath(BASE);
}
