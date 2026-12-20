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
  shipattachment: "icons/commodities/tech/cog-brass.webp", component: "icons/commodities/tech/circuit-board.webp",
  lightsaber: "icons/weapons/swords/sword-flanged-lightning.webp",
  droid: "icons/environment/settlement/scarecrow.webp", vehicle: "icons/environment/settlement/wagon.webp",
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
  } else if (["itemattachment", "shipattachment"].includes(template.itemType)) {
    Object.assign(system, { hardpoints: { value: template.hardpoints ?? 0 }, type: "all" });
  }
  const data = { name, type: template.itemType, img: IMG[template.category === "lightsaber" ? "lightsaber" : template.itemType], system };
  if (template.category === "lightsaber") {
    // Spec: Lightsabers, stage 1. The hilt is a Lightsaber-skill weapon with no damage until a crystal goes in.
    data.flags = { [ID]: { hilt: { crystal: null, crystalDamage: p.crystal ?? 0, attachCost: p.attachCost ?? 1, hands: p.hands ?? 1 } } };
  }
  return data;
}

/** Vehicle component (frame, engine or hull) as a gear item; its stats stay in flags until Assembly. */
export function componentData(name, template) {
  const stats = foundry.utils.deepClone(template.profile ?? {});
  if (template.category === "hull") stats.silhouette = template.silhouette;
  return {
    name, type: "gear", img: IMG.component,
    system: { encumbrance: { value: 0 }, rarity: { value: template.rarity }, price: { value: template.parts }, description: "" },
    flags: { [ID]: { component: { kind: template.category, template: template.id, stats } } },
  };
}

/** Droid chassis before the actor exists: stats in flags so the features can change them (spec: Droids, stage 1). */
export function droidPreview(name, template) {
  return { name, type: "droid", system: {}, flags: { [ID]: { droid: { stats: foundry.utils.deepClone(template.profile) } } } };
}

/** A world item of this type by name (the junker world has no compendiums), as data without its id; or null. */
export function worldItem(type, name) {
  const found = game.items.find((i) => i.type === type && i.name.toLowerCase() === name.toLowerCase());
  if (!found) return null;
  const data = found.toObject();
  delete data._id;
  delete data.folder;
  delete data.ownership;
  return data;
}

/** Talent item data for a droid, rank set; null when the world has no talent of that name (spec: Phase 4 risks). */
export function talentData(name, rank = 1) {
  const data = worldItem("talent", name);
  if (data && Number(rank) > 1) foundry.utils.setProperty(data, "system.ranks.current", Number(rank));
  return data;
}

/**
 * Droid actor data from chassis stats (spec: Droids). Minion, rival or nemesis per the template; offline until a
 * directive is programmed. talents: talent item data (Unobtrusive).
 */
export function droidActorData(name, template, stats, crafterUuid, talents = []) {
  const type = stats.actorType;
  const characteristics = Object.fromEntries(Object.entries(stats.characteristics).map(([k, v]) => [k, { value: v }]));
  const system = {
    characteristics,
    stats: {
      soak: { value: stats.soak }, wounds: { value: 0, max: stats.wounds }, strain: { value: 0, max: stats.strain ?? 0 },
      defence: { melee: stats.defMelee ?? 0, ranged: stats.defRanged ?? 0 },
    },
    biography: `<p>Droid built on a ${template.name}. Silhouette ${stats.silhouette}. Offline until a directive is programmed.</p>`,
  };
  if (type === "minion") Object.assign(system, { unit_wounds: { value: stats.wounds }, quantity: { value: 1, max: 1 } });
  return {
    name, type, img: IMG.droid, system, items: talents,
    prototypeToken: { name, actorLink: type !== "minion" },
    flags: { [ID]: { droid: { chassis: template.id, chassisName: template.name, crafter: crafterUuid, silhouette: stats.silhouette, directives: [], online: false, minion: type === "minion" } } },
  };
}

/** A mod option on an attachment: an itemmodifier entry, not installed (system.active false) until a Mods check succeeds. */
export function modEntry(name, attributes = {}, description = "", effect = null) {
  const data = new Item.implementation({ name, type: "itemmodifier", system: { type: "all", rank: 1, active: false, description, attributes } }).toObject();
  data._id = data.id = foundry.utils.randomID();
  if (effect) data.flags = { [ID]: { effect } }; // vehicle mods: what installing it changes (rules.js vehicleMod)
  return data;
}

