import { makeCombatClass } from "./initiative.js";
import { registerDiceMacro } from "./dice-macro.js";
import { registerAmmo, isConsumable } from "./ammo.js";
import { registerTalentFilter, refreshGroupHeads } from "./talent-filter.js";
import { registerTempBoost, patchCharacteristicPurchase } from "./temp-boost.js";
import { registerCarried, registerCarriedGroups, patchEncumbrance } from "./carried.js";
import { registerInitiativePips } from "./initiative-pips.js";
import { registerNesting, patchTransfer, revealContainers, canNest, fitsIn, containerOf, rootOf, CONTAINER } from "./nesting.js";

const ID = "swffg-table-fixes";
const SYSTEM_OK = /^1\.9\d\d$/; // tested on 1.906-1.910
let enabled = false;
let ammoOn = false;

Hooks.once("init", () => {
  game.settings.register(ID, "initiative", { name: "Fix initiative pool", hint: "Tracker initiative rolls the same full dice pool as the sheet skill roll, and rolled Force pips can be spent as Success from the chat card.", scope: "world", config: true, type: Boolean, default: true, requiresReload: true });
  game.settings.register(ID, "crewRole", { name: "Vehicle initiative uses the configured crew role", hint: "Instead of always looking for a crew member called \"Pilot\".", scope: "world", config: true, type: Boolean, default: false });
  game.settings.register(ID, "diceMacro", { name: "Dice pool macros", hint: "Adds a Macro handle to the dice pool window: drag it to the macro bar to reopen the same pool later.", scope: "world", config: true, type: Boolean, default: true, requiresReload: true });
  game.settings.register(ID, "sorting", { name: "Sortable item and talent lists", hint: "Adds a sort button to each sheet list (manual drag order or A-Z).", scope: "world", config: true, type: Boolean, default: true, requiresReload: true });
  game.settings.register(ID, "ammo", { name: "Ammo list", hint: "Moves single-use weapons (Limited Ammo 1, such as grenades and micro-rockets) into their own Ammo list with a quantity counter. At 0 the row greys out but stays on the sheet.", scope: "world", config: true, type: Boolean, default: true, requiresReload: true });
  game.settings.register(ID, "tempBoost", { name: "Temporary characteristic boosts", hint: "Adds Temp −/+ under each characteristic for talents and Force powers that raise it for a while. Rolls use the boosted value and the sheet shows your natural value.", scope: "world", config: true, type: Boolean, default: true, requiresReload: true });
  game.settings.register(ID, "carried", { name: "Carried toggle", hint: "Adds a Carried toggle to weapons, armour and gear. Items you leave behind don't count toward encumbrance, and each list can be grouped into Carried / Not Carried.", scope: "world", config: true, type: Boolean, default: true, requiresReload: true });
  game.settings.register(ID, "nesting", { name: "Gear inside gear", hint: "Drag a weapon, armour or gear onto another to put it inside, like a file into a folder. Needs Sortable item and talent lists.", scope: "world", config: true, type: Boolean, default: true, requiresReload: true });
  game.settings.register(ID, "talentFilter", { name: "Talent filter", hint: "Adds an Affects dropdown above the Talents list to show only talents that affect a kind of check or a skill.", scope: "world", config: true, type: Boolean, default: true, requiresReload: true });

  const v = game.system.version;
  if (game.system.id !== "starwarsffg" || !SYSTEM_OK.test(v)) {
    console.warn(`${ID} | Unsupported system version ${v}; module disabled.`);
    Hooks.once("ready", () => ui.notifications.warn(`SW FFG Table Fixes supports StarWarsFFG 1.9xx only (found ${v}). It is inactive.`));
    return;
  }
  enabled = true;
  if (game.settings.get(ID, "initiative")) {
    CONFIG.Combat.documentClass = makeCombatClass(CONFIG.Combat.documentClass);
    registerInitiativePips();
  }
  if (game.settings.get(ID, "diceMacro")) registerDiceMacro();
  if (game.settings.get(ID, "talentFilter")) registerTalentFilter();
  if (game.settings.get(ID, "carried")) { registerCarried(); patchEncumbrance(CONFIG.Actor.documentClass); } // before Ammo, so it copies the column
  if (game.settings.get(ID, "ammo")) registerAmmo();
  if (game.settings.get(ID, "carried")) registerCarriedGroups(); // after Ammo, so ammo rows are grouped too
  if (game.settings.get(ID, "nesting") && game.settings.get(ID, "sorting")) registerNesting((actor, item) => compareFor(actor, groupOf(item))); // last, so contents follow their container
  if (game.settings.get(ID, "tempBoost")) registerTempBoost();
});

