import { makeCombatClass } from "./initiative.js";

const ID = "swffg-table-fixes";
const SYSTEM_OK = /^1\.9\d\d$/; // tested on 1.906-1.910
let enabled = false;

Hooks.once("init", () => {
  game.settings.register(ID, "initiative", { name: "Fix initiative pool", hint: "Tracker initiative rolls the same full dice pool as the sheet skill roll.", scope: "world", config: true, type: Boolean, default: true, requiresReload: true });
  game.settings.register(ID, "crewRole", { name: "Vehicle initiative uses the configured crew role", hint: "Instead of always looking for a crew member called \"Pilot\".", scope: "world", config: true, type: Boolean, default: false });
  game.settings.register(ID, "sorting", { name: "Sortable item and talent lists", hint: "Adds a sort button to each sheet list (manual drag order or A-Z).", scope: "world", config: true, type: Boolean, default: true, requiresReload: true });

  const v = game.system.version;
  if (game.system.id !== "starwarsffg" || !SYSTEM_OK.test(v)) {
    console.warn(`${ID} | Unsupported system version ${v}; module disabled.`);
    Hooks.once("ready", () => ui.notifications.warn(`SW FFG Table Fixes supports StarWarsFFG 1.9xx only (found ${v}). It is inactive.`));
    return;
  }
  enabled = true;
  if (game.settings.get(ID, "initiative")) {
    CONFIG.Combat.documentClass = makeCombatClass(CONFIG.Combat.documentClass);
  }
});

Hooks.once("ready", async () => {
  if (!enabled || !game.settings.get(ID, "sorting")) return;
  const { ActorSheetFFG } = await import("/systems/starwarsffg/modules/actors/actor-sheet-ffg.js");
  patchSheet(ActorSheetFFG);
});

const modeOf = (actor, key, dflt = "manual") => actor.getFlag(ID, "listSort")?.[key] ?? dflt;
const byName = (a, b) => (a.name ?? "").localeCompare(b.name ?? "");
const byNameDesc = (a, b) => byName(b, a);
const isName = (m) => m === "name" || m === "namedesc";
const bySort = (a, b) => (a.sort - b.sort) || byName(a, b);

function sortedItems(actor) {
  const groups = new Map();
  for (const it of actor.items) {
    if (!groups.has(it.type)) groups.set(it.type, []);
    groups.get(it.type).push(it);
  }
  const out = [];
  for (const [type, list] of groups) {
    const m = modeOf(actor, type);
    list.sort(m === "name" ? byName : m === "namedesc" ? byNameDesc : bySort);
    out.push(...list);
  }
  return out;
}

function sortedTalents(actor, list) {
  const mode = modeOf(actor, "talent", "system");
  if (mode === "name") return list.slice().sort(byName);
  if (mode === "namedesc") return list.slice().sort(byNameDesc);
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
    if (!source || !target || source.id === target.id || source.type !== target.type) return origSort.call(this, event, itemData);
    if (isName(modeOf(this.actor, source.type))) {
      ui.notifications.info("This list is sorted by name. Switch it to Manual to drag items.");
      return;
    }
    const list = this.actor.items.filter((i) => i.type === source.type).sort(bySort);
    const from = list.findIndex((i) => i.id === source.id);
    const to = list.findIndex((i) => i.id === target.id);
    list.splice(from, 1);
    list.splice(to, 0, source); // moving down lands after target, moving up lands before it
    const updates = list.map((it, i) => ({ _id: it.id, sort: (i + 1) * 100000 })).filter((u) => this.actor.items.get(u._id).sort !== u.sort);
    return this.actor.updateEmbeddedDocuments("Item", updates);
  };

  Hooks.on("renderActorSheet", (sheet, html) => {
    if (!(sheet instanceof Sheet) || !sheet.isEditable) return;
    const root = html[0] ?? html;
    // item lists: header contains .item-add.<type>
    root.querySelectorAll("li.items-header").forEach((hdr) => {
      const add = hdr.querySelector(".item-add");
      const type = add && [...add.classList].find((c) => c !== "item-add");
      if (type) addButton(sheet, hdr, type, ["manual", "name", "namedesc"]);
    });
    enableItemDrag(sheet, root);
    const th = root.querySelector("li.talents-header");
    if (th) {
      addButton(sheet, th, "talent", ["system", "name", "namedesc", "manual"]);
      if (modeOf(sheet.actor, "talent", "system") === "manual") enableTalentDrag(sheet, root);
    }
  });
}

