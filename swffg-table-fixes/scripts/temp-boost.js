// Temporary characteristic boosts (talents, Force powers) live in one Active Effect on the actor.
// The system applies Active Effects before any roll reads a characteristic, so every pool picks them up,
// and the base value the player typed is never touched.
const ID = "swffg-table-fixes";
const NAME = "Temporary boosts";
const PATH = (c) => `system.characteristics.${c}.value`;
const SOAK = "system.stats.soak.value";
const TYPES = ["character", "rival", "nemesis"];

/** The actor's temporary-boost effect, if any. */
const tempEffect = (actor) => actor.effects.find((e) => e.getFlag(ID, "temp"));

/** Temporary bonus per characteristic, e.g. { Intellect: 2 }. Disabled effect counts as none unless includeDisabled. */
export function tempBoosts(actor, { includeDisabled = false } = {}) {
  const ae = tempEffect(actor);
  const out = {};
  if (!ae || (ae.disabled && !includeDisabled)) return out;
  for (const ch of ae.changes) {
    const m = ch.key.match(/^system\.characteristics\.(\w+)\.value$/);
    if (m) out[m[1]] = (out[m[1]] ?? 0) + (Number(ch.value) || 0);
  }
  return out;
}

// One write at a time per actor: two quick clicks would otherwise both find no effect and create two.
const pending = new Map();
function stepBoost(actor, characteristic, step) {
  const run = (pending.get(actor.uuid) ?? Promise.resolve()).then(() => writeBoost(actor, characteristic, step));
  pending.set(actor.uuid, run.catch(() => {}));
  return run;
}

async function writeBoost(actor, characteristic, step) {
  // read when the write runs, not when the sheet rendered, so a second quick click adds to the first
  const amount = (tempBoosts(actor)[characteristic] ?? 0) + step;
  // keep the other boosts of a disabled effect: clicking a control re-enables it rather than dropping them
  const boosts = { ...tempBoosts(actor, { includeDisabled: true }), [characteristic]: amount };
  const changes = [];
  for (const [c, v] of Object.entries(boosts)) {
    if (!v) continue;
    changes.push({ key: PATH(c), mode: CONST.ACTIVE_EFFECT_MODES.ADD, value: String(v) });
    // Soak is Brawn + armour, so a Brawn boost raises soak too (same as the system's XP purchase). Thresholds stay put.
    if (c === "Brawn") changes.push({ key: SOAK, mode: CONST.ACTIVE_EFFECT_MODES.ADD, value: String(v) });
  }
  const ae = tempEffect(actor);
  if (!changes.length) return ae?.delete();
  if (ae) return ae.update({ changes, disabled: false });
  return actor.createEmbeddedDocuments("ActiveEffect", [{
    name: NAME,
    img: "icons/svg/upgrade.svg",
    changes,
    flags: { [ID]: { temp: true } },
  }]);
}

/**
 * XP purchase reads the characteristic with Active Effects applied, so a temp boost would inflate
 * the cost and can trip the max-rank check. Hide our boost while it reads the value; the rest of the
 * method (the purchase effect, the XP log) then works from the natural value.
 */
export function patchCharacteristicPurchase(Sheet) {
  const orig = Sheet.prototype._buyCharacteristicRank;
  if (!orig) return console.warn(`${ID} | _buyCharacteristicRank not found; temp boosts may affect XP purchases.`);
  Sheet.prototype._buyCharacteristicRank = function (characteristic) {
    const ch = this.actor.system.characteristics?.[characteristic];
    const temp = tempBoosts(this.actor)[characteristic] ?? 0;
    if (!ch || !temp) return orig.call(this, characteristic);
    ch.value -= temp;
    // the original reads the value before its first await, so restoring right after the call is safe
    try { return orig.call(this, characteristic); } finally { ch.value += temp; }
  };
}

/** Adds a −/+ temporary boost control under each characteristic and a "Natural N" reminder while boosted. */
export function registerTempBoost() {
  // swffgUI-cc paints the name bar as part of the box background, at a fixed share of the box height
  const paintedBar = game.modules.get("swffgUI-cc")?.active;
  Hooks.on("renderActorSheet", (sheet, html) => {
    const actor = sheet.actor;
    if (!actor || !TYPES.includes(actor.type)) return;
    const root = html[0] ?? html;
    const boosts = tempBoosts(actor);
    for (const box of root.querySelectorAll(".characteristic-item[data-ability]")) {
      const c = box.dataset.ability;
      const label = Handlebars.escapeExpression(actor.system.characteristics[c]?.label ?? c);
      const temp = boosts[c] ?? 0;
      const total = Number(actor.system.characteristics[c]?.value) || 0;
      const row = document.createElement("div");
      row.className = "swtf-temp";
      if (temp) box.classList.add("swtf-boosted");
      if (paintedBar) box.classList.add("swtf-painted-bar");
      const sign = temp > 0 ? `+${temp}` : `${temp}`;
      row.innerHTML = `
        <button type="button" class="swtf-temp-btn" data-step="-1" aria-label="Lower temporary ${label}"><i class="fas fa-minus"></i></button>
        <span class="swtf-temp-val" title="Temporary boost to ${label}">${temp ? sign : "Temp"}</span>
        <button type="button" class="swtf-temp-btn" data-step="1" aria-label="Raise temporary ${label}"><i class="fas fa-plus"></i></button>`;
      box.append(row);
      if (temp) {
        const nat = document.createElement("div");
        nat.className = "swtf-natural";
        nat.textContent = `Natural ${total - temp}`;
        box.append(nat);
      }
      if (!sheet.isEditable) { row.querySelectorAll("button").forEach((b) => b.remove()); continue; }
      row.addEventListener("click", (ev) => {
        const btn = ev.target.closest(".swtf-temp-btn");
        if (!btn) return;
        ev.preventDefault();
        stepBoost(actor, c, Number(btn.dataset.step));
      });
    }
  });
}
