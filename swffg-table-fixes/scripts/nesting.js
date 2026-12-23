// Gear inside gear: a backpack's contents, or the gear built into a cybernetic.
// Only a link to the container is stored, on the item inside, so items keep all their own rules, rolls and encumbrance.
const ID = "swffg-table-fixes";
const TYPES = ["weapon", "armour", "gear"];
export const CONTAINER = `flags.${ID}.container`;
let on = false;

export const canNest = (item) => on && TYPES.includes(item?.type);

/** The item this one is inside, or null. A deleted container simply leaves its contents loose. */
export function containerOf(item) {
  if (!canNest(item)) return null;
  const id = item.getFlag(ID, "container");
  return (id && id !== item.id && item.parent?.items?.get(id)) || null;
}

/** Containers from the nearest outwards. Stops on a loop, which only hand-edited data could make. */
export function containersOf(item) {
  const out = [];
  for (let c = containerOf(item); c && c !== item && !out.includes(c); c = containerOf(c)) out.push(c);
  return out;
}

export const rootOf = (item) => containersOf(item).at(-1) ?? item;

/** Everything inside an item, at any depth. */
export const contentsOf = (item) => (item.parent?.items ?? []).filter((i) => i !== item && containersOf(i).includes(item));

/** Whether source can go inside target: never into itself or its own contents. */
export function fitsIn(source, target) {
  return canNest(source) && canNest(target) && source !== target && !containersOf(target).includes(source);
}

/** Search hides rows one by one; keep the containers of every match visible so it's clear where the match is. */
export function revealContainers(scope) {
  const rows = new Map([...scope.querySelectorAll(".item[data-item-id]")].map((r) => [r.dataset.itemId, r]));
  for (const row of rows.values()) {
    if (row.classList.contains("swtf-hide-search")) continue;
    for (let p = rows.get(row.dataset.swtfIn); p; p = rows.get(p.dataset.swtfIn)) p.classList.remove("swtf-hide-search");
  }
}

/** Register after the Ammo and Carried lists have moved their rows. compareFor(actor, item) gives the sort order of an item's list. */
export function registerNesting(compareFor) {
  on = true;
  Hooks.on("renderActorSheet", (sheet, html) => {
    const root = html[0] ?? html;
    const rows = new Map();
    root.querySelectorAll(".items-list > .item[data-item-id]").forEach((row) => {
      const item = sheet.actor?.items.get(row.dataset.itemId);
      if (canNest(item)) rows.set(item.id, { item, row, list: row.closest("ul.items") });
    });
    const inside = new Map(); // container id -> its direct contents
    for (const entry of rows.values()) {
      const c = containerOf(entry.item);
      if (!c || !rows.has(c.id) || containersOf(c).includes(entry.item)) continue;
      if (!inside.has(c.id)) inside.set(c.id, []);
      inside.get(c.id).push(entry);
    }
    if (!inside.size) return;

    // rows stay flat siblings, so the system's handlers and the row styling keep working
    const place = (parent, top, depth) => {
      let last = parent.row;
      const compare = compareFor(sheet.actor, top.item);
      for (const entry of (inside.get(parent.item.id) ?? []).sort((a, b) => compare(a.item, b.item))) {
        if (entry.list !== top.list) labelCells(entry);
        last.after(entry.row);
        decorate(sheet, entry, parent.item, depth);
        last = place(entry, top, depth + 1);
      }
      return last;
    };
    for (const entry of rows.values()) if (inside.has(entry.item.id) && !containerOf(entry.item)) place(entry, entry, 1);
  });
}

// A weapon shown under gear is no longer below the Weapons headings, so each number carries its own.
function labelCells({ row, list }) {
  const heads = list?.querySelector(":scope > .items-header")?.children ?? [];
  [...row.children].forEach((cell, i) => {
    if (i && heads[i] && cell.textContent.trim() && !cell.querySelector("a, .quantity")) cell.dataset.swtfLabel = heads[i].textContent.trim();
  });
}

function decorate(sheet, { item, row }, container, depth) {
  row.classList.add("swtf-nested");
  row.dataset.swtfIn = container.id;
  row.style.setProperty("--swtf-depth", Math.min(depth, 6));
  const mark = document.createElement("i");
  mark.className = "fas fa-turn-up swtf-nest-mark";
  mark.title = `Inside ${container.name}`;
  row.querySelector(".item-name")?.prepend(mark);
  if (!sheet.isEditable) return;
  const a = document.createElement("a");
  a.className = "item-control swtf-takeout";
  a.title = `Take out of ${container.name}`;
  a.setAttribute("role", "button");
  a.setAttribute("aria-label", `Take ${item.name} out of ${container.name}`);
  a.innerHTML = `<i class="fas fa-arrow-up-from-bracket"></i>`;
  a.addEventListener("click", async (ev) => {
    ev.preventDefault(); ev.stopPropagation();
    await item.update({ [CONTAINER]: containerOf(container)?.id ?? null });
  });
  row.querySelector(".item-controls")?.prepend(a);
}

/** Dragging a container to another actor's sheet takes its contents along; the system only moves the one item. */
export function patchTransfer(Sheet) {
  const orig = Sheet.prototype._onTransferItemDrop;
  if (!orig) return console.warn(`${ID} | _onTransferItemDrop not found; contents won't follow a container to another actor.`);
  Sheet.prototype._onTransferItemDrop = async function (event) {
    let data;
    try { data = JSON.parse(event.dataTransfer.getData("text/plain")); } catch { return orig.call(this, event); }
    const from = (data?.tokenId && canvas.tokens?.get(data.tokenId)?.actor) || game.actors.get(data?.actorId);
    const item = data?.type === "Transfer" && data.actorId !== this.actor.id ? from?.items.get(data.data?._id) : null;
    const contents = item ? contentsOf(item) : [];
    if (!contents.length || !from.isOwner || !this.actor.isOwner) return orig.call(this, event);

    const moved = [item, ...contents];
    const ids = new Map(moved.map((i) => [i.id, foundry.utils.randomID()]));
    const copies = moved.map((i) => {
      const copy = i.toObject();
      copy._id = ids.get(i.id);
      foundry.utils.setProperty(copy, CONTAINER, i === item ? null : ids.get(containerOf(i).id));
      return copy;
    });
    const made = await this.actor.createEmbeddedDocuments("Item", copies, { keepId: true });
    if (made.length !== moved.length) return ui.notifications.warn(`Not everything in ${item.name} could be moved, so ${from.name} still has the originals.`);
    await from.deleteEmbeddedDocuments("Item", moved.map((i) => i.id));
  };
}
