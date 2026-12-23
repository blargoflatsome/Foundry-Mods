import { refreshGroupHeads } from "./talent-filter.js";
import { CONTAINER, containerOf, contentsOf } from "./nesting.js";

const ID = "swffg-table-fixes";
const TYPES = ["weapon", "armour", "gear"];
const PEOPLE = ["character", "nemesis", "rival", "minion"];
const STOWED = `flags.${ID}.stowed`;

// Stored as "stowed" so every existing item counts as carried without a migration.
// Leaving a container behind leaves everything inside it behind too.
const isStowed = (item) => !!item?.getFlag?.(ID, "stowed");
const leftIn = (item) => { const c = containerOf(item); return c && !isCarried(c) ? c : null; };
export const isCarried = (item) => !isStowed(item) && !leftIn(item);
const grouped = (actor) => !!actor.getFlag(ID, "gearGroup");

// Same maths as ActorFFG._calculateDerivedValues, so subtracting it undoes exactly what the system added.
function encumOf(item) {
  const e = item.system?.encumbrance;
  if (e?.adjusted === undefined && e?.value === undefined) return 0;
  const qty = Number(item.system?.quantity?.value) || 0;
  if (item.type === "armour" && item.system?.equippable?.equipped) return Math.max(0, (Number(e.adjusted) || 0) - 3);
  if (["armour", "weapon", "shipweapon"].includes(item.type)) return (Number(e.adjusted ?? e.value) || 0) * qty;
  return (Number(e.value) || 0) * qty;
}

/** Items left behind (not carried) stop counting toward encumbrance. */
export function patchEncumbrance(ActorClass) {
  const orig = ActorClass.prototype._calculateDerivedValues;
  if (!orig) return console.warn(`${ID} | _calculateDerivedValues not found; Carried won't change encumbrance.`);
  ActorClass.prototype._calculateDerivedValues = function (actorData) {
    orig.call(this, actorData);
    if (!PEOPLE.includes(actorData.type)) return;
    const off = actorData.items.filter((i) => !isCarried(i)).reduce((n, i) => n + encumOf(i), 0);
    const enc = actorData.system?.stats?.encumbrance;
    if (off && enc) enc.value -= off;
  };
}

/** Carried toggle on every Weapons / Armour / Gear row. Register before the Ammo list so it copies the column. */
export function registerCarried() {
  // You can't hold or wear what you left behind: equipping picks it up, leaving it behind unequips it.
  Hooks.on("preUpdateItem", (item, changes) => {
    const eq = foundry.utils.getProperty(changes, "system.equippable.equipped");
    const st = foundry.utils.getProperty(changes, STOWED);
    if (eq === true && st === undefined && !isCarried(item)) {
      foundry.utils.setProperty(changes, STOWED, false);
      if (leftIn(item)) foundry.utils.setProperty(changes, CONTAINER, null);
    }
    if (st === true && eq === undefined && item.system?.equippable?.equipped) foundry.utils.setProperty(changes, "system.equippable.equipped", false);
  });
  // The same goes for what's inside a container left behind, and for gear put into one.
  Hooks.on("updateItem", (item, changes, options, userId) => {
    if (userId !== game.user.id || !item.actor) return;
    if (!foundry.utils.hasProperty(changes, STOWED) && !foundry.utils.hasProperty(changes, CONTAINER)) return;
    const updates = [item, ...contentsOf(item)]
      .filter((i) => i.system?.equippable?.equipped && !isCarried(i))
      .map((i) => ({ _id: i.id, "system.equippable.equipped": false }));
    if (updates.length) item.actor.updateEmbeddedDocuments("Item", updates);
  });

  Hooks.on("renderActorSheet", (sheet, html) => {
    if (!PEOPLE.includes(sheet.actor?.type)) return;
    const root = html[0] ?? html;
    for (const hdr of gearHeaders(root)) {
      const head = document.createElement("div");
      head.className = "swtf-carry-head";
      head.textContent = "Carried";
      hdr.querySelector(".item-add")?.before(head);
      hdr.parentElement.querySelectorAll(":scope > .items-list > .item[data-item-id]").forEach((row) => addToggle(sheet, row));
    }
  });
}

/** Group toggle and Carried / Not Carried headings. Register after the Ammo list so ammo rows are already in place. */
export function registerCarriedGroups() {
  Hooks.on("renderActorSheet", (sheet, html) => {
    if (!PEOPLE.includes(sheet.actor?.type)) return;
    const root = html[0] ?? html;
    const on = grouped(sheet.actor);
    const headers = [...gearHeaders(root), ...root.querySelectorAll("li.swtf-ammo-header")];
    for (const hdr of headers) {
      if (sheet.isEditable) addGroupToggle(sheet, hdr.querySelector(".header-name") ?? hdr, on);
      if (on) groupRows(sheet, hdr.parentElement.querySelector(":scope > .items-list"));
    }
    refreshGroupHeads(root);
  });
}

function gearHeaders(root) {
  return [...root.querySelectorAll("li.items-header")].filter((h) => TYPES.some((t) => h.querySelector(`:scope > .item-add.${t}`)));
}

function addToggle(sheet, row) {
  const item = sheet.actor.items.get(row.dataset.itemId);
  if (!item || !TYPES.includes(item.type)) return;
  const on = isCarried(item);
  row.classList.toggle("swtf-stowed", !on);
  const cell = document.createElement("div");
  cell.className = "swtf-carry";
  const a = document.createElement("a");
  a.className = `swtf-carry-toggle${on ? " active" : ""}`;
  const left = leftIn(item);
  a.title = left ? `Not carried: inside ${left.name}, which was left behind` : on ? "Carried (click: leave behind)" : "Not carried: doesn't count toward encumbrance (click: carry)";
  a.setAttribute("role", "button");
  a.setAttribute("aria-label", `${item.name}: ${on ? "carried" : "not carried"}`);
  a.setAttribute("aria-pressed", String(on));
  a.innerHTML = `<i class="fas fa-suitcase"></i>`;
  if (sheet.isEditable && !left) {
    a.addEventListener("click", async (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      await item.update({ [STOWED]: isCarried(item) });
    });
  } else a.classList.add("swtf-readonly");
  cell.append(a);
  row.querySelector(".item-controls")?.before(cell);
}

function addGroupToggle(sheet, target, on) {
  const a = document.createElement("a");
  a.className = "swtf-sort";
  a.style.opacity = on ? 1 : "";
  a.title = on ? "Grouped by Carried / Not Carried (click: one list)" : "One list (click: group by Carried / Not Carried)";
  a.innerHTML = `<i class="fas fa-layer-group"></i>`;
  a.addEventListener("click", async (ev) => {
    ev.preventDefault(); ev.stopPropagation();
    await sheet.actor.setFlag(ID, "gearGroup", !on);
  });
  target.appendChild(a);
}

// Stable split keeps the chosen sort order inside each group.
function groupRows(sheet, list) {
  if (!list) return;
  const rows = [...list.querySelectorAll(":scope > .item[data-item-id]")];
  if (!rows.length) return;
  const carried = rows.filter((r) => isCarried(sheet.actor.items.get(r.dataset.itemId)));
  const left = rows.filter((r) => !carried.includes(r));
  for (const [label, group] of [["Carried", carried], ["Not Carried", left]]) {
    if (!group.length) continue;
    const h = document.createElement("li");
    h.className = "swtf-group-head";
    h.textContent = label;
    list.append(h, ...group);
  }
}
