// Initiative fix. rollInitiative is copied from StarWarsFFG 1.906-1.910 (modules/combat-ffg.js) with:
//  - the pool builder using every skill field the sheet roll uses
//  - triumph/despair/light/dark passed to RollFFG
//  - the dialog's Force field added to, not replacing, the skill's Force dice
// Same approach as upstream StarWarsFFG commit 30132f2 (issue #2474).
import { DicePoolFFG, RollFFG } from "/systems/starwarsffg/modules/dice-pool-ffg.js";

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

function findActor(c) {
  let data = c.actor.system;
  if (c.actor.type === "vehicle") {
    const crew = c.actor.getFlag("starwarsffg", "crew");
    if (Array.isArray(crew)) {
      let role = "Pilot";
      if (game.settings.get("swffg-table-fixes", "crewRole")) {
        role = game.settings.get("starwarsffg", "initiativeCrewRole")?.role_name || "Pilot";
      }
      const member = crew.find((m) => m.role === role);
      const realActor = member && game.actors.get(member.actor_id);
      if (realActor?.system) data = realActor.system;
    } else {
      ui.notifications.warn("You must set a crew member with the initiative role to roll initiative for a vehicle");
    }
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
  /** @override */
    async rollInitiative(ids, { formula = null, updateTurn = true, messageOptions = {} } = {}) {
    let initiative = this;

    let promise = new Promise(async function (resolve, reject) {
      const id = foundry.utils.randomID();

      let whosInitiative = initiative.combatant?.name;
      let previewData = null;
      let dicePools = [];
      let vigilanceDicePool = new DicePoolFFG({});
      let coolDicePool = new DicePoolFFG({});
      let addDicePool = new DicePoolFFG({});

      const defaultInitiativeFormula = formula || initiative._getInitiativeFormula();
      if (Array.isArray(ids) && ids.length > 1) {
        whosInitiative = "Multiple Combatants";
      } else {
        // Make sure we are dealing with an array of ids
        ids = typeof ids === "string" ? [ids] : ids;
        const c = initiative.getCombatantByToken(
            initiative.combatants.map(combatant => combatant)
            .filter(combatantData => combatantData._id == ids[0])[0]
            .tokenId);
        //const data = c.actor.system;
        const data = findActor(c);
        previewData = data;
        whosInitiative = c.actor.name;

        vigilanceDicePool = buildPool(data, "Vigilance");
        coolDicePool = buildPool(data, "Cool");

        const initSkills = Object.keys(data.skills).filter((skill) => data.skills[skill].useForInitiative);

        initSkills.forEach((skill) => {
          if (dicePools.find((p) => p.name === skill)) return;

          const skillPool = buildPool(data, skill);
          skillPool.label = data.skills[skill].label;
          skillPool.name = skill;
          dicePools.push(skillPool);
        });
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
        id,
        dicePools,
        addDicePool,
        defaultInitiativeFormula,
        diceSymbols,
      });

      new Dialog({
        title,
        content,
        render: (html) => attachPreview(html, previewData, id),
        buttons: {
          one: {
            icon: '<i class="fas fa-check"></i>',
            label: game.i18n.localize("SWFFG.InitiativeRoll"),
            callback: async () => {
              const container = document.getElementById(id);
              const currentId = initiative.combatant?.id;

              const baseFormulaType = container.querySelector('input[name="skill"]:checked').value;

              // Iterate over Combatants, performing an initiative roll for each
              const [updates, messages] = await ids.reduce(
                async (results, id, i) => {
                  let [updates, messages] = await results;
                  // Get Combatant data
                  const c = initiative.getCombatantByToken(
                    initiative.combatants.map(combatant => combatant)
                    .filter(combatantData => combatantData._id == id)[0]
                    .tokenId);
                  if (!c || !c.isOwner) return [updates, messages]; // upstream resolve(results) broke the reduce chain

                  // Detemine Formula
                  const data = findActor(c);
                  let pool = buildPool(data, baseFormulaType);

                  const addPool = DicePoolFFG.fromContainer(container.querySelector(`.addDicePool`));
                  pool.success += +addPool.success;
                  pool.advantage += +addPool.advantage;
                  pool.failure += +addPool.failure;
                  pool.threat += +addPool.threat;
                  pool.boost += +addPool.boost;
                  pool.setback += +addPool.setback;
                  pool.force += +addPool.force;
                  pool.upgrade(addPool.upgrades)

                  const rollData = c.actor ? c.actor.getRollData() : {};
                  let roll = await new RollFFG(pool.renderDiceExpression(), rollData, { success: pool.success, advantage: pool.advantage, failure: pool.failure, threat: pool.threat, triumph: pool.triumph, despair: pool.despair, light: pool.light, dark: pool.dark }).roll();
                  const total = roll.ffg.success + roll.ffg.advantage * 0.01;
                  roll._result = total;
                  roll._total = total;

                  // Roll initiative
                  updates.push({ _id: id, initiative: roll.total });

                  // Determine the roll mode
                  let rollMode = messageOptions.rollMode || game.settings.get("core", "rollMode");
                  if ((c.token.hidden || c.hidden) && rollMode === "roll") rollMode = "gmroll";

                  // Construct chat message data
                  let messageData = foundry.utils.mergeObject(
                    {
                      speaker: {
                        scene: canvas.scene.id,
                        actor: c.actor ? c.actor.id : null,
                        token: c.token.id,
                        alias: c.token.name,
                      },
                      flavor: `${c.token.name} ${game.i18n.localize("SWFFG.InitiativeRoll")} (${game.i18n.localize(`SWFFG.SkillsName${baseFormulaType.replace(/[: ]/g, "")}`)})`,
                      flags: { "core.initiativeRoll": true },
                    },
                    messageOptions
                  );
                  const chatData = await roll.toMessage(messageData, { create: false, rollMode });

                  // Play 1 sound for the whole rolled set
                  if (i > 0) chatData.sound = null;
                  messages.push(chatData);

                  // Return the Roll and the chat data
                  return results;
                },
                [[], []]
              );
              if (!updates.length) return initiative;

              // Update multiple combatants
              await initiative.updateEmbeddedDocuments("Combatant", updates);

              // Ensure the turn order remains with the same combatant if there was one active
              if (updateTurn && !!currentId) {
                await initiative.update({ turn: initiative.turns.findIndex((t) => t.id === currentId) });
              }

              // Create multiple chat messages
              await CONFIG.ChatMessage.documentClass.create(messages);

              resolve(initiative);
            },
          },
          two: {
            icon: '<i class="fas fa-times"></i>',
            label: game.i18n.localize("SWFFG.Cancel"),
          },
        },
      }).render(true);
    });

    return await promise;
  }
  };
}
