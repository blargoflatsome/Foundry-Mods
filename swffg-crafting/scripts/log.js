// Crafting log storage: a "Crafting Log" journal entry with one page per character (spec: Crafting log).
// Players can't create journal entries, so each entry waits in the player's user flags and the active GM's client
// writes it, prompted by the module socket and again whenever a GM connects (spec: Phase 3 decisions, Log).
import { ID } from "./adapter.js";
import { COLUMNS } from "./logdata.js";

const SOCKET = `module.${ID}`;
const esc = (s) => Handlebars.escapeExpression(String(s ?? ""));
const isActiveGM = () => game.user.isGM && game.user === game.users.activeGM;
let busy = Promise.resolve();
// Entries this client wrote recently. The same GM can be connected in two windows, and both write the log; a stale
// write from the other window can drop an entry, so a dropped entry (or an undone regrouping) is written again.
const recent = new Map();
const RECENT_MS = 5 * 60 * 1000;

/** Socket listener and the GM's catch-up on load; called on ready. */
export function registerLog() {
  game.socket.on(SOCKET, (msg) => { if (msg?.type === "log") drain(); });
  // Another user's queue changed; this user's own entries are written by the client that queued them.
  Hooks.on("updateUser", (user, changes) => { if (user !== game.user && changes.flags?.[ID]?.queue?.length) drain(); });
  Hooks.on("updateJournalEntryPage", (page, changes) => heal(page, changes));
  Hooks.on("userConnected", (user, connected) => {
    if (connected && user.isGM && !game.user.isGM && queued().length) game.socket.emit(SOCKET, { type: "log" });
  });
  drain();
}

/** This user's entries still waiting for a GM. */
export function queued() {
  return game.user.getFlag(ID, "queue") ?? [];
}

/** Re-writes entries this client wrote that a later page update dropped or regrouped back. */
function heal(page, changes) {
  const list = changes.flags?.[ID]?.entries;
  const actorId = page.getFlag(ID, "actor");
  if (!list || !actorId || !isActiveGM()) return;
  const now = Date.now();
  for (const [id, r] of recent) if (now - r.t > RECENT_MS) recent.delete(id);
  const byId = new Map(list.map((e) => [e.id, e]));
  const lost = [...recent.values()].map((r) => r.entry).filter((e) => e.actorId === actorId
    && (!byId.has(e.id) || (e.relink ?? []).some((id) => byId.has(id) && byId.get(id).project !== e.project)));
  if (!lost.length) return;
  busy = busy.then(async () => { for (const e of lost) await writeEntry(e, true); }).catch((err) => console.error(`${ID} | crafting log`, err));
}

/** Queues a log entry and asks the active GM to write it. */
export async function writeLog(entry) {
  if (game.user.isGM) {
    // The GM writes straight away (the queue is for players, whose entries need a GM's client).
    busy = busy.then(() => writeEntry(entry)).catch((err) => console.error(`${ID} | crafting log`, err));
    return busy;
  }
  await game.user.update({ [`flags.${ID}.queue`]: [...queued(), entry] });
  if (!game.users.activeGM) return ui.notifications.info("No GM is connected: the crafting log entry is saved and will be written when a GM joins.");
  game.socket.emit(SOCKET, { type: "log" });
}

/** The log journal entry, or undefined before the first craft. */
export function logJournal() {
  return game.journal.find((j) => j.getFlag(ID, "log"));
}

/** Every log entry this user may see: journal pages they can observe. */
export function visibleEntries() {
  const journal = logJournal();
  if (!journal) return [];
  return journal.pages.filter((p) => p.testUserPermission(game.user, "OBSERVER")).flatMap((p) => p.getFlag(ID, "entries") ?? []);
}

/** Active GM only: writes every user's queued entries, one drain at a time. */
function drain() {
  if (!isActiveGM()) return busy;
  busy = busy.then(drainNow).catch((err) => console.error(`${ID} | crafting log`, err));
  return busy;
}

async function drainNow() {
  for (const user of game.users) {
    const queue = user.getFlag(ID, "queue") ?? [];
    if (!queue.length) continue;
    for (const entry of queue) await writeEntry(entry);
    const done = new Set(queue.map((e) => e.id));
    const left = (user.getFlag(ID, "queue") ?? []).filter((e) => !done.has(e.id)); // the player may have added more meanwhile
    await user.update({ [`flags.${ID}.queue`]: left });
  }
}

