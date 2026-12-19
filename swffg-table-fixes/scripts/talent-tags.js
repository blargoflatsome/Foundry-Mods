// Auto-tags talents by the checks they affect, from their modifiers and description text.
// Pure functions: no Foundry globals, so they can be checked outside Foundry.

/** Filter groups: label and the skills each group covers. */
export const GROUPS = {
  melee: { label: "Melee Combat", skills: ["Brawl", "Melee", "Lightsaber"] },
  ranged: { label: "Ranged Combat", skills: ["Ranged: Light", "Ranged: Heavy", "Gunnery"] },
  social: { label: "Social Actions", skills: ["Charm", "Coercion", "Deception", "Leadership", "Negotiation"] },
  // matches the skills the Crafting Module spec builds pools from
  crafting: { label: "Crafting Actions", skills: ["Mechanics", "Computers", "Medicine", "Survival"] },
};

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Plain text from a talent's HTML description. */
export function toText(html) {
  return String(html ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&[a-z]+;/g, " ")
    .replace(/\s+/g, " ");
}

// "Ranged: Light" also matches "Ranged (Light)", "Ranged [Light]", "Ranged - Light"
function skillPattern(key) {
  const [base, sub] = key.split(":").map((s) => s.trim());
  if (!sub) return new RegExp(`\\b${esc(base)}\\b`, "g");
  return new RegExp(`\\b${esc(base)}\\s*[:(\\[\\-]?\\s*${esc(sub)}\\b\\)?\\]?`, "g");
}

const GROUP_WORDS = {
  combat: /\bcombat\b|\battack/i,
  melee: /\bmelee\b|\bbrawl|\blightsaber/i,
  ranged: /\branged\b|\bgunnery\b|\bblaster|\bshoot|\bAim\b/i,
  social: /\bsocial\b/i,
  crafting: /\bcraft|\bconstruct|\bbuild|\bmodif(y|ies|ied|ication)|\battachment|\bhard ?points?\b|\brepair/i,
  // "any checks made to escape" is narrowed by what follows, so it is not every check
  any: /\b(any|all|every) (skill )?checks?\b(?! (made|to|for|when|that|using|involving|against|targeting|during))|\bany skill\b/i,
};
const SOCIAL_CONTEXT = /oppos|resist|social|Charm|Coercion|Deception|Leadership|Negotiation/i;
const CHARACTERISTIC = /\b(Brawn|Agility|Intellect|Cunning|Willpower|Presence)[- ]based\b/g;

/**
 * Tags for one talent.
 * skills: { key: characteristic } for the actor's skills.
 * Returns { skills: string[], groups: string[], any: boolean }.
 */
export function autoTags(description, attributes, skills) {
  const direct = new Set();
  const groups = new Set();
  const keys = Object.keys(skills);

  // modifiers the system already applies (Skill Boost, Skill Rank, Career Skill, ...)
  for (const a of Object.values(attributes ?? {})) {
    const type = String(a?.modtype ?? "");
    if ((type.startsWith("Skill") || type === "Career Skill") && keys.includes(a.mod)) direct.add(a.mod);
  }

  const original = toText(description);
  let text = original;
  // specific skill names first, longest first, and removed so "Ranged (Light)" isn't also read as generic "ranged"
  for (const key of keys.slice().sort((a, b) => b.length - a.length)) {
    const re = skillPattern(key);
    if (re.test(text)) { direct.add(key); text = text.replace(re, " ¤ "); }
  }
  // bare "Knowledge" or "Piloting" means every skill of that family
  for (const base of new Set(keys.filter((k) => k.includes(":")).map((k) => k.split(":")[0].trim()))) {
    if (new RegExp(`\\b${esc(base)}\\b`).test(text)) keys.filter((k) => k.startsWith(base + ":")).forEach((k) => direct.add(k));
  }
  for (const m of original.matchAll(CHARACTERISTIC)) {
    keys.filter((k) => skills[k] === m[1]).forEach((k) => direct.add(k));
  }

  for (const g of ["melee", "ranged", "social", "crafting"]) if (GROUP_WORDS[g].test(text)) groups.add(g);
  // "combat check" counts as both, unless the talent already says melee or ranged ("melee combat check")
  const side = (g) => groups.has(g) || [...direct].some((s) => GROUPS[g].skills.includes(s));
  if (GROUP_WORDS.combat.test(text) && !side("melee") && !side("ranged")) { groups.add("melee"); groups.add("ranged"); }
  // Cool and Discipline only count as social when they resist a social check
  for (const sentence of original.split(/[.;]\s/)) {
    if (/\b(Cool|Discipline)\b/.test(sentence) && SOCIAL_CONTEXT.test(sentence)) groups.add("social");
  }

  return { skills: [...direct], groups: [...groups], any: GROUP_WORDS.any.test(text) };
}

/** Whether tags match a filter value: "" (all), a group id, or a skill key. */
export function matches(tags, filter) {
  if (!filter) return true;
  if (tags.any) return true;
  const g = GROUPS[filter];
  if (g) return tags.groups.includes(filter) || tags.skills.some((s) => g.skills.includes(s));
  if (tags.skills.includes(filter)) return true;
  return tags.groups.some((id) => GROUPS[id]?.skills.includes(filter));
}
