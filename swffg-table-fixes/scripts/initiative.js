// Initiative fix. rollInitiative is copied from StarWarsFFG 1.906-1.910 (modules/combat-ffg.js) with:
//  - the pool builder using every skill field the sheet roll uses
//  - triumph/despair/light/dark passed to RollFFG
//  - the dialog's Force field added to, not replacing, the skill's Force dice
//  - rolled Force pips saved so they can be spent as Success from the chat card (initiative-pips.js)
// Same approach as upstream StarWarsFFG commit 30132f2 (issue #2474).
import { DicePoolFFG, RollFFG } from "/systems/starwarsffg/modules/dice-pool-ffg.js";
import { pipFlags } from "./initiative-pips.js";

const n = (v) => Number(v) || 0;

function buildPool(data, skillName) {
  const s = data.skills[skillName];
  const ch = n(data.characteristics?.[s.characteristic]?.value);
  const pool = new DicePoolFFG({
    ability: Math.max(ch, n(s.rank)),
    boost: n(s.boost), setback: n(s.setback), force: n(s.force),
    advantage: n(s.advantage), success: n(s.success), failure: n(s.failure), threat: n(s.threat),
    triumph: n(s.triumph), despair: n(s.despair), light: n(s.light), dark: n(s.dark),
    remsetback: n(s.remsetback), upgrades: n(s.upgrades),
  });
  pool.upgrade(Math.min(ch, n(s.rank)) + pool.upgrades);
  return pool;
}

/** Data to roll initiative from, or null when there is none (a vehicle with no crew member in the initiative role). */
function findActor(c) {
  if (!c?.actor) return null;
  if (c.actor.type !== "vehicle") return c.actor.system;
  // vehicles have no skills of their own, so without that crew member there is nothing to roll
  const crew = c.actor.getFlag("starwarsffg", "crew");
  let role = "Pilot";
  if (game.settings.get("swffg-table-fixes", "crewRole")) {
    role = game.settings.get("starwarsffg", "initiativeCrewRole")?.role_name || "Pilot";
  }
  const member = Array.isArray(crew) ? crew.find((m) => m.role === role) : null;
  const data = member ? game.actors.get(member.actor_id)?.system : null;
  if (!data?.skills) {
    ui.notifications.warn(`${c.name}: set a crew member with the ${role} role to roll initiative for this vehicle.`);
    return null;
  }
  return data;
}

// Live pool preview for the initiative dialog (the system's own dialog shows none).
function attachPreview(html, data, id) {
  const container = (html[0] ?? html).querySelector(`[id="${id}"]`);
  if (!container || !data) return; // multiple combatants: pools differ per combatant, no preview
  const box = document.createElement("div");
  box.className = "swtf-preview";
  box.style.cssText = "text-align:center;margin:6px 0;min-height:40px";
  const hint = container.querySelector(".pool-selector");
  if (!hint) return;
  hint.after(box);
  const update = () => {
    const skill = container.querySelector('input[name="skill"]:checked')?.value;
    if (!skill || !data.skills?.[skill]) return;
    const pool = buildPool(data, skill);
    const add = DicePoolFFG.fromContainer(container.querySelector(".addDicePool"));
    pool.success += +add.success; pool.advantage += +add.advantage;
    pool.failure += +add.failure; pool.threat += +add.threat;
    pool.boost += +add.boost; pool.setback += +add.setback;
    pool.force += +add.force; pool.upgrade(add.upgrades);
    box.innerHTML = "";
    const row = document.createElement("div");
    row.className = "dice-pool";
    pool.renderPreview(row);
    box.append(row);
  };
  const later = () => setTimeout(update, 0);
  container.addEventListener("click", later);
  container.addEventListener("contextmenu", later);
  container.addEventListener("change", later);
  update();
}

