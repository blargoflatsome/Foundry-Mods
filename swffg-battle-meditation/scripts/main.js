import { ID, POWER, powerItem, naturalRank, applyMastery } from "./rules.js";
import { registerSocket } from "./effects.js";
import { openManager } from "./manager.js";
import { playPulse } from "./pulse.js";

const SYSTEM_OK = /^1\.9\d\d$/; // tested on 1.910; module.json allows 1.906-1.910
const MACRO_NAME = "Battle Meditation Manager";
let enabled = false;

/** Actor for the token control and macro: controlled token, the user's character, or an owned actor with the power. */
function pickActor() {
  const tokenActor = canvas.tokens?.controlled.map((t) => t.actor).find((a) => powerItem(a));
  if (tokenActor) return tokenActor;
  if (powerItem(game.user.character)) return game.user.character;
  return game.actors.find((a) => a.isOwner && powerItem(a) && (!game.user.isGM || a.hasPlayerOwner)) ?? game.actors.find((a) => a.isOwner && powerItem(a));
}

Hooks.once("init", () => {
  const v = game.system.version;
  if (game.system.id !== "starwarsffg" || !SYSTEM_OK.test(v)) {
    console.warn(`${ID} | Unsupported system version ${v}; module disabled.`);
    Hooks.once("ready", () => ui.notifications.warn(`SW FFG Battle Meditation supports StarWarsFFG 1.9xx only (found ${v}). It is inactive.`));
    return;
  }
  enabled = true;
  registerHooks();
});

/** API, sheet button, skill markers and token control. Exported so a running world can load it for testing. */
export function registerHooks() {
  const mod = game.modules.get(ID);
  if (mod) mod.api = { open: (actor) => openManager(actor ?? pickActor()), pulse: playPulse };

  Hooks.on("applyActiveEffect", applyMastery);

  Hooks.on("renderActorSheet", (sheet, html) => {
    const root = html[0] ?? html;
    addPowerButton(sheet.actor, root);
    markSharedSkills(sheet.actor, root);
  });

  Hooks.on("getSceneControlButtons", (controls) => {
    const token = controls.find((c) => c.name === "token");
    token?.tools.push({
      name: "battle-meditation", title: MACRO_NAME, icon: "fas fa-people-group", button: true,
      onClick: () => openManager(pickActor()),
    });
  });
}

Hooks.once("ready", () => { if (enabled) onReady(); });

/** Socket, XP purchase patch and the shared macro. */
export async function onReady() {
  registerSocket();
  const { ActorSheetFFG } = await import("/systems/starwarsffg/modules/actors/actor-sheet-ffg.js");
  patchSkillPurchase(ActorSheetFFG);
  // One shared world macro players can run; drag it from the Macro Directory to the hotbar.
  if (game.user.isGM && game.users.activeGM?.isSelf && !game.macros.find((m) => m.getFlag(ID, "manager"))) {
    await Macro.create({
      name: MACRO_NAME, type: "script", img: "icons/svg/aura.svg",
      command: `game.modules.get("${ID}").api.open();`,
      ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER },
      flags: { [ID]: { manager: true } },
    });
  }
}

/** Manager button in the Battle Meditation row's controls (Force Powers list). */
function addPowerButton(actor, root) {
  const item = powerItem(actor);
  if (!item || !actor.isOwner) return;
  const row = root.querySelector(`li.forcepower[data-item-id="${item.id}"] .item-controls`);
  if (!row || row.querySelector(".swbm-open")) return;
  const a = document.createElement("a");
  a.className = "item-control swbm-open";
  a.title = `${POWER} Manager`;
  a.setAttribute("role", "button");
  a.setAttribute("aria-label", `Open ${POWER} Manager`);
  a.tabIndex = 0;
  a.innerHTML = '<i class="fas fa-people-group"></i>';
  const open = (ev) => { ev.preventDefault(); ev.stopPropagation(); openManager(actor); };
  a.addEventListener("click", open);
  a.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") open(ev); });
  row.prepend(a);
}

/** Skills raised by Mastery get an outline and a "BM" badge saying the rank is temporary. */
function markSharedSkills(actor, root) {
  const shared = new Map(); // skill -> highest rank any caster shared
  for (const e of actor.effects) {
    const key = e.getFlag(ID, "skill");
    if (key && !e.disabled) shared.set(key, Math.max(shared.get(key) ?? 0, Number(e.getFlag(ID, "rank")) || 0));
  }
  for (const [key, rank] of shared) {
    const natural = naturalRank(actor, key);
    // not raised: bought past the shared rank while it ran, or a minion group skill (set from group size)
    if (Math.min(rank, Number(actor.system.skills?.[key]?.rank) || 0) <= natural) continue;
    const row = root.querySelector(`.skill[data-ability="${CSS.escape(key)}"]`);
    if (!row) continue;
    row.classList.add("swbm-shared");
    const nameBox = row.querySelector(".skill-name") ?? row;
    if (nameBox.querySelector(".swbm-badge")) continue;
    const badge = document.createElement("span");
    badge.className = "swbm-badge";
    badge.textContent = "BM";
    badge.title = `Temporary rank ${rank} from Battle Meditation (natural ${natural})`;
    badge.setAttribute("aria-label", badge.title);
    nameBox.append(badge);
  }
}

/**
 * XP purchase reads the skill rank with Active Effects applied, so a shared Mastery rank would set the
 * cost and the log from the borrowed rank. Read the natural rank instead, like Table Fixes does for temp boosts.
 */
function patchSkillPurchase(Sheet) {
  const orig = Sheet.prototype._buySkillRank;
  if (!orig) return console.warn(`${ID} | _buySkillRank not found; shared skill ranks may affect XP purchases.`);
  Sheet.prototype._buySkillRank = function (a) {
    const key = $(a).data("ability");
    const shared = this.actor.effects.some((x) => !x.disabled && x.getFlag(ID, "skill") === key);
    const skill = this.actor.system.skills?.[key];
    if (!shared || !skill) return orig.call(this, a);
    const shown = skill.rank;
    // computed, not a flag: another caster's Mastery or a purchase made while it ran would make a flag wrong
    skill.rank = naturalRank(this.actor, key);
    // the original reads the rank before its first await, so restoring right after the call is safe
    try { return orig.call(this, a); } finally { skill.rank = shown; }
  };
}
