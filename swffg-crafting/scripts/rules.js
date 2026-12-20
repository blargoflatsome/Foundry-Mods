// Crafting rules from the Crafting Guide: data loading, spend checks, feature effects, time and price. No Foundry document calls.
import { ID } from "./adapter.js";
import { mergeTemplates } from "./templates.js";

export const RANGES = ["Engaged", "Short", "Medium", "Long", "Extreme"];
let cache;

/**
 * Templates and feature tables from data/*.json, loaded once, with the GM's template edits merged in (spec: Phase 5).
 * builtIn keeps the shipped templates for the editor.
 */
export async function loadData() {
  if (cache) return cache;
  const get = async (f) => (await fetch(`modules/${ID}/data/${f}`)).json();
  const builtIn = await get("templates.json");
  const tables = {};
  for (const t of new Set([...builtIn.map((x) => x.featureTable), "general"])) tables[t] = await get(`features-${t}.json`);
  cache = { builtIn, templates: [], tables, catalogue: await get("catalogue.json") };
  refreshTemplates();
  return cache;
}

/** Re-merges the GM's edits after the setting changes; open windows share the cache object, so they see the new list. */
export function refreshTemplates() {
  if (!cache) return null;
  cache.templates = mergeTemplates(cache.builtIn, game.settings.get(ID, "templateEdits"));
  return cache;
}

/**
 * Dice used by the picks: [{ feature, cost }]. A Triumph can be spent as an Advantage (house rule), so Advantage costs
 * use Advantage first and unspent Triumph after; Triumph counts are the dice used, both ways.
 */
export function spent(picks, results) {
  const out = { advantage: 0, triumph: 0, light: 0 };
  let ad = 0;
  for (const { cost } of picks) {
    ad += cost.advantage ?? 0;
    out.triumph += cost.triumph ?? 0;
    out.light += cost.light ?? 0;
  }
  out.advantage = Math.min(ad, results?.advantage ?? 0);
  out.triumph += ad - out.advantage;
  return out;
}

/**
 * The results with step light pips moved to Advantage (spec: Spend step, Light pips into Advantage); a negative step
 * moves them back. Only Light pips go across, never Dark. Returns null when the picks would no longer be affordable.
 */
export function convertLight(results, step, picks = []) {
  const converted = (results.converted ?? 0) + step;
  if (converted < 0 || (results.light ?? 0) - step < 0) return null;
  const next = { ...results, light: (results.light ?? 0) - step, advantage: (results.advantage ?? 0) + step, converted };
  const used = spent(picks, next);
  if (used.triumph > (next.triumph ?? 0) || used.light > next.light) return null;
  return next;
}

/**
 * Why this purchase can't be made, or "" if it can. Checks once-only limits, maximums and what's left of each result.
 * limits: { silhouette } for features capped by the vehicle's silhouette (Layered Plating).
 */
export function blocked(feature, cost, picks, results, limits = {}) {
  const owned = picks.filter((p) => p.feature.id === feature.id).length;
  if (feature.once && owned) return "Only once";
  if (feature.group && picks.some((p) => p.feature.group === feature.group && p.feature.id !== feature.id)) return "Only one of these";
  if (feature.max && owned >= feature.max) return `Maximum ${feature.max}`;
  if (feature.maxSilhouette && owned >= (limits.silhouette ?? Infinity)) return `Maximum ${limits.silhouette} (silhouette)`;
  if (limits.preview && valueRoom(feature, limits.preview) === 0) return "Already at its maximum";
  const used = spent([...picks, { feature, cost }], results);
  if (used.triumph > (results.triumph ?? 0)) return cost.advantage ? "Not enough advantage or triumph" : "Not enough triumph";
  if (used.light > (results.light ?? 0)) return "Not enough light pips";
  return "";
}

/**
 * The template as it applies to this craft. Attachments and programs take their numbers from the dragged item
 * (Crafting Guide: Attachment Crafting, Code Crafting); other templates are unchanged. item: { price, rarity, hardpoints }.
 */
