// Single-use weapons (grenades, micro-rockets) carry Limited Ammo 1; a launcher with Limited Ammo 3 is reusable.
const LIMITED_1 = /limited\s*ammo\s*1(?!\d)/i;

/** True if the weapon is a single-use explosive that should show a count. */
export function isConsumable(item) {
  if (item?.type !== "weapon") return false;
  if (LIMITED_1.test(item.system?.special?.value ?? "")) return true;
  return (item.system?.itemmodifier ?? []).some((q) => LIMITED_1.test(`${q.name ?? ""} ${q.system?.rank ?? ""}`));
}

/** Adds a Qty column with +/- to the weapons list; a count of 0 greys the row but keeps it for restocking. */
export function registerAmmo() {
  Hooks.on("renderActorSheet", (sheet, html) => {
    const root = html[0] ?? html;
    const hdr = root.querySelector("li.items-header:has(> .item-add.weapon)");
    if (!hdr || !sheet.actor) return;
    const list = hdr.parentElement.querySelector(".items-list");
    const rows = [...(list?.querySelectorAll(":scope > .item[data-item-id]") ?? [])];
    const items = rows.map((r) => sheet.actor.items.get(r.dataset.itemId));
    if (!items.some(isConsumable)) return;

    const col = document.createElement("div");
    col.className = "swtf-qty-head";
    col.textContent = game.i18n.localize("SWFFG.ItemsQuantity");
    hdr.querySelector(".item-add").before(col);

    rows.forEach((row, i) => {
      const item = items[i];
      const cell = document.createElement("div");
      cell.className = "swtf-qty";
      row.querySelector(".item-controls")?.before(cell);
      if (!isConsumable(item)) return;
      const name = Handlebars.escapeExpression(item.name);
      const n = Number(item.system.quantity?.value) || 0;
      row.classList.toggle("swtf-out", n <= 0);
      cell.innerHTML = `<div class="item-quantity">
        <a class="quantity decrease" role="button" aria-label="Use one ${name}"><i class="far fa-minus-square"></i></a>
        <span>${n}</span>
        <a class="quantity increase" role="button" aria-label="Add one ${name}"><i class="far fa-plus-square"></i></a>
      </div>`;
      if (!sheet.isEditable) return cell.querySelectorAll("a").forEach((a) => a.remove());
      const step = (d) => async (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        const cur = Number(item.system.quantity?.value) || 0;
        await item.update({ "system.quantity.value": Math.max(0, cur + d) });
      };
      cell.querySelector(".increase").addEventListener("click", step(1));
      cell.querySelector(".decrease").addEventListener("click", step(-1));
    });
  });
}