const LABELS = { manual: "Manual (drag)", name: "A-Z (ascending)", namedesc: "Z-A (descending)", system: "System default" };

function addButton(sheet, hdr, key, modes) {
  const mode = modeOf(sheet.actor, key, modes[0]);
  const a = document.createElement("a");
  a.className = "swtf-sort";
  a.title = `Sort: ${LABELS[mode]} (click to change)`;
  a.innerHTML = `<i class="fas ${mode === "name" ? "fa-arrow-down-a-z" : mode === "namedesc" ? "fa-arrow-down-z-a" : "fa-sort"}"></i><span class="swtf-label">${mode === "name" ? "A-Z" : mode === "namedesc" ? "Z-A" : ""}</span>`;
  a.addEventListener("click", async (ev) => {
    ev.preventDefault(); ev.stopPropagation();
    const cur = modeOf(sheet.actor, key, modes[0]);
    const next = modes[(modes.indexOf(cur) + 1) % modes.length];
    const all = foundry.utils.deepClone(sheet.actor.getFlag(ID, "listSort") ?? {});
    all[key] = next;
    await sheet.actor.setFlag(ID, "listSort", all);
  });
  (hdr.querySelector(".header-name") ?? hdr).appendChild(a);
}

function enableTalentDrag(sheet, root) {
  const rows = [...root.querySelectorAll("li.specialization-talent-item")];
  rows.forEach((row) => {
    row.draggable = true;
    row.addEventListener("dragstart", (ev) => {
      ev.stopPropagation();
      ev.dataTransfer.setData("text/swtf-talent", row.dataset.itemId);
    });
    row.addEventListener("dragover", (ev) => { if (ev.dataTransfer.types.includes("text/swtf-talent")) ev.preventDefault(); });
    row.addEventListener("drop", async (ev) => {
      const srcId = ev.dataTransfer.getData("text/swtf-talent");
      if (!srcId) return;
      ev.preventDefault(); ev.stopPropagation();
      const names = rows.map((r) => r.querySelector(".item-name")?.textContent.trim());
      const ids = rows.map((r) => r.dataset.itemId);
      const from = ids.indexOf(srcId), to = ids.indexOf(row.dataset.itemId);
      if (from < 0 || to < 0 || from === to) return;
      const [moved] = names.splice(from, 1);
      names.splice(to, 0, moved);
      await sheet.actor.setFlag(ID, "talentOrder", names);
    });
  });
}

// The system only wires drag data for weapon/armour/gear (and only for actor-to-actor transfer),
// so same-sheet reordering gets its own drag type.
function enableItemDrag(sheet, root) {
  root.querySelectorAll(".items-list .item[data-item-id]").forEach((row) => {
    if (row.classList.contains("specialization-talent-item")) return;
    const item = sheet.actor.items.get(row.dataset.itemId);
    if (!item) return;
    row.draggable = true;
    row.addEventListener("dragstart", (ev) => {
      ev.dataTransfer.setData("text/swtf-item", `${sheet.actor.uuid}|${item.id}`);
    });
    row.addEventListener("dragover", (ev) => {
      if (ev.dataTransfer.types.includes("text/swtf-item")) ev.preventDefault();
    });
    row.addEventListener("drop", async (ev) => {
      const raw = ev.dataTransfer.getData("text/swtf-item");
      if (!raw) return;
      const [uuid, id] = raw.split("|");
      if (uuid !== sheet.actor.uuid) return;
      ev.preventDefault(); ev.stopPropagation();
      const src = sheet.actor.items.get(id);
      if (src) await sheet._onSortItem({ target: row }, src.toObject());
    });
  });
}