export function craftTemplate(template, item, silhouette) {
  if (template.perSilhouette) {
    // Hulls: price and time per silhouette of the vehicle (Crafting Guide: Step 3: Hull).
    const sil = Math.max(1, Number(silhouette) || 1);
    return { ...template, parts: template.parts * sil, hours: template.hours * sil, silhouette: sil };
  }
  if (!item || !template.needsItem) return template;
  const price = Number(item.price) || 0;
  const rarity = Number(item.rarity) || 0;
  if (template.formula === "code") {
    return { ...template, parts: Math.ceil(price / 2), rarity, difficulty: Math.ceil(rarity / 2), hours: 2 + 2 * rarity };
  }
  const hp = Math.max(1, Number(item.hardpoints) || template.hardpoints || 1);
  // Vehicle attachments take 8 hours per hard point (Notion Templates, V1-V4); equipment attachments 1 per hard point.
  return { ...template, parts: price, rarity, difficulty: hp, hours: template.formula === "vattach" ? 8 * hp : hp };
}

/** The Assembly template for a frame's silhouette (Crafting Guide: Assembling Vehicles and Starships). */
export function assemblyFor(templates, silhouette) {
  return templates.find((t) => t.category === "assembly" && silhouette >= t.profile.silMin && silhouette <= t.profile.silMax) ?? null;
}

/**
 * Mod check (Crafting Guide: Modifications): Hard, +1 per mod already tried on this attachment. Past Formidable each
 * step is an upgrade instead. reduction: own lightsaber (2), Modifiable or Personalized Inlay (1 each), to Easy at least.
 * Returns { difficulty, upgrades, cost, hours, minHours }.
 */
export function modCheck(attempts, vehicle, reduction = 0) {
  const raw = 3 + attempts - reduction;
  const min = reduction ? 1 : 0;
  const difficulty = Math.max(min, Math.min(5, raw));
  return {
    difficulty, upgrades: Math.max(0, raw - 5),
    cost: vehicle ? 1000 : 100, hours: vehicle ? 4 : 2, minHours: vehicle ? 2 : 1,
  };
}

/**
 * Home rules (Phase 4 notes): a crafter with Master Demolitionist or Master Grenadier bakes that talent into every
 * weapon they make with the Blast quality. talents: names of the crafter's talents. Returns [{ talent, text }].
 */
export function blastRules(type, qualities, talents) {
  if (type !== "weapon" || !qualities.some((q) => q.name.toLowerCase() === "blast")) return [];
  const has = (n) => talents.some((t) => t.toLowerCase() === n.toLowerCase());
  return [
    has("Master Demolitionist") && { talent: "Master Demolitionist", text: "Blast acts at short range (medium if it already acts at short)." },
    has("Master Grenadier") && { talent: "Master Grenadier", text: "Blast costs 1 Advantage less to activate, to 1 at least." },
  ].filter(Boolean);
}

/** Spec (Phase 3 decisions): each schematic the crafter holds for this template lowers its difficulty by 1, to Simple (0). */
export function schematicDifficulty(difficulty, schematics = 0) {
  return Math.max(0, difficulty - schematics);
}

/**
 * The feature rows this crafter can buy. specials: Special Quality rows of other tables for the same item type.
 * Special Quality rows need the quality to be known; Acquire Special Quality
 * (General table) is offered when the dragged item carries a special quality of this table the crafter doesn't know yet.
 */
export function featureList(rows, general, known = [], sourceName = "", specials = []) {
  const knows = (n) => known.some((k) => k.toLowerCase() === n.toLowerCase());
  const list = rows.filter((f) => f.side === "positive" && f.id !== "acquire-special-quality" && !f.special);
  // Special qualities come from every table of the same item type (Glop is on Ordnance, grenades use Ranged).
  for (const f of [...rows, ...specials]) {
    if (f.special && knows(f.special) && !list.some((x) => x.id === f.id)) list.push(f);
  }
  const learnable = sourceSpecial([...rows, ...specials], sourceName);
  const acquire = general.find((f) => f.id === "acquire-special-quality");
  if (learnable && !knows(learnable) && acquire) list.push(acquire);
  return list;
}