/**
 * Vehicle actor data from combined stats (spec: Vehicles, Assembly). Base stats go in the vehicle's base fields; the
 * engine's and hull's Modification Options become built-in ship attachments with their mods not yet installed.
 */
export function vehicleActorData(name, stats, extra) {
  const s = stats;
  const system = {
    stats: {
      silhouette: { value: s.silhouette }, speed: { value: s.speed, max: s.speed }, handling: { value: s.handling },
      hullTrauma: { value: 0, max: s.hullTrauma }, systemStrain: { value: 0, max: s.systemStrain },
      shields: { ...s.defense }, armour: { value: s.armour }, sensorRange: { value: s.sensor },
      passengerCapacity: { value: s.passengers }, encumbrance: { value: 0, max: s.encumbrance },
      cost: { value: extra.cost }, rarity: { value: extra.rarity }, customizationHardPoints: { value: s.hardpoints },
    },
    spaceShip: s.silhouette >= 3 && !s.maxAltitude,
    biography: extra.biography,
  };
  return {
    name, type: "vehicle", img: IMG.vehicle, system, items: extra.items,
    prototypeToken: { name, actorLink: true },
    flags: { [ID]: { vehicle: extra.flags } },
  };
}

/** Ship attachment data holding a component's mod options. */
export function shipAttachmentData(name, mods, description) {
  return {
    name, type: "shipattachment", img: IMG.shipattachment,
    system: { hardpoints: { value: 0 }, itemmodifier: mods, description },
    flags: { [ID]: { builtIn: true } },
  };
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

// Single-use weapons (grenades, micro-rockets) carry Limited Ammo 1; same test as swffg-table-fixes' Ammo list.
const LIMITED_1 = /limited\s*ammo\s*1(?!\d)/i;

/** Ammo and plain gear stack by quantity; weapons, armour, attachments, hilts and vehicle components stay one per row. */
function stackable(data) {
  const f = data.flags?.[ID] ?? {};
  if (f.hilt || f.component) return false;
  if (data.type === "gear") return true;
  if (data.type !== "weapon") return false;
  if (LIMITED_1.test(data.system?.special?.value ?? "")) return true;
  return (data.system?.itemmodifier ?? []).some((q) => LIMITED_1.test(`${q.name ?? ""} ${q.system?.rank ?? ""}`));
}

/** JSON with sorted keys, so two objects with the same content compare equal whatever their key order. */
function canon(v) {
  if (Array.isArray(v)) return `[${v.map(canon).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(",")}}`;
  return JSON.stringify(v ?? null);
}

/**
 * What makes two items "the same" for stacking: name, type and game stats. Quantity, price, description (it holds the
 * crafted-by note and date) and flags (log ids) are left out; qualities and attachments compare by name and rank only.
 */
function stackKey(data) {
  const { description, price, quantity, itemmodifier, itemattachment, ...rest } = data.system ?? {};
  const quals = (itemmodifier ?? []).map((q) => `${q.name}:${Number(q.system?.rank) || 1}`.toLowerCase()).sort();
  const atts = (itemattachment ?? []).map((a) => (a.name ?? "").toLowerCase()).sort();
  return canon({ name: data.name, type: data.type, rest, quals, atts });
}

/**
 * Adds the finished item to the crafter's inventory. Ammo and gear that match an item already carried raise that
 * item's quantity instead of adding a row; each craft adds 1 (2 with Doppelganger).
 */
export async function createItem(actor, data, copies = 1) {
  if (stackable(data)) {
    // Normalise through the document class so the new data has the same defaults as items already on the sheet.
    const key = stackKey(new CONFIG.Item.documentClass(foundry.utils.deepClone(data)).toObject());
    const match = actor.items.find((i) => i.type === data.type && i.name === data.name && stackKey(i.toObject()) === key);
    if (match) {
      await match.update({ "system.quantity.value": (Number(match.system.quantity?.value) || 0) + copies });
      return match;
    }
    foundry.utils.setProperty(data, "system.quantity.value", copies);
    const [item] = await actor.createEmbeddedDocuments("Item", [data]);
    return item;
  }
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

/** The system's skills in the current skill theme as [{ key, label }], sorted by label (template editor). */
export function skillList() {
  return Object.entries(CONFIG.FFG?.skills ?? {}).map(([key, s]) => ({ key, label: game.i18n.localize(s.label ?? key) }))
    .sort((a, b) => a.label.localeCompare(b.label));
}
