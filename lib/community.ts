export const TAGS: Record<string, string> = {
  jord: "Jord og kompost",
  afgroeder: "Afgrøder og sorter",
  skadedyr: "Skadedyr og sygdom",
  dyr: "Dyr",
  maskiner: "Redskaber og maskiner",
  salg: "Salg og CSA",
  andet: "Andet",
};
export const ROLE_DA: Record<string, string> = { farm: "Landmand", buyer: "Køkken", carrier: "Fragt" };

export function ago(iso: string, now = new Date()): string {
  const s = Math.max(0, (now.getTime() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "lige nu";
  if (s < 3600) return `${Math.floor(s / 60)} min. siden`;
  if (s < 86400) return `${Math.floor(s / 3600)} t. siden`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)} d. siden`;
  return new Date(iso).toLocaleDateString("da-DK", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Copenhagen" });
}

export const fmtWhen = (iso: string) =>
  new Date(iso).toLocaleString("da-DK", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Copenhagen" });

/** Escapes % and _ so a search term is matched literally in ILIKE. */
export const likeTerm = (q: string) => `%${q.replace(/[\\%_]/g, (c) => "\\" + c)}%`;

/** datetime-local value (Danish wall time) → ISO with the right offset (handles summer time). */
export function copenhagenLocalToIso(local: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  // Offset of Copenhagen at that instant, in minutes.
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Copenhagen", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
    .formatToParts(new Date(guess));
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  const asIfUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"));
  const offset = (asIfUtc - guess) / 60000;
  return new Date(guess - offset * 60000).toISOString();
}
