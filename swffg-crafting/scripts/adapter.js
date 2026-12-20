// Every call into the starwarsffg system lives here, so a later system upgrade only touches this file (spec: Limitation 10).
export const ID = "swffg-crafting";

/** The actor's skill entry, or null when the sheet has no such skill. */
export function skillData(actor, key) {
  return actor.system.skills?.[key] ?? null;
}

/**
 * Dice pool for a crafting check: characteristic and ranks, the sheet's boost/setback/upgrade sources for that skill,
 * and the template difficulty. Rebuilt from DiceHelpers.rollSkill because the system doesn't expose its helper (Limitation 3).
 */
export function buildPool(actor, key, difficulty) {
  const skill = skillData(actor, key) ?? {};
  const characteristic = Number(actor.system.characteristics?.[skill.characteristic]?.value) || 0;
  const rank = Number(skill.rank) || 0;
  const n = (v) => Number(v) || 0;
  const pool = new DicePoolFFG({
    ability: Math.max(characteristic, rank),
    boost: n(skill.boost), setback: n(skill.setback), remsetback: n(skill.remsetback), force: n(skill.force),
    advantage: n(skill.advantage), threat: n(skill.threat), success: n(skill.success), failure: n(skill.failure),
    triumph: n(skill.triumph), despair: n(skill.despair), light: n(skill.light), dark: n(skill.dark),
    upgrades: n(skill.upgrades), difficulty: Math.max(0, difficulty),
  });
  pool.upgrade(Math.min(characteristic, rank) + pool.upgrades);
  return pool;
}

let DialogClass;
/**
 * The system's dice dialog posts the roll and returns nothing (Limitation 1). This subclass rolls the same RollFFG,
 * posts it to chat the same way, then resolves with the net results. "Send to player" is removed (Limitation 2).
 */
function dialogClass() {
  DialogClass ??= class CraftRollDialog extends game.ffg.RollBuilderFFG {
    constructor(actor, pool, title, skillLabel, resolve) {
      super({ actor, document: actor, token: { name: actor.name } }, pool, title, skillLabel, {});
      this.actor = actor;
      this._resolve = resolve;
    }

    activateListeners(html) {
      super.activateListeners(html);
      html.find("#send-to-player").closest(".flexrow").remove();
      html.find(".btn").off("click").on("click", (ev) => this._craftRoll(ev, html));
    }

    async _craftRoll(event, html) {
      event.preventDefault();
      const flavor = html.find(".flavor-text")?.[0]?.value || this.roll.flavor;
      const sound = html.find(".sound-selection")?.[0]?.value || this.roll.sound;
      const roll = new game.ffg.RollFFG(this.dicePool.renderDiceExpression(), {}, this.dicePool, flavor);
      await roll.toMessage({
        user: game.user.id,
        speaker: ChatMessage.getSpeaker({ actor: this.actor }),
        flavor: `${game.i18n.localize("SWFFG.Rolling")} ${game.i18n.localize(this.roll.skillName)} (crafting)...`,
      });
      if (sound) foundry.audio.AudioHelper.play({ src: sound }, true);
      const resolve = this._resolve;
      this._resolve = null;
      resolve?.({ ...roll.ffg });
      return this.close();
    }

    async close(options) {
      this._resolve?.(null); // closed without rolling
      this._resolve = null;
      return super.close(options);
    }
  };
  return DialogClass;
}

/** Opens the crafting dice dialog; resolves with roll.ffg net results, or null if closed without rolling. */
export function rollCraft(actor, pool, title, skillLabel) {
  return new Promise((resolve) => new (dialogClass())(actor, pool, title, skillLabel, resolve).render(true));
}

/** Label for a skill key in the current skill theme. */
export function skillLabel(actor, key) {
  const label = skillData(actor, key)?.label;
  return label ? game.i18n.localize(label) : key;
}

/**
 * A quality to embed in system.itemmodifier: the world's quality item of that name if there is one, else a new one
 * (the junker test world has no compendiums). Qualities are item-shaped objects, not documents (Limitation 4).
 */
export function qualityEntry(name, rank) {
  const found = game.items.find((i) => i.type === "itemmodifier" && i.name.toLowerCase() === name.toLowerCase());
  const data = found ? found.toObject() : new Item.implementation({ name, type: "itemmodifier", system: { type: "all" } }).toObject();
  data._id = data.id = foundry.utils.randomID();
  data.system.rank = rank;
  return data;
}

/** Weapon item data from a template's base profile. */
export function weaponData(name, template) {
  const p = template.profile;
  return {
    name, type: "weapon", img: "icons/weapons/guns/gun-pistol-brass.webp",
    system: {
      skill: { value: p.skill }, damage: { value: p.damage }, crit: { value: p.crit }, range: { value: p.range },
      encumbrance: { value: p.encumbrance }, hardpoints: { value: p.hardpoints },
      rarity: { value: template.rarity }, price: { value: template.parts }, itemmodifier: [],
    },
  };
}

/** Adds the finished item to the crafter's inventory. */
export async function createItem(actor, data) {
  const [item] = await actor.createEmbeddedDocuments("Item", [data]);
  return item;
}
