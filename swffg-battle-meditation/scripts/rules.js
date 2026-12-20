// Battle Meditation rules that need no Foundry document writes: limits, costs, target order, highest ranks.
// Rule text: Zeptor Nafolo's "Battle Meditation" and "Battle Meld (Advanced)" items (spec: wiki battle-meditation-manager).
export const ID = "swffg-battle-meditation";
export const POWER = "Battle Meditation";
export const MELD = "Battle Meld (Advanced)";
export const MELD_LABEL = "Battle Meld";
export const ADVERSARY = ["rival", "nemesis", "minion"];

const n = (v) => Number(v) || 0;

/** The actor's Battle Meditation force power item, if any. */
export const powerItem = (actor) => actor?.items.find((i) => i.type === "forcepower" && i.name === POWER);

/** Learned upgrade limits read from the power's upgrade names. */
export function limits(actor) {
  const item = powerItem(actor);
  const learned = Object.values(item?.system.upgrades ?? {}).filter((u) => u.islearned).map((u) => (u.name ?? "").trim());
  const count = (re) => learned.filter((nm) => re.test(nm)).length;
  return {
    hasPower: !!item,
    magnitude: count(/^Magnitude\b/i),
    range: count(/^Range\b/i),
    strength: learned.some((nm) => /^Strength\b/i.test(nm)),
    duration: learned.some((nm) => /^Duration\b/i.test(nm)),
    orders: learned.some((nm) => /^Control:\s*Orders/i.test(nm)),
    planetary: learned.some((nm) => /^Control:\s*Planetary/i.test(nm)),
    mastery: learned.some((nm) => /^Mastery\b/i.test(nm)),
    meld: !!actor?.items.find((i) => i.name === MELD),
    presence: n(actor?.system.characteristics?.Presence?.value),
  };
}

/** Light pips needed: 1 to activate, 1 per Magnitude and Range rank used, 2 for Strength. */
export const lightCost = (sel) => 1 + n(sel.magnitude) + n(sel.range) + (sel.strength ? 2 : 0);

/** Targets allowed besides the user: Presence, plus Presence per Magnitude rank used (rule text says "allies"). */
export const maxTargets = (presence, magnitude) => presence * (1 + n(magnitude));

const BANDS = ["Engaged", "Short", "Medium", "Long", "Extreme"];
/** Range label for the number of Range ranks used. */
export function rangeLabel(range, planetary) {
  const band = BANDS[Math.min(n(range), BANDS.length - 1)];
  return planetary ? `${band} (planetary scale)` : band;
}

/** Actors that can be targeted, in spec order: each PC then the rest its player owns, then everyone else. */
export function orderedTargets(actors, showAdversaries) {
  const usable = actors.filter((a) => a.system?.skills && (showAdversaries || !ADVERSARY.includes(a.type)));
  const byName = (a, b) => a.name.localeCompare(b.name);
  const players = game.users.filter((u) => !u.isGM);
  const ownerOf = (a) => players.find((u) => a.testUserPermission(u, "OWNER"));
  const pcs = usable.filter((a) => a.type === "character" && ownerOf(a)).sort(byName);
  const out = [];
  const used = new Set();
  for (const pc of pcs) {
    if (used.has(pc.uuid)) continue;
    out.push(pc); used.add(pc.uuid);
    const owner = ownerOf(pc);
    for (const a of usable.filter((x) => !used.has(x.uuid) && x.testUserPermission(owner, "OWNER")).sort(byName)) {
      out.push(a); used.add(a.uuid);
    }
  }
  return out.concat(usable.filter((a) => !used.has(a.uuid)).sort(byName));
}

const MODES = CONST.ACTIVE_EFFECT_MODES;
/**
 * A skill's rank without any Battle Meditation: the stored rank plus every other active effect on it
 * (XP purchases are ADD effects). Another caster's Mastery is already in system.skills, so never read that.
 */
export function naturalRank(actor, key) {
  // a minion group skill is set from the group size after effects run, so the prepared rank is the natural one
  if (actor?.type === "minion" && actor.system.skills?.[key]?.groupskill) return n(actor.system.skills[key].rank);
  const path = `system.skills.${key}.rank`;
  const changes = [];
  for (const e of actor?.allApplicableEffects?.() ?? []) {
    // skip our effects and any a Battle Meld copy carries over from the talent it copies
    if (!e.active || e.getFlag(ID, "source") || (e.parent?.documentName === "Item" && e.parent.getFlag(ID, "source"))) continue;
    for (const c of e.changes) if (c.key === path) changes.push({ ...c, priority: c.priority ?? c.mode * 10 });
  }
  changes.sort((a, b) => a.priority - b.priority);
  let v = n(foundry.utils.getProperty(actor?._source ?? {}, path));
  for (const c of changes) {
    const x = n(c.value);
    if (c.mode === MODES.ADD) v += x;
    else if (c.mode === MODES.MULTIPLY) v *= x;
    else if (c.mode === MODES.OVERRIDE) v = x;
    else if (c.mode === MODES.UPGRADE) v = Math.max(v, x);
    else if (c.mode === MODES.DOWNGRADE) v = Math.min(v, x);
  }
  return v;
}