Hooks.once("ready", async () => {
  if (!enabled) return;
  const { ActorSheetFFG } = await import("/systems/starwarsffg/modules/actors/actor-sheet-ffg.js");
  if (game.settings.get(ID, "tempBoost")) patchCharacteristicPurchase(ActorSheetFFG);
  if (!game.settings.get(ID, "sorting")) return;
  ammoOn = game.settings.get(ID, "ammo");
  patchSheet(ActorSheetFFG);
  if (game.settings.get(ID, "nesting")) patchTransfer(ActorSheetFFG);
});

const modeOf = (actor, key, dflt = "manual") => actor.getFlag(ID, "listSort")?.[key] ?? dflt;
const byName = (a, b) => (a.name ?? "").localeCompare(b.name ?? "");
const byNameDesc = (a, b) => byName(b, a);
const isName = (m) => m === "name" || m === "namedesc";
const bySort = (a, b) => (a.sort - b.sort) || byName(a, b);

// Ammo rows are weapons too, but get their own sort mode and order so the two lists sort independently.
const groupOf = (it) => (ammoOn && isConsumable(it) ? "ammo" : it.type);

const compareFor = (actor, group) => {
  const m = modeOf(actor, group);
  return m === "name" ? byName : m === "namedesc" ? byNameDesc : bySort;
};

function sortedItems(actor) {
  const groups = new Map();
  for (const it of actor.items) {
    const g = groupOf(it);
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(it);
  }
  const out = [];
  for (const [type, list] of groups) {
    list.sort(compareFor(actor, type));
    out.push(...list);
  }
  return out;
}

// Active (Out) > Active (Maneuver) > Active (Incidental) > Active > Passive
function actRank(t) {
  const a = String(t.activation ?? "");
  if (a.includes("Active")) return a.includes("Out") ? 0 : a.includes("Maneuver") ? 1 : a.includes("Incidental") ? 2 : 3;
  return a.includes("Passive") ? 4 : 5;
}
// specialization talents carry isForceTalent; loose talent items are looked up on the item
function isForce(actor, t) {
  return (t.isForceTalent ?? actor.items.get(t.itemId)?.system?.isForceTalent) ? 1 : 0;
}
function isConflict(actor, t) {
  return (t.isConflictTalent ?? actor.items.get(t.itemId)?.system?.isConflictTalent) ? 1 : 0;
}
// Group order: Force Talent first, then Conflict Talent, then everything else
function typeRank(actor, t) { return isForce(actor, t) ? 0 : isConflict(actor, t) ? 1 : 2; }
const typeLabel = (actor, t) => ["Force Talent", "Conflict Talent", "Talent"][typeRank(actor, t)];

const grouped = (actor) => modeOf(actor, "talentGroup", "off") === "on";

function sortedTalents(actor, list) {
  const out = sortedTalentsFlat(actor, list);
  // group by type: stable sort keeps the chosen order inside each group
  if (!grouped(actor)) return out;
  return out.slice().sort((a, b) => typeRank(actor, a) - typeRank(actor, b));
}

function sortedTalentsFlat(actor, list) {
  const mode = modeOf(actor, "talent", "system");
  if (mode === "name") return list.slice().sort(byName);
  if (mode === "namedesc") return list.slice().sort(byNameDesc);
  if (mode === "activationdesc") return list.slice().sort((a, b) => (actRank(b) - actRank(a)) || byName(a, b));
  if (mode === "activation") return list.slice().sort((a, b) => (actRank(a) - actRank(b)) || byName(a, b));
  if (mode === "manual") {
    const order = actor.getFlag(ID, "talentOrder") ?? [];
    const idx = (t) => { const i = order.indexOf(t.name); return i < 0 ? Infinity : i; };
    return list.slice().sort((a, b) => (idx(a) - idx(b)) || byName(a, b)); // Infinity-Infinity is NaN -> falls to name
  }
  return list;
}

