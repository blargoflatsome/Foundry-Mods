// Single-use weapons (grenades, micro-rockets) carry Limited Ammo 1; a launcher with Limited Ammo 3 is reusable.
const LIMITED_1 = /limited\s*ammo\s*1(?!\d)/i;

/** True if the weapon is a single-use explosive that should show a count. */
export function isConsumable(item) {
  if (item?.type !== "weapon") return false;
  if (LIMITED_1.test(item.system?.special?.value ?? "")) return true;
  return (item.system?.itemmodifier ?? []).some((q) => LIMITED_1.test(`${q.name ?? ""} ${q.system?.rank ?? ""}`));
}

/** Moves single-use weapons into an Ammo list under Weapons, with a count; at 0 the row greys but stays for restocking. */
export function registerAmmo() {
  Hooks.on("renderActorSheet", (sheet, html) => {
    const root = html[0] ?? html;
    const weaponHdr = root.querySelector("li.items-header:has(> .item-add.weapon)");
    if (!weaponHdr || !sheet.actor) return;
    const weapons = weaponHdr.parentElement;
    const rows = [...weapons.querySelectorAll(":scope > .items-list > .item[data-item-id]")]
      .filter((r) => isConsumable(sheet.actor.items.get(r.dataset.itemId)));
    if (!rows.length) return;

    // Same columns as Weapons so the moved rows line up; moving the nodes keeps the system's roll and edit handlers.
    const ul = document.createElement("ul");
    ul.className = "items swtf-ammo";
    const hdr = document.createElement("li");
    hdr.className = "items-header flexrow swtf-ammo-header";
    for (const c of weaponHdr.children) {
      if (c.classList.contains("item-add")) continue;
      const d = document.createElement("div");
      d.className = c.className;
      d.textContent = c.classList.contains("header-name") ? "Ammo" : c.textContent.trim();
      hdr.append(d);
    }
    const q = document.createElement("div");
    q.className = "swtf-qty-head";
    q.textContent = game.i18n.localize("SWFFG.ItemsQuantity");
    const pad = document.createElement("div");
    pad.className = "swtf-ammo-pad"; // stands in for the add button column
    hdr.append(q, pad);
    const list = document.createElement("ul");
    list.className = "items-list";
    ul.append(hdr, list);
    weapons.after(ul);

    for (const row of rows) {
      const item = sheet.actor.items.get(row.dataset.itemId);
      list.append(row);
      const cell = document.createElement("div");
      cell.className = "swtf-qty";
      row.querySelector(".item-controls")?.before(cell);
      const name = Handlebars.escapeExpression(item.name);
      const n = Number(item.system.quantity?.value) || 0;
      row.classList.toggle("swtf-out", n <= 0);
      cell.innerHTML = `<div class="item-quantity">
        <a class="quantity decrease" role="button" aria-label="Use one ${name}"><i class="far fa-minus-square"></i></a>
        <span>${n}</span>
        <a class="quantity increase" role="button" aria-label="Add one ${name}"><i class="far fa-plus-square"></i></a>
      </div>`;
      if (!sheet.isEditable) { cell.querySelectorAll("a").forEach((a) => a.remove()); continue; }
      const step = (d) => async (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        const cur = Number(item.system.quantity?.value) || 0;
        await item.update({ "system.quantity.value": Math.max(0, cur + d) });
      };
      cell.querySelector(".increase").addEventListener("click", step(1));
      cell.querySelector(".decrease").addEventListener("click", step(-1));
    }
  });
}