/** The special quality a dragged item carries in this table, matched by name ("Glop Grenade" carries "Glop"), or null. */
export function sourceSpecial(rows, sourceName = "") {
  const name = sourceName.toLowerCase();
  return rows.find((f) => f.special && name && name.includes(f.special.toLowerCase()))?.special ?? null;
}

/** Credits back from the picks: Efficient Construction 50% of the materials, Reduce to Essentials 25 per pick, Under Budget 25%. */
export function refund(template, picks) {
  let credits = 0;
  for (const { feature } of picks) {
    for (const op of feature.apply) {
      if (op.op !== "refund") continue;
      credits += op.credits ?? Math.floor((template.parts * op.percent) / 100);
    }
  }
  return credits;
}

/** Schematics gained and whether Acquire Special Quality was bought. */
export function learned(picks) {
  const ops = picks.flatMap((p) => p.feature.apply);
  return { schematics: ops.filter((o) => o.op === "schematic").length, quality: ops.some((o) => o.op === "learn") };
}

/** Spec: extra successes cut 2 hours each, to a 1-hour minimum. Time features (Good Time Management) apply first. */
export function craftHours(template, success, picks = []) {
  const ops = picks.flatMap((p) => p.feature.apply);
  const extra = ops.filter((op) => op.op === "hours").reduce((n, op) => n + op.value, 0);
  const pct = ops.filter((op) => op.op === "hoursPct").reduce((n, op) => n + op.value, 0); // Ahead of Schedule
  const min = Math.max(1, template.minHours ?? 1); // directives: at least the base difficulty in hours
  const base = Math.max(1, Math.round((template.hours + extra) * (1 + pct / 100)));
  return Math.max(min, base - 2 * Math.max(0, success - 1));
}

/** Spec (Item created): material cost +5% per Advantage spent and +10% per Triumph spent. */
export function salePrice(template, picks, results) {
  const s = spent(picks, results);
  return Math.round(template.parts * (1 + 0.05 * s.advantage + 0.1 * s.triumph));
}

/**
 * Applies each picked feature's automation to the item data. base: the item's qualities before crafting, [{ name, rank }].
 * Returns the final qualities and whether a duplicate is made; features with no automation are only listed in the description.
 */
export function applyFeatures(data, picks, base = []) {
  const qualities = new Map(base.map((q) => [q.name, q.rank]));
  let duplicate = false;
  const specials = [];
  const extras = []; // droid skills, talents and quirks: [{ op, choice, feature }], applied to the actor
  const flags = {};  // hilt flags (Personalized Design, Personalized Inlay)
  for (const { feature, choice } of picks) {
    for (const op of feature.apply) {
      if (op.op === "add") {
        const path = op.stat === "damage" ? "system.damage.value" : op.path;
        const v = Number(foundry.utils.getProperty(data, path)) || 0;
        const next = Math.max(op.min ?? -Infinity, v + op.value);
        foundry.utils.setProperty(data, path, op.max === undefined ? next : Math.min(Math.max(v, op.max), next));
      } else if (op.op === "scale") {
        const v = Number(foundry.utils.getProperty(data, op.path)) || 0;
        foundry.utils.setProperty(data, op.path, Math.ceil(v * op.factor));
      } else if (op.op === "swapQuality") {
        // Counterweight / Delicate Balance: one quality becomes the other at the same value.
        const from = qualities.get(op.from);
        if (from !== undefined) qualities.delete(op.from);
        const had = qualities.get(op.to);
        if (had !== undefined) qualities.set(op.to, had + (op.add || 0) + (from ?? 0));
        else if (from !== undefined) qualities.set(op.to, from);
      } else if (op.op === "flag") {
        flags[op.key] = (flags[op.key] ?? 0) + op.value;
      } else if (["skill", "talent", "quirk"].includes(op.op)) {
        extras.push({ op, choice, feature });
      } else if (op.op === "attr") {
        data.system.attributes ??= {};
        const a = (data.system.attributes[op.mod] ??= { mod: op.mod, modtype: op.modtype, value: 0, isCheckbox: false });
        a.value = (Number(a.value) || 0) + op.value;
      } else if (op.op === "duplicate") {
        duplicate = true;
      } else if (op.op === "special") {
        specials.push({ name: op.name, text: feature.text });
      } else if (op.op === "range") {
        const i = Math.max(0, RANGES.indexOf(data.system.range.value));
        data.system.range.value = RANGES[Math.min(i + op.steps, RANGES.indexOf(op.max))];
      } else if (op.op === "quality") {
        const had = qualities.get(op.name);
        const rank = had === undefined ? op.rank : had + (op.add || 0);
        qualities.set(op.name, Math.min(op.max ?? Infinity, rank));
      }
    }
  }
  return { qualities: [...qualities].map(([name, rank]) => ({ name, rank })), duplicate, specials, extras, flags };
}