function patchSheet(Sheet) {
  const origGetData = Sheet.prototype.getData;
  Sheet.prototype.getData = async function (...args) {
    const data = await origGetData.apply(this, args);
    try {
      data.items = sortedItems(this.actor);
      if (Array.isArray(data.talentList)) data.talentList = sortedTalents(this.actor, data.talentList);
    } catch (e) { console.error(`${ID} | sort failed`, e); }
    return data;
  };

  const origSort = Sheet.prototype._onSortItem;
  Sheet.prototype._onSortItem = async function (event, itemData) {
    const source = this.actor.items.get(itemData._id);
    const targetEl = event.target.closest("[data-item-id]");
    const target = targetEl && this.actor.items.get(targetEl.dataset.itemId);
    if (!source || !target || source.id === target.id || groupOf(source) !== groupOf(target)) return origSort.call(this, event, itemData);
    const group = groupOf(source);
    // dragging in an A-Z/Z-A list starts from the order on screen, then switches the list to Manual
    const mode = modeOf(this.actor, group);
    const list = this.actor.items.filter((i) => groupOf(i) === group).sort(compareFor(this.actor, group));
    const from = list.findIndex((i) => i.id === source.id);
    const to = list.findIndex((i) => i.id === target.id);
    list.splice(from, 1);
    list.splice(to, 0, source); // moving down lands after target, moving up lands before it
    const updates = list.map((it, i) => ({ _id: it.id, sort: (i + 1) * 100000 })).filter((u) => this.actor.items.get(u._id).sort !== u.sort);
    if (isName(mode)) await setMode(this.actor, group, "manual");
    return this.actor.updateEmbeddedDocuments("Item", updates);
  };

  Hooks.on("renderActorSheet", (sheet, html) => {
    if (!(sheet instanceof Sheet) || !sheet.isEditable) return;
    const root = html[0] ?? html;
    // item lists: header contains .item-add.<type>
    root.querySelectorAll("li.items-header").forEach((hdr) => {
      const add = hdr.querySelector(".item-add");
      const type = hdr.classList.contains("swtf-ammo-header") ? "ammo" : add && [...add.classList].find((c) => c !== "item-add");
      if (type) addButton(sheet, hdr.querySelector(".header-name") ?? hdr, type, ["manual", "name", "namedesc"], { icons: { manual: "fa-hand", name: "fa-arrow-down-a-z", namedesc: "fa-arrow-down-z-a" } });
      if (type) addSearch(sheet, hdr.parentElement, hdr.querySelector(".header-name") ?? hdr, ".item[data-item-id]", type);
    });
    enableItemDrag(sheet, root);
    const th = root.querySelector("li.talents-header");
    if (th) {
      // one sort is active at a time; each header column owns its own icon
      const cols = th.children; // [name, activation, rank, ...]
      addButton(sheet, cols[0], "talent", ["system", "name", "namedesc", "manual"], { enter: "name", icons: { name: "fa-arrow-down-a-z", namedesc: "fa-arrow-down-z-a", manual: "fa-hand" } });
      if (cols[1]) addButton(sheet, cols[1], "talent", ["activation", "activationdesc", "system"], { icons: { activation: "fa-arrow-down-wide-short", activationdesc: "fa-arrow-up-wide-short" }, plain: true });
      addGroupToggle(sheet, cols[0]);
      if (grouped(sheet.actor)) addGroupHeaders(sheet, root);
      addSearch(sheet, root, cols[0], "li.specialization-talent-item", "talent");
      enableTalentDrag(sheet, root); // works in any mode; a drop switches the list to Manual
    }
  });
}

async function setMode(actor, key, mode) {
  const all = foundry.utils.deepClone(actor.getFlag(ID, "listSort") ?? {});
  all[key] = mode;
  await actor.setFlag(ID, "listSort", all);
}

const LABELS = { manual: "Manual (drag)", name: "A-Z (ascending)", namedesc: "Z-A (descending)", activation: "By activation (Active first, Passive last)", activationdesc: "By activation (Passive first)", system: "System default" };