export function makeCombatClass(Base) {
  return class CombatFFGFixed extends Base {
    /** @override Always settles: resolves on roll, Cancel or close; rejects if rolling fails. */
    async rollInitiative(ids, { formula = null, updateTurn = true, messageOptions = {} } = {}) {
      const initiative = this;
      ids = typeof ids === "string" ? [ids] : [...(ids ?? [])];
      if (!ids.length) return initiative; // Roll All / Roll NPCs with nobody left to roll

      const id = foundry.utils.randomID();
      let whosInitiative = initiative.combatant?.name;
      let previewData = null;
      const dicePools = [];
      let vigilanceDicePool = new DicePoolFFG({});
      let coolDicePool = new DicePoolFFG({});
      const addDicePool = new DicePoolFFG({});

      const defaultInitiativeFormula = formula || initiative._getInitiativeFormula();
      if (ids.length > 1) {
        whosInitiative = "Multiple Combatants";
      } else {
        const c = initiative.combatants.get(ids[0]);
        const data = findActor(c);
        if (!data) return initiative;
        previewData = data;
        whosInitiative = c.actor.name;

        vigilanceDicePool = buildPool(data, "Vigilance");
        coolDicePool = buildPool(data, "Cool");

        for (const skill of Object.keys(data.skills).filter((k) => data.skills[k].useForInitiative)) {
          if (dicePools.find((p) => p.name === skill)) continue;
          const skillPool = buildPool(data, skill);
          skillPool.label = data.skills[skill].label;
          skillPool.name = skill;
          dicePools.push(skillPool);
        }
      }

      if (dicePools.findIndex((p) => p.name === "Vigilance") < 0) {
        vigilanceDicePool.label = "SWFFG.SkillsNameVigilance";
        vigilanceDicePool.name = "Vigilance";
        dicePools.push(vigilanceDicePool);
      }
      if (dicePools.findIndex((p) => p.name === "Cool") < 0) {
        coolDicePool.label = "SWFFG.SkillsNameCool";
        coolDicePool.name = "Cool";
        dicePools.push(coolDicePool);
      }

      const diceSymbols = {
        advantage: await TextEditor.enrichHTML("[AD]"),
        success: await TextEditor.enrichHTML("[SU]"),
        threat: await TextEditor.enrichHTML("[TH]"),
        failure: await TextEditor.enrichHTML("[FA]"),
        upgrade: await TextEditor.enrichHTML("[PR]"),
        force: await TextEditor.enrichHTML("[FO]"),
      };

      const title = game.i18n.localize("SWFFG.InitiativeRoll") + ` ${whosInitiative}...`;
      const content = await renderTemplate("systems/starwarsffg/templates/dialogs/ffg-initiative.html", {
        id, dicePools, addDicePool, defaultInitiativeFormula, diceSymbols,
      });

      const roll = async () => {
        const container = document.getElementById(id);
        const currentId = initiative.combatant?.id;
        const baseFormulaType = container.querySelector('input[name="skill"]:checked').value;
        const addPool = DicePoolFFG.fromContainer(container.querySelector(".addDicePool"));
        const updates = [];
        const messages = [];

        for (const [i, cid] of ids.entries()) {
          const c = initiative.combatants.get(cid);
          if (!c?.isOwner) continue;
          const data = findActor(c);
          if (!data?.skills?.[baseFormulaType]) continue; // skip this combatant, not the whole roll

          const pool = buildPool(data, baseFormulaType);
          pool.success += +addPool.success;
          pool.advantage += +addPool.advantage;
          pool.failure += +addPool.failure;
          pool.threat += +addPool.threat;
          pool.boost += +addPool.boost;
          pool.setback += +addPool.setback;
          pool.force += +addPool.force;
          pool.upgrade(addPool.upgrades);

          const rollData = c.actor ? c.actor.getRollData() : {};
          const r = await new RollFFG(pool.renderDiceExpression(), rollData, { success: pool.success, advantage: pool.advantage, failure: pool.failure, threat: pool.threat, triumph: pool.triumph, despair: pool.despair, light: pool.light, dark: pool.dark }).roll();
          const total = r.ffg.success + r.ffg.advantage * 0.01;
          r._result = total;
          r._total = total;
          const pips = pipFlags(initiative, c, r);
          updates.push({ _id: cid, initiative: r.total, flags: pips.combatant });

          let rollMode = messageOptions.rollMode || game.settings.get("core", "rollMode");
          if ((c.token?.hidden || c.hidden) && rollMode === "roll") rollMode = "gmroll";

          const alias = c.token?.name ?? c.name;
          const messageData = foundry.utils.mergeObject(
            {
              // no viewed scene (or canvas disabled) and token-less combatants are both possible
              speaker: { scene: canvas.scene?.id ?? initiative.scene?.id ?? null, actor: c.actor?.id ?? null, token: c.token?.id ?? null, alias },
              flavor: `${alias} ${game.i18n.localize("SWFFG.InitiativeRoll")} (${game.i18n.localize(`SWFFG.SkillsName${baseFormulaType.replace(/[: ]/g, "")}`)})`,
              flags: { "core.initiativeRoll": true, "swffg-table-fixes": pips.message },
            },
            messageOptions
          );
          const chatData = await r.toMessage(messageData, { create: false, rollMode });
          if (i > 0) chatData.sound = null; // one sound for the whole set
          messages.push(chatData);
        }
        if (!updates.length) return;

        await initiative.updateEmbeddedDocuments("Combatant", updates);
        if (updateTurn && !!currentId) {
          await initiative.update({ turn: initiative.turns.findIndex((t) => t.id === currentId) });
        }
        await CONFIG.ChatMessage.documentClass.create(messages);
      };

      return new Promise((resolve, reject) => {
        // the dialog closes as soon as the button is pressed, before the roll finishes; only an unsubmitted close resolves here
        let submitted = false;
        new Dialog({
          title,
          content,
          render: (html) => attachPreview(html, previewData, id),
          buttons: {
            one: {
              icon: '<i class="fas fa-check"></i>',
              label: game.i18n.localize("SWFFG.InitiativeRoll"),
              callback: () => {
                submitted = true;
                roll().then(() => resolve(initiative), reject);
              },
            },
            two: {
              icon: '<i class="fas fa-times"></i>',
              label: game.i18n.localize("SWFFG.Cancel"),
            },
          },
          close: () => { if (!submitted) resolve(initiative); },
        }).render(true);
      });
    }
  };
}