/**
 * How many more purchases still change a capped value ("to a maximum of 3", "to a minimum of 1"), given the item as it stands now
 * (preview: { data, qualities } from applyFeatures). Infinity when the feature has no value cap.
 */
export function valueRoom(feature, { data, qualities }) {
  const capped = feature.apply.filter((op) => (op.op === "quality" && op.max !== undefined)
    || (op.op === "add" && ((op.value > 0 && op.max !== undefined) || (op.value < 0 && op.min !== undefined))));
  if (!capped.length || capped.length !== feature.apply.length) return Infinity;
  return Math.max(...capped.map((op) => {
    if (op.op === "quality") {
      const had = qualities.find((q) => q.name === op.name)?.rank;
      if (had === undefined) return op.add > 0 ? 1 + Math.ceil(Math.max(0, op.max - op.rank) / op.add) : 1;
      return op.add > 0 ? Math.max(0, Math.ceil((op.max - had) / op.add)) : 0;
    }
    const v = Number(foundry.utils.getProperty(data, op.stat === "damage" ? "system.damage.value" : op.path)) || 0;
    const gap = op.value > 0 ? op.max - v : v - op.min; // "to a maximum of" or "to a minimum of"
    return Math.max(0, Math.ceil(gap / Math.abs(op.value)));
  }));
}

/** Most times a feature can be bought on this craft (Infinity when unlimited); limits as in blocked(). */
export function featureLimit(feature, picks, limits = {}) {
  const owned = picks.filter((p) => p.feature.id === feature.id).length;
  const caps = [feature.once ? 1 : Infinity, feature.max || Infinity, feature.maxSilhouette ? limits.silhouette ?? Infinity : Infinity];
  if (limits.preview) caps.push(owned + valueRoom(feature, limits.preview));
  return Math.min(...caps);
}

/** Sort key for the feature table: fewest Advantage first, then Triumph-only and Light-pip costs (spec: Spend step). */
export function costOrder(feature) {
  const ad = Math.min(...feature.costs.map((c) => c.advantage ?? Infinity));
  if (ad < Infinity) return ad;
  const tr = Math.min(...feature.costs.map((c) => c.triumph ?? Infinity));
  return tr < Infinity ? 100 + tr : 1000 + Math.min(...feature.costs.map((c) => c.light ?? 0));
}

/** Short cost label, e.g. "3 AD" or "1 TR". */
export function costLabel(cost) {
  const abbr = { advantage: "AD", triumph: "TR", threat: "TH", despair: "DE", light: "LP" };
  return Object.entries(cost).map(([k, v]) => `${v} ${abbr[k] ?? k}`).join(" + ");
}

const STATS = ["damage", "crit", "encumbrance", "hardpoints", "soak", "defence"];

/**
 * Template for an item dragged into the Craft window (spec: craft from an existing item). The E&A Catalogue links items
 * to templates; otherwise attachments go by hard points and weapons/armour by the closest base profile. Gear without a
 * catalogue entry gets no suggestion. Returns { id, source } where id null means "pick one" (or noncraftable for the catalogue).
 * item: { name, type, system } as plain data.
 */
