// GM template edits (spec: Phase 5, Template editor): merging them over the built-in data, and checking a template
// before it's saved. No Foundry document calls, so it tests without a running world.

/** Foundry item types a category's templates make; the first is the default (attachments can be either). */
export const ITEM_TYPES = {
  armor: ["armour"], melee: ["weapon"], ranged: ["weapon"], ordnance: ["weapon"], lightsaber: ["weapon"],
  gadget: ["gear"], cybernetic: ["gear"], code: ["gear"], eqvehicle: ["gear"],
  attachment: ["itemattachment", "shipattachment"], chassis: ["droid"], directive: ["directive"],
  frame: ["component"], engine: ["component"], hull: ["component"], assembly: ["vehicle"],
};

/** Profile keys the editor has fields for, by item type; other keys are edited as JSON (spec: Phase 5 decisions). */
export const PROFILE_FIELDS = {
  weapon: ["skill", "damage", "crit", "range", "encumbrance", "hardpoints", "brawn", "qualities", "special"],
  armour: ["soak", "defence", "encumbrance", "hardpoints"],
  gear: ["encumbrance", "effect"],
};

/** An empty edits object: { templates: { id: template }, hidden: [id] }. */
export function emptyEdits() {
  return { templates: {}, hidden: [] };
}

/**
 * The templates in use: built-ins in their data order (an edited one replaced by its edit, hidden ones left out),
 * then the GM's new templates.
 */
export function mergeTemplates(builtIn, edits = emptyEdits()) {
  const hidden = new Set(edits.hidden ?? []);
  const own = edits.templates ?? {};
  const ids = new Set(builtIn.map((t) => t.id));
  const out = builtIn.filter((t) => !hidden.has(t.id)).map((t) => own[t.id] ?? t);
  for (const t of Object.values(own)) if (!ids.has(t.id) && !hidden.has(t.id)) out.push(t);
  return out;
}

/** Template status for the editor list: "custom" (GM-made), "edited" (a changed built-in) or "" (as shipped). */
export function templateStatus(id, builtIn, edits) {
  if (!builtIn.some((t) => t.id === id)) return "custom";
  return edits.templates?.[id] ? "edited" : "";
}

/** A template id from a name: lower case, words joined by hyphens, made unique against taken ids. */
export function slugId(name, taken) {
  const base = String(name).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "template";
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  return id;
}

/** "Accurate 1, Pierce 2" -> [["Accurate", 1], ["Pierce", 2]]; a quality without a number gets rank 1. */
export function parseQualities(text) {
  return String(text ?? "").split(",").map((s) => s.trim()).filter(Boolean).map((s) => {
    const m = s.match(/^(.*?)\s+(\d+)$/);
    return m ? [m[1].trim(), Number(m[2])] : [s, 1];
  });
}

/** [["Accurate", 1]] -> "Accurate 1". */
export function qualitiesText(list) {
  return (list ?? []).map(([name, rank]) => `${name} ${rank}`).join(", ");
}

const whole = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

/**
 * Problems with a template before it's saved: [{ field, key }] where key names the message (lang SWCRAFT.Editor.Error.*).
 * ctx: { tables: feature table names, skills: skill keys, taken: ids of other templates }.
 */
export function validateTemplate(t, ctx) {
  const errors = [];
  const bad = (field, key) => errors.push({ field, key });
  if (!t.name?.trim()) bad("name", "NameRequired");
  else if (t.name.length > 100) bad("name", "NameLong");
  if (ctx.taken.has(t.id)) bad("name", "IdTaken");
  if (!ITEM_TYPES[t.category]) bad("category", "Category");
  else if (!ITEM_TYPES[t.category].includes(t.itemType)) bad("itemType", "ItemType");
  if (!ctx.tables.includes(t.featureTable)) bad("featureTable", "FeatureTable");
  if (!t.skills?.length) bad("skills", "Skills");
  else if (ctx.skills.length && t.skills.some((s) => !ctx.skills.includes(s))) bad("skills", "SkillUnknown");
  if (!whole(t.difficulty, 0, 5)) bad("difficulty", "Difficulty");
  if (!whole(t.hours, 0, 10000)) bad("hours", "Hours");
  if (!whole(t.parts, 0, 1e9)) bad("parts", "Parts");
  if (!whole(t.rarity, 0, 10)) bad("rarity", "Rarity");
  const p = t.profile ?? {};
  if (t.itemType === "weapon") {
    for (const k of ["damage", "crit", "encumbrance", "hardpoints"]) if (!whole(p[k], -10, 100)) bad(k, "Number");
    if (!p.skill) bad("skill", "WeaponSkill");
  } else if (t.itemType === "armour") {
    for (const k of ["soak", "defence", "encumbrance", "hardpoints"]) if (!whole(p[k], -10, 100)) bad(k, "Number");
  } else if (t.itemType === "gear" && p.encumbrance !== undefined && !whole(p.encumbrance, -10, 100)) bad("encumbrance", "Number");
  return errors;
}

/** Checks imported edits: returns { edits, errors } where errors lists "id: problem" for templates left out. */
export function checkImport(raw, ctx) {
  const edits = emptyEdits();
  const errors = [];
  if (!raw || typeof raw !== "object" || typeof raw.templates !== "object") return { edits, errors: ["format"] };
  for (const [id, t] of Object.entries(raw.templates)) {
    if (!t || t.id !== id) { errors.push(`${id}: id`); continue; }
    const found = validateTemplate(t, { ...ctx, taken: new Set() });
    if (found.length) errors.push(`${id}: ${found.map((e) => e.key).join(", ")}`);
    else edits.templates[id] = t;
  }
  edits.hidden = Array.isArray(raw.hidden) ? raw.hidden.filter((x) => typeof x === "string") : [];
  return { edits, errors };
}