async function ensureJournal() {
  return logJournal() ?? JournalEntry.create({
    name: "Crafting Log",
    ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.LIMITED }, // each page sets who can read it
    flags: { [ID]: { log: true } },
  });
}

/** Page ownership: the character's owners read it, or everyone when the log is visible to all players. */
function pageOwnership(actorId) {
  const L = CONST.DOCUMENT_OWNERSHIP_LEVELS;
  const all = game.settings.get(ID, "logVisibility") === "all";
  const out = { default: all ? L.OBSERVER : L.NONE };
  const actor = game.actors.get(actorId);
  for (const user of game.users) {
    if (!user.isGM && actor?.testUserPermission(user, "OWNER")) out[user.id] = L.OBSERVER;
  }
  return out;
}

/**
 * Moves earlier stage entries under a finished project's name (spec: Phase 4, "The log groups entries by project").
 * Vehicle components are logged under their own names because they can be built before anyone knows the vehicle.
 */
async function relink(journal, ids, project) {
  for (const page of journal.pages) {
    const entries = page.getFlag(ID, "entries") ?? [];
    if (!entries.some((e) => ids.includes(e.id) && e.project !== project)) continue;
    const next = entries.map((e) => (ids.includes(e.id) ? { ...e, project } : e));
    await page.update({ "text.content": pageHTML(next), [`flags.${ID}.entries`]: next });
  }
}

async function writeEntry(entry, healing = false) {
  recent.set(entry.id, { entry, t: healing ? recent.get(entry.id)?.t ?? Date.now() : Date.now() });
  const journal = await ensureJournal();
  if (entry.relink?.length) await relink(journal, entry.relink, entry.project);
  const page = journal.pages.find((p) => p.getFlag(ID, "actor") === entry.actorId);
  if (!page) {
    await journal.createEmbeddedDocuments("JournalEntryPage", [{
      name: entry.actor, type: "text", ownership: pageOwnership(entry.actorId),
      text: { content: pageHTML([entry]) }, flags: { [ID]: { actor: entry.actorId, entries: [entry] } },
    }]);
    return;
  }
  const entries = page.getFlag(ID, "entries") ?? [];
  if (entries.some((e) => e.id === entry.id)) return; // already written by an earlier drain
  entries.push(entry);
  await page.update({ name: entry.actor, ownership: pageOwnership(entry.actorId), "text.content": pageHTML(entries), [`flags.${ID}.entries`]: entries });
}

/** GM: re-applies page ownership after the visibility setting or a character's owners change. */
export async function syncPageOwnership() {
  const journal = logJournal();
  if (!journal || !isActiveGM()) return;
  await journal.updateEmbeddedDocuments("JournalEntryPage", journal.pages.map((p) => ({ _id: p.id, ownership: pageOwnership(p.getFlag(ID, "actor")) })));
}

const PAGE_COLUMNS = ["date", "item", "project", "template", "skill", "difficulty", "pool", "features", "parts", "deducted", "refund", "value", "hours", "outcome", "learned"];

/** The page's readable history, newest first, so the log reads without the module. */
function pageHTML(entries) {
  const labels = Object.fromEntries(COLUMNS);
  const cell = (e, k) => {
    if (k === "item") return e.itemUuid ? `@UUID[${e.itemUuid}]{${esc(e.item.replace(/[[\]{}]/g, ""))}}${e.copies > 1 ? ` ×${e.copies}` : ""}` : esc(e.item);
    if (k === "date") return `${esc(e.date)} ${esc(e.time)}<br>Game day ${esc(e.gameDay)}<br>${esc(e.user)}`;
    if (k === "pool") return `${esc(e.pool)}<br>${e.success} S, ${e.advantage} A, ${e.triumph} T, ${e.threat} Th, ${e.despair} D`;
    if (k === "difficulty") return `${esc(e.difficulty)}${e.schematics ? ` (${e.schematics} schematic${e.schematics > 1 ? "s" : ""})` : ""}`;
    return esc(e[k]);
  };
  const head = PAGE_COLUMNS.map((k) => `<th>${k === "pool" ? "Roll" : esc(labels[k])}</th>`).join("");
  const rows = [...entries].reverse().map((e) => `<tr>${PAGE_COLUMNS.map((k) => `<td>${cell(e, k)}</td>`).join("")}</tr>`).join("");
  return `<p>Crafting history, newest first. Open the Crafting log window to sort, filter or export.</p><table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`;
}