export function suggestTemplate(data, item) {
  const key = item.name.trim().toLowerCase();
  if (key in data.catalogue) return { id: data.catalogue[key], source: "catalogue" };
  if (item.type === "itemattachment") {
    const hp = Math.min(4, Math.max(1, Number(item.system.hardpoints?.value) || 1));
    return { id: `attachment-e${hp}`, source: "hard points" };
  }
  if (!["weapon", "armour"].includes(item.type)) return { id: null, source: "" };
  const stat = (k) => Number(item.system[k]?.value) || 0;
  let best = null;
  for (const t of data.templates) {
    if (t.itemType !== item.type || !t.profile) continue;
    let score = STATS.reduce((n, k) => n + (k in t.profile ? Math.abs(t.profile[k] - stat(k)) : 0), 0);
    if (t.profile.skill && t.profile.skill !== item.system.skill?.value) score += 10;
    if (!best || score < best.score) best = { id: t.id, score };
  }
  return { id: best?.id ?? null, source: best ? "closest profile" : "" };
}

/**
 * Vehicle stats from the frame, engine and hull component stats (Crafting Guide: Vehicle and Ship Crafting). Frame values
 * plus engine and hull values; speed capped by the frame's max speed; hard points from all three added together.
 */
export function combineVehicle(frame, engine, hull, frameName = "") {
  const sil = Number(frame.silhouette) || 0;
  const pods = (hull.cargoPods ?? 0) * sil * (/freighter/i.test(frameName) ? 2 : 1); // Cargo Pods: freighters double
  return {
    silhouette: sil, speed: Math.min(engine.speed + 0, frame.maxSpeed || 0), maxSpeed: frame.maxSpeed || 0,
    handling: hull.handling, hullTrauma: frame.hullTrauma, systemStrain: engine.sstPerSil * sil + (engine.sstBonus ?? 0),
    defense: { ...engine.defense }, armour: hull.armour, sensor: frame.sensor, crew: frame.crew,
    passengers: (frame.passengers ?? 0) + (hull.passengers ?? 0), encumbrance: (frame.encumbrance ?? 0) + (hull.encumbrance ?? 0) + pods,
    hardpoints: (frame.hardpoints ?? 0) + (engine.hardpoints ?? 0) + (hull.hardpoints ?? 0),
    massive: (frame.massive ?? 0) + (hull.massive ?? 0), modifiable: frame.modifiable ?? 0,
    maxAltitude: frame.maxAltitude ?? "", weapons: frame.weapons ?? [],
  };
}

/**
 * What a vehicle mod option does once installed: { mod, value } as a system Vehicle Stat modifier, { direct, value } for
 * capacities the system has no modifier for (changed on the vehicle itself), or {} for a note only (Massive).
 */
export function vehicleMod(label, silhouette) {
  const sil = Number(silhouette) || 1;
  const l = label.toLowerCase();
  if (l.startsWith("increase speed")) return { mod: "Speed", value: /by 2/.test(l) ? 2 : 1, max: 6 };
  if (l.includes("system strain")) return { mod: "Systemstrain", value: sil };
  if (l.includes("aft defense")) return { mod: "Shields.Aft", value: 1 };
  if (l.includes("fore defense")) return { mod: "Shields.Fore", value: 1 };
  if (l.includes("armor")) return { mod: "Armour", value: 1 };
  if (l.includes("handling")) return { mod: "Handling", value: 1 };
  if (l.includes("hull trauma")) return { direct: "hullTrauma", value: sil };
  if (l.includes("encumbrance")) return { direct: "encumbrance", value: sil };
  if (l.includes("passenger")) return { direct: "passengers", value: l.includes("by 1") ? 1 : sil };
  return {};
}

/** Skill keys for a directive's "N ranks in M <type> Skills" choice, from a skills object { key: { type } }. */
export function skillsOfType(skills, type) {
  return Object.entries(skills ?? {}).filter(([, s]) => s.type === type).map(([k]) => k).sort();
}