/**
 * Mastery's rank change. Not UPGRADE: Foundry v12 sets the field to undefined when an UPGRADE is not higher
 * than the current value (a second caster's lower rank, or a rank bought past it). CUSTOM, handled by
 * applyMastery, after the ADD effects XP purchases use (priority 20), so the shared rank wins only when higher.
 */
export const masteryChange = (key, rank) => ({ key: `system.skills.${key}.rank`, mode: MODES.CUSTOM, value: String(rank), priority: 45 });

/**
 * Automatic successes. CUSTOM, handled by applyMastery: several casters on one target don't stack, the
 * target gets the most any one of them gives.
 */
export const successChange = (key, successes) => ({ key: `system.skills.${key}.success`, mode: MODES.CUSTOM, value: String(successes) });

// Battle Meditation successes already added per field in the current preparation, keyed on the actor's system
// object. Seeing an effect a second time on the same object means a new preparation: start over.
const added = new WeakMap();
function successAdded(actor, change) {
  let rec = added.get(actor.system);
  const seen = `${change.effect.id}|${change.key}`;
  if (!rec || rec.seen.has(seen)) added.set(actor.system, rec = { seen: new Set(), best: new Map() });
  rec.seen.add(seen);
  return rec;
}

/**
 * applyActiveEffect hook for Battle Meditation's CUSTOM changes: a Mastery change raises the rank to the shared
 * rank, never lowers it; a success change adds only what goes past the most another caster already added.
 */
export function applyMastery(actor, change, current, delta) {
  if (change.mode !== MODES.CUSTOM || !change.effect?.getFlag?.(ID, "source")) return;
  if (/^system\.skills\..+\.rank$/.test(change.key)) return foundry.utils.setProperty(actor, change.key, Math.max(n(current), n(delta)));
  if (!/^system\.skills\..+\.success$/.test(change.key)) return;
  const rec = successAdded(actor, change);
  const prev = rec.best.get(change.key) ?? 0;
  const best = Math.max(prev, n(delta));
  rec.best.set(change.key, best);
  foundry.utils.setProperty(actor, change.key, n(current) + best - prev);
}

/** Highest natural rank of a skill among actors, ignoring any Battle Meditation already on them. */
export const highestSkill = (actors, key) => Math.max(0, ...actors.map((a) => naturalRank(a, key)));

/**
 * Force talents an actor has, by name: talent items plus learned specialization-tree talents.
 * Ranked talents from several sources add up, as on the sheet; unranked count as 1.
 */
export function forceTalents(actor) {
  const out = new Map();
  const add = (name, ranked, rank, source) => {
    const cur = out.get(name);
    if (cur && ranked) cur.rank += rank;
    else if (!cur) out.set(name, { name, ranked, rank: ranked ? rank : 1, source });
  };
  for (const it of actor.items) {
    if (it.getFlag(ID, "source")) continue; // Battle Meld copies, from any caster
    if (it.type === "talent" && it.system.isForceTalent) add(it.name, !!it.system.ranks?.ranked, n(it.system.ranks?.current) || 1, { itemUuid: it.uuid });
    if (it.type === "specialization") {
      for (const t of Object.values(it.system.talents ?? {})) {
        if (t.islearned && t.isForceTalent) add(t.name, !!t.isRanked, n(t.rank) || 1, { spec: t });
      }
    }
  }
  return out;
}

/** Union of Force talents across actors, each with its highest rank, one source to copy from, and who has it. */
export function meldOptions(actors) {
  const out = new Map();
  const seen = new Set();
  for (const a of actors) {
    if (seen.has(a.uuid)) continue;
    seen.add(a.uuid);
    for (const t of forceTalents(a).values()) {
      const cur = out.get(t.name);
      const holder = { name: a.name, rank: t.rank };
      if (!cur) out.set(t.name, { ...t, holders: [holder] });
      else {
        cur.holders.push(holder);
        if (t.rank > cur.rank) Object.assign(cur, { ranked: t.ranked, rank: t.rank, source: t.source });
      }
    }
  }
  for (const t of out.values()) t.holders.sort((x, y) => y.rank - x.rank || x.name.localeCompare(y.name));
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}
