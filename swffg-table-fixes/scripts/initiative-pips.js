// Spend Force pips from an initiative roll as extra Success, from the roll's chat card.
// The numbers live on the combatant: a player can update their own combatant, but not a card the GM rolled for them.
const ID = "swffg-table-fixes";
const n = (v) => Number(v) || 0;
const round = (v) => Math.round(v * 100) / 100; // initiative is Success + Advantage / 100

/** Flags for a new initiative roll. Always written, so a re-roll replaces the last roll's pips. */
export function pipFlags(combat, combatant, roll) {
  const rollId = foundry.utils.randomID();
  return {
    combatant: { [ID]: { initPips: { rollId, light: n(roll.ffg.light), dark: n(roll.ffg.dark), usedLight: 0, usedDark: 0 } } },
    message: { initPips: { rollId, combat: combat.id, combatant: combatant.id } },
  };
}

/** The combatant and its pips for a card, or null once the roll was replaced, reset or its combat ended. */
function lookup(ref) {
  const combat = game.combats.get(ref.combat);
  const combatant = combat?.combatants.get(ref.combatant);
  const pips = combatant?.getFlag(ID, "initPips");
  if (!pips || pips.rollId !== ref.rollId || combatant.initiative === null) return null;
  return { combat, combatant, pips };
}

async function spend(ref, side, step) {
  const found = lookup(ref);
  if (!found) return;
  const { combat, combatant, pips } = found;
  const key = side === "light" ? "usedLight" : "usedDark";
  const used = Math.clamp(n(pips[key]) + step, 0, n(pips[side]));
  const change = used - n(pips[key]);
  if (!change) return;
  const currentId = combat.combatant?.id;
  await combatant.update({ initiative: round(combatant.initiative + change), [`flags.${ID}.initPips.${key}`]: used });
  // the order may have changed: keep the turn on whoever is acting
  const turn = combat.turns.findIndex((t) => t.id === currentId);
  if (combat.started && turn >= 0 && turn !== combat.turn) await combat.update({ turn });
}

function draw(box, ref) {
  const focused = box.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  box.replaceChildren();
  const found = lookup(ref);
  box.hidden = !found || !(found.pips.light || found.pips.dark);
  if (box.hidden) return;
  const { combatant, pips } = found;
  const total = n(pips.usedLight) + n(pips.usedDark);
  const line = (text, cls = "") => {
    const d = document.createElement("div");
    d.className = cls;
    d.textContent = text;
    box.append(d);
  };

  if (combatant.isOwner) {
    line("Spend Force pips on Success", "swtf-pips-title");
    for (const [side, key, label] of [["light", "usedLight", "Light"], ["dark", "usedDark", "Dark"]]) {
      if (!pips[side]) continue;
      const row = document.createElement("div");
      row.className = "swtf-pips-row";
      const name = document.createElement("span");
      name.textContent = `${label} pips`;
      const count = document.createElement("b");
      count.textContent = `${n(pips[key])} / ${pips[side]}`;
      const button = (step, icon, aria, off) => {
        const b = document.createElement("button");
        b.type = "button";
        b.dataset.key = `${side}${step}`;
        b.disabled = off;
        b.setAttribute("aria-label", aria);
        b.innerHTML = `<i class="fas ${icon}"></i>`;
        b.addEventListener("click", async (ev) => {
          ev.preventDefault(); ev.stopPropagation();
          box.querySelectorAll("button").forEach((x) => (x.disabled = true)); // one change at a time
          try { await spend(ref, side, step); } finally { draw(box, ref); box.querySelector(`[data-key="${b.dataset.key}"]`)?.focus(); }
        });
        return b;
      };
      row.append(name, button(-1, "fa-minus", `Take back one ${side} pip`, !pips[key]), count, button(1, "fa-plus", `Spend one ${side} pip`, pips[key] >= pips[side]));
      box.append(row);
    }
  } else if (total) {
    line(`Force pips spent: ${[pips.usedLight && `${pips.usedLight} light`, pips.usedDark && `${pips.usedDark} dark`].filter(Boolean).join(", ")}`);
  }
  if (total) line(`+${total} Success: initiative is now ${combatant.initiative}`, "swtf-pips-total");
  if (pips.usedDark) line(`Light side users: flip 1 light Destiny point, suffer ${pips.usedDark} strain and gain ${pips.usedDark} Conflict (not applied for you).`, "swtf-pips-note");
  box.hidden = !box.childElementCount; // nothing to tell other players until a pip is spent
  if (focused) box.querySelector(`[data-key="${focused}"]`)?.focus();
}

/** Adds the spend controls to initiative cards and keeps every copy of a card current. */
export function registerInitiativePips() {
  Hooks.on("renderChatMessage", (message, html) => {
    const ref = message.getFlag(ID, "initPips");
    if (!ref || !message.isContentVisible) return;
    const root = html[0] ?? html;
    const box = document.createElement("div");
    box.className = "swtf-init-pips";
    box.dataset.message = message.id;
    root.append(box); // not inside .message-content: the system rewrites that a moment later to draw its dice symbols
    draw(box, ref);
  });

  const refresh = (match) => {
    document.querySelectorAll(".swtf-init-pips").forEach((box) => {
      const ref = game.messages.get(box.dataset.message)?.getFlag(ID, "initPips");
      if (ref && match(ref)) draw(box, ref);
    });
  };
  for (const hook of ["updateCombatant", "deleteCombatant"]) Hooks.on(hook, (c) => refresh((ref) => ref.combatant === c.id));
  // Reset Initiative goes through the combat, not each combatant
  for (const hook of ["updateCombat", "deleteCombat"]) Hooks.on(hook, (combat) => refresh((ref) => ref.combat === combat.id));
}
