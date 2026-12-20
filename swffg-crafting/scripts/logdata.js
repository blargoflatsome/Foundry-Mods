// Crafting log entries: columns, sorting, filtering and CSV. No Foundry document calls (spec: Crafting log).

/** Template categories and their labels, in menu order. */
export const CATEGORIES = {
  armor: "Armor", melee: "Brawl and Melee", ranged: "Ranged", ordnance: "Bombs", gadget: "Gadgets", cybernetic: "Cybernetics", attachment: "Attachments", code: "Code",
  lightsaber: "Lightsabers", chassis: "Droid chassis", directive: "Droid directives", frame: "Vehicle frames", engine: "Vehicle engines",
  hull: "Vehicle hulls", assembly: "Vehicle assembly", eqvehicle: "Equipment-scale vehicles",
};
/** Log-only categories: Mods checks and project summaries (spec: Phase 4). */
export const LOG_CATEGORIES = { ...CATEGORIES, mod: "Mods", project: "Project summaries" };

/** Log columns in display and CSV order: [key, label]. */
export const COLUMNS = [
  ["date", "Date"], ["time", "Time"], ["gameDay", "Game day"], ["actor", "Character"], ["user", "Player"],
  ["item", "Item"], ["project", "Project"], ["copies", "Copies"], ["template", "Template"], ["categoryLabel", "Category"], ["skill", "Skill"],
  ["difficulty", "Difficulty"], ["schematics", "Schematics used"], ["pool", "Dice pool"], ["success", "Success"],
  ["advantage", "Advantage"], ["triumph", "Triumph"], ["threat", "Threat"], ["despair", "Despair"],
  ["features", "Features"], ["parts", "Material cost"], ["deducted", "Credits deducted"], ["refund", "Credits back"],
  ["value", "Value"], ["hours", "Hours"], ["outcome", "Outcome"], ["learned", "Learned"],
];

const NUMERIC = new Set(["copies", "difficulty", "schematics", "success", "advantage", "triumph", "threat", "despair", "parts", "deducted", "refund", "value", "hours", "gameDay"]);

/** In-game day from world time in seconds (day 1 = world time 0); the system has no calendar. */
export function gameDay(seconds) {
  return Math.floor((Number(seconds) || 0) / 86400) + 1;
}

/** Entries sorted by a column; date sorts by date then time. Newest first by default. */
export function sortEntries(entries, key = "date", dir = "desc") {
  const sign = dir === "asc" ? 1 : -1;
  const val = (e) => (key === "date" ? `${e.date} ${e.time}` : e[key]);
  return [...entries].sort((a, b) => {
    const x = val(a);
    const y = val(b);
    const c = NUMERIC.has(key) ? (Number(x) || 0) - (Number(y) || 0) : String(x ?? "").localeCompare(String(y ?? ""));
    return c * sign;
  });
}

/** Entries matching the filters: { actor, category, project, from, to } where from/to are YYYY-MM-DD and empty means any. */
export function filterEntries(entries, { actor = "", category = "", project = "", from = "", to = "" } = {}) {
  return entries.filter((e) => (!actor || e.actorId === actor) && (!category || e.category === category)
    && (!project || e.project === project) && (!from || e.date >= from) && (!to || e.date <= to));
}

/** Date range presets for the log window, in menu order. */
export const RANGES = { week: "Last 7 days", month: "Last month", quarter: "Last 3 months", year: "Last 12 months", all: "All time", custom: "Custom dates" };

/** { from, to } as YYYY-MM-DD (local time) for a preset; to is empty (today and later). */
export function rangeDates(range, now = new Date()) {
  const d = new Date(now);
  if (range === "week") d.setDate(d.getDate() - 7);
  else if (range === "month") d.setMonth(d.getMonth() - 1);
  else if (range === "quarter") d.setMonth(d.getMonth() - 3);
  else if (range === "year") d.setFullYear(d.getFullYear() - 1);
  else return { from: "", to: "" };
  return { from: d.toLocaleDateString("en-CA"), to: "" };
}

/** One CSV field, quoted when it holds a comma, quote or line break (RFC 4180). */
function field(v) {
  const s = String(v ?? "");
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** CSV text of the entries, with a header row. */
export function toCSV(entries) {
  const rows = [COLUMNS.map(([, label]) => label), ...entries.map((e) => COLUMNS.map(([k]) => e[k]))];
  return rows.map((r) => r.map(field).join(",")).join("\r\n");
}
