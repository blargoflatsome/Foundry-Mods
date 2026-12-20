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
      resolve?.({ ...roll.ffg, pool: poolText(this.dicePool) });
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

const DICE = [["proficiency", "Proficiency"], ["ability", "Ability"], ["boost", "Boost"], ["force", "Force"],
  ["challenge", "Challenge"], ["difficulty", "Difficulty"], ["setback", "Setback"]];

/** The pool as rolled, e.g. "2 Proficiency, 1 Ability, 1 Boost, 2 Difficulty", for the log. */
export function poolText(pool) {
  return DICE.filter(([k]) => Number(pool[k]) > 0).map(([k, label]) => `${pool[k]} ${label}`).join(", ") || "No dice";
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

const IMG = {
  weapon: "icons/weapons/guns/gun-pistol-brass.webp", armour: "icons/equipment/chest/breastplate-banded-steel.webp",
  gear: "icons/tools/hand/wrench-steel.webp", itemattachment: "icons/commodities/tech/cog-steel.webp",
};

/** New item data from a template's base profile (Crafting Guide), by Foundry item type. */
export function itemData(name, template) {
  const p = template.profile ?? {};
  const system = {
    encumbrance: { value: p.encumbrance ?? 0 }, rarity: { value: template.rarity }, price: { value: template.parts },
    itemmodifier: [], description: "",
  };
  if (template.itemType === "weapon") {
    Object.assign(system, {
      skill: { value: p.skill, useBrawn: !!p.brawn }, damage: { value: p.damage }, crit: { value: p.crit },
      range: { value: p.range }, hardpoints: { value: p.hardpoints }, special: { value: p.special ?? "" },
      characteristic: { value: p.brawn ? "Brawn" : "" },
    });
  } else if (template.itemType === "armour") {
    Object.assign(system, { soak: { value: p.soak }, defence: { value: p.defence }, hardpoints: { value: p.hardpoints } });
  } else if (template.itemType === "itemattachment") {
    Object.assign(system, { hardpoints: { value: template.hardpoints ?? 0 }, type: "all" });
  }
  return { name, type: template.itemType, img: IMG[template.itemType], system };
}

/** Data of an existing item to craft from: it keeps its name, image, description and stats (spec: craft from an existing item). */
export function itemFrom(item) {
  const data = item.toObject();
  delete data._id;
  delete data.folder;
  delete data.ownership;
  delete data.sort;
  data.flags = {};
  return data;
}

/** The item's qualities as [{ name, rank }]. */
export function itemQualities(data) {
  return (data.system.itemmodifier ?? []).map((q) => ({ name: q.name, rank: Number(q.system?.rank) || 1 }));
}

/**
 * Writes the final qualities into system.itemmodifier (existing entries keep their data, ranks updated) and, for Brawn
 * weapons, puts the "+N" damage in the Weapon Stat attribute the system adds to Brawn (its importer does the same).
 */
export function finishItem(data, qualities) {
  const list = data.system.itemmodifier ?? [];
  data.system.itemmodifier = qualities.map((q) => {
    const had = list.find((m) => m.name.toLowerCase() === q.name.toLowerCase());
    if (!had) return qualityEntry(q.name, q.rank);
    return foundry.utils.mergeObject(had, { system: { rank: q.rank } }, { inplace: false });
  });
  if (data.type === "weapon" && data.system.characteristic?.value === "Brawn") {
    data.system.attributes ??= {};
    for (const [k, a] of Object.entries(data.system.attributes)) {
      if (a.mod === "damage" && a.modtype === "Weapon Stat") delete data.system.attributes[k];
    }
    data.system.attributes.craftdamage = { mod: "damage", modtype: "Weapon Stat", value: Number(data.system.damage.value) || 0, isCheckbox: false };
  }
  return data;
}

/** Plain summary of an item for template suggestion and craftTemplate. */
export function itemSummary(item) {
  const s = item.system;
  return { name: item.name, type: item.type, system: s, price: s.price?.value, rarity: s.rarity?.value, hardpoints: s.hardpoints?.value };
}

/** Adds the finished item to the crafter's inventory. */
export async function createItem(actor, data, copies = 1) {
  const [item] = await actor.createEmbeddedDocuments("Item", Array.from({ length: copies }, () => data));
  return item;
}

/** The character's credits from the sheet. */
export function credits(actor) {
  return Number(actor.system.stats?.credits?.value) || 0;
}

/** Adds (or with a negative amount, takes) credits on the sheet. */
export function addCredits(actor, amount) {
  return actor.update({ "system.stats.credits.value": credits(actor) + amount });
}

/** Schematics and known special qualities on the character: { schematics: [{ id, count }], qualities: [name] }. */
export function known(actor) {
  const k = actor.getFlag(ID, "known") ?? {};
  return { schematics: k.schematics ?? [], qualities: k.qualities ?? [] };
}

/** Saves the character's schematics and qualities; arrays are replaced whole so removals stick. */
export function setKnown(actor, k) {
  return actor.update({ [`flags.${ID}.known`]: { schematics: k.schematics.filter((s) => s.count > 0), qualities: k.qualities } });
}

/** Schematics the character holds for a template. */
export function schematicCount(actor, templateId) {
  return known(actor).schematics.find((s) => s.id === templateId)?.count ?? 0;
}