function addButton(sheet, target, key, modes, opts = {}) {
  const dflt = opts.plain ? "system" : modes[0];
  const cur0 = modeOf(sheet.actor, key, dflt);
  const active = modes.includes(cur0) && !(opts.plain && cur0 === "system");
  const icons = opts.icons ?? { name: "fa-arrow-down-a-z", namedesc: "fa-arrow-down-z-a" };
  const a = document.createElement("a");
  a.className = "swtf-sort";
  const nextOf = (cur) => {
    const idx = modes.indexOf(cur);
    if (idx < 0) return opts.enter ?? modes[0];
    return modes[(idx + 1) % modes.length];
  };
  a.title = `Sort: ${LABELS[active ? cur0 : opts.plain ? "system" : cur0]} (click: ${LABELS[nextOf(cur0)]})`;
  a.innerHTML = `<i class="fas ${icons[cur0] && active ? icons[cur0] : "fa-sort"}"></i>`;
  if (active && opts.plain) a.style.opacity = 1;
  a.addEventListener("click", async (ev) => {
    ev.preventDefault(); ev.stopPropagation();
    const cur = modeOf(sheet.actor, key, dflt);
    const all = foundry.utils.deepClone(sheet.actor.getFlag(ID, "listSort") ?? {});
    all[key] = nextOf(cur);
    await sheet.actor.setFlag(ID, "listSort", all);
  });
  target.appendChild(a);
}

const rowKey = (r) => r.querySelector(".item-name")?.textContent.trim() ?? "";

function enableTalentDrag(sheet, root) {
  const rows = [...root.querySelectorAll("li.specialization-talent-item")];
  rows.forEach((row) => {
    row.draggable = true;
    row.addEventListener("dragstart", (ev) => {
      ev.stopPropagation();
      ev.dataTransfer.setData("text/swtf-talent", rowKey(row)); // spec-tree talents have no itemId, so key by name
    });
    row.addEventListener("dragover", (ev) => { if (ev.dataTransfer.types.includes("text/swtf-talent")) ev.preventDefault(); });
    row.addEventListener("drop", async (ev) => {
      const srcId = ev.dataTransfer.getData("text/swtf-talent");
      if (!srcId) return;
      ev.preventDefault(); ev.stopPropagation();
      const names = rows.map(rowKey);
      const from = names.indexOf(srcId), to = names.indexOf(rowKey(row));
      if (from < 0 || to < 0 || from === to) return;
      const [moved] = names.splice(from, 1);
      names.splice(to, 0, moved);
      await sheet.actor.setFlag(ID, "talentOrder", names);
      await setMode(sheet.actor, "talent", "manual");
    });
  });
}

// The system only wires drag data for weapon/armour/gear (and only for actor-to-actor transfer),
// so same-sheet reordering gets its own drag type.
// The middle of a row puts the dragged item inside; the top and bottom edges place it before or after.
const ZONES = ["swtf-drop-into", "swtf-drop-before", "swtf-drop-after"];
const clearZones = (row) => row.classList.remove(...ZONES);
function dropZone(ev, row, source, target) {
  if (!canNest(source) || !canNest(target)) return null; // plain reorder
  const { top, height } = row.getBoundingClientRect();
  const y = (ev.clientY - top) / height;
  return y < 0.25 ? "swtf-drop-before" : y > 0.75 ? "swtf-drop-after" : "swtf-drop-into";
}

/** Put source next to target, in the same container as target (or loose, when target is loose). */
async function placeBeside(actor, source, target, after) {
  const container = containerOf(target);
  if (container && !fitsIn(source, container)) return ui.notifications.warn(`${source.name} can't go inside itself.`);
  const group = groupOf(rootOf(target));
  // loose items of different types live in different lists, so there is no "beside": just take it out
  if (!container && groupOf(source) !== group) return source.update({ [CONTAINER]: null });
  const list = actor.items.filter((i) => i !== source && groupOf(rootOf(i)) === group).sort(compareFor(actor, group));
  list.splice(list.indexOf(target) + (after ? 1 : 0), 0, source);
  const updates = list.map((it, i) => ({ _id: it.id, sort: (i + 1) * 100000 })).filter((u) => u._id === source.id || actor.items.get(u._id).sort !== u.sort);
  updates.find((u) => u._id === source.id)[CONTAINER] = container?.id ?? null;
  // starts from the order on screen, then the list becomes Manual
  if (isName(modeOf(actor, group))) await setMode(actor, group, "manual");
  return actor.updateEmbeddedDocuments("Item", updates);
}

let dragged = null; // dragover can't read the drag data, only its type
function enableItemDrag(sheet, root) {
  root.querySelectorAll(".items-list .item[data-item-id]").forEach((row) => {
    if (row.classList.contains("specialization-talent-item")) return;
    const item = sheet.actor.items.get(row.dataset.itemId);
    if (!item) return;
    row.draggable = true;
    row.addEventListener("dragstart", (ev) => {
      ev.dataTransfer.setData("text/swtf-item", `${sheet.actor.uuid}|${item.id}`);
      dragged = item;
    });
    row.addEventListener("dragend", () => { dragged = null; });
    row.addEventListener("dragleave", () => clearZones(row));
    row.addEventListener("dragover", (ev) => {
      if (!ev.dataTransfer.types.includes("text/swtf-item")) return;
      ev.preventDefault();
      clearZones(row);
      const zone = dragged?.parent === sheet.actor && dragged !== item && dropZone(ev, row, dragged, item);
      if (zone) row.classList.add(zone);
    });
    row.addEventListener("drop", async (ev) => {
      clearZones(row);
      const raw = ev.dataTransfer.getData("text/swtf-item");
      if (!raw) return;
      const [uuid, id] = raw.split("|");
      if (uuid !== sheet.actor.uuid) return;
      ev.preventDefault(); ev.stopPropagation();
      const src = sheet.actor.items.get(id);
      if (!src || src === item) return;
      const zone = dropZone(ev, row, src, item);
      if (!zone) return sheet._onSortItem({ target: row }, src.toObject());
      if (zone !== "swtf-drop-into") return placeBeside(sheet.actor, src, item, zone === "swtf-drop-after");
      if (!fitsIn(src, item)) return ui.notifications.warn(`${src.name} can't go inside its own contents.`);
      await src.update({ [CONTAINER]: item.id });
    });
  });
}

// Toggle: show talents under Force / Conflict / Talent headings
function addGroupToggle(sheet, target) {
  const on = grouped(sheet.actor);
  const a = document.createElement("a");
  a.className = "swtf-sort";
  a.style.opacity = on ? 1 : "";
  a.title = on ? "Grouped by type (click: one list)" : "One list (click: group by type)";
  a.innerHTML = `<i class="fas fa-layer-group"></i>`;
  a.addEventListener("click", async (ev) => {
    ev.preventDefault(); ev.stopPropagation();
    await setMode(sheet.actor, "talentGroup", on ? "off" : "on");
  });
  target.appendChild(a);
}

function addGroupHeaders(sheet, root) {
  const seen = new Set();
  const byName = new Map((sheet.actor.talentList ?? []).map((t) => [t.name, t]));
  root.querySelectorAll("li.specialization-talent-item").forEach((row) => {
    const t = byName.get(rowKey(row));
    if (!t) return;
    const label = typeLabel(sheet.actor, t);
    if (seen.has(label)) return;
    seen.add(label);
    const h = document.createElement("li");
    h.className = "swtf-group-head";
    h.textContent = label === "Talent" ? "Other Talents" : label + "s";
    row.before(h);
  });
}

// Live search: hides rows with a class (no re-render), so sort/drag/grouping keep working.
const searchText = new Map(); // actor id + list key -> text, survives re-renders
function applySearch(scope, sel, q) {
  q = q.trim().toLowerCase();
  scope.querySelectorAll(sel).forEach((r) => r.classList.toggle("swtf-hide-search", !!q && !r.textContent.toLowerCase().includes(q)));
  if (q) revealContainers(scope);
  refreshGroupHeads(scope);
}
function addSearch(sheet, scope, target, sel, key) {
  const k = `${sheet.actor.id}|${key}`;
  const input = document.createElement("input");
  input.type = "search";
  input.className = "swtf-search";
  input.placeholder = "Search";
  input.title = "Filter by name or description";
  input.value = searchText.get(k) ?? "";
  for (const t of ["click", "keydown", "keyup", "mousedown", "dragstart"]) input.addEventListener(t, (ev) => ev.stopPropagation());
  input.addEventListener("input", () => { searchText.set(k, input.value); applySearch(scope, sel, input.value); });
  target.appendChild(input);
  applySearch(scope, sel, input.value);
}
