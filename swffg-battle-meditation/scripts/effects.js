// Document writes for Apply and End. They run on the GM's client (players reach it through the socket),
// because targets are usually other players' actors and the Destiny pool is a world setting.
import { ID, MELD, MELD_LABEL, limits, forceTalents, meldOptions, naturalRank, masteryChange, successChange } from "./rules.js";
import { pulseUserIds, sendPulse, onPulseMessage } from "./pulse.js";

const EFFECT_NAME = "Battle Meditation";
const n = (v) => Number(v) || 0;
const pending = new Map();
const claims = new Map(); // reqId -> { mine, best }: lowest claim among the GM user's clients runs the request
const CLAIM_MS = 250;
let queue = Promise.resolve();

/**
 * Runs GM operations one at a time. Two casters applying or ending at once would otherwise interleave their
 * awaits: both miss a shared Battle Meld copy and create two, or overwrite each other's holders list.
 */
function serial(fn) {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

/** The caster's live Battle Meditation, or null. */
export const activeState = (actor) => actor?.getFlag(ID, "active") ?? null;

/**
 * Runs a GM operation: here if this user is a GM, else through the active GM's client.
 * Resolves with the operation's result; rejects with its error message.
 */
export function runAsGM(action, data) {
  if (game.user.isGM) return serial(() => OPS[action](data, game.user));
  if (!game.users.activeGM) return Promise.reject(new Error("A GM must be logged in to apply Battle Meditation."));
  const reqId = foundry.utils.randomID();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(reqId); reject(new Error("The GM's client did not answer.")); }, 15000);
    pending.set(reqId, { resolve, reject, timer });
    game.socket.emit(`module.${ID}`, { type: "request", reqId, action, data });
  });
}

/** Socket listener: the active GM runs requests, the requester gets the answer. */
export function registerSocket() {
  // senderId comes from Foundry's server; msg.userId is written by the sender and could name anyone, the GM included
  game.socket.on(`module.${ID}`, async (msg, senderId) => {
    if (msg?.type === "response") {
      const p = pending.get(msg.reqId);
      if (!p) return;
      pending.delete(msg.reqId); clearTimeout(p.timer);
      return msg.ok ? p.resolve(msg.result) : p.reject(new Error(msg.error));
    }
    if (msg?.type === "pulse") return onPulseMessage(msg, senderId);
    if (msg?.type === "claim") {
      if (!game.users.get(senderId)?.isGM) return;
      const c = claimFor(msg.reqId);
      c.best = Math.min(c.best, Number(msg.nonce));
      return;
    }
    if (msg?.type !== "request" || !game.users.activeGM?.isSelf || !OPS[msg.action]) return;
    // the GM user can be logged in from two windows, and isSelf is true in both: only one may run the request
    const c = claimFor(msg.reqId);
    c.mine = Math.random();
    c.best = Math.min(c.best, c.mine);
    game.socket.emit(`module.${ID}`, { type: "claim", reqId: msg.reqId, nonce: c.mine });
    await new Promise((r) => setTimeout(r, CLAIM_MS));
    if (c.best < c.mine) return;
    const reply = (body) => game.socket.emit(`module.${ID}`, { type: "response", reqId: msg.reqId, ...body });
    try {
      const user = game.users.get(senderId);
      if (!user) throw new Error("Unknown user.");
      reply({ ok: true, result: await serial(() => OPS[msg.action](msg.data, user)) });
    } catch (err) {
      console.error(`${ID} |`, err);
      reply({ ok: false, error: err.message });
    }
  });
}

/** Claim record for a request; a claim can arrive before the request itself. Dropped after a few seconds. */
function claimFor(reqId) {
  let c = claims.get(reqId);
  if (!c) {
    c = { mine: Infinity, best: Infinity };
    claims.set(reqId, c);
    setTimeout(() => claims.delete(reqId), 5000);
  }
  return c;
}

async function casterFor(uuid, user) {
  const caster = await fromUuid(uuid);
  if (!caster) throw new Error("Battle Meditation user not found.");
  if (!caster.testUserPermission(user, "OWNER")) throw new Error(`${user.name} does not own ${caster.name}.`);
  return caster;
}

/** Talent item data for a Battle Meld copy at the given rank. */
async function meldItemData(talent, { stripEffects = false } = {}) {
  let data;
  if (talent.source?.itemUuid) {
    data = (await fromUuid(talent.source.itemUuid))?.toObject();
  }
  if (!data) {
    const t = talent.source?.spec ?? {};
    // attributes carry the talent's modifiers: the system reads them from spec talents and talent items alike
    data = { type: "talent", system: { description: t.description ?? "", activation: { value: t.activation ?? "Passive" }, attributes: foundry.utils.deepClone(t.attributes ?? {}), isForceTalent: true, ranks: { ranked: !!t.isRanked, current: 1 } } };
  }
  delete data._id;
  // the target already has its own copy of the talent, whose effects still apply; copying them again would double them
  if (stripEffects) data.effects = [];
  data.name = `${talent.name} (${MELD_LABEL})`;
  data.system.ranks = { ...(data.system.ranks ?? {}), ranked: talent.ranked, current: talent.ranked ? talent.rank : 1 };
  foundry.utils.setProperty(data, `flags.${ID}`, { source: talent.casterUuid, meld: talent.name, holders: [{ uuid: talent.casterUuid, rank: talent.rank }] });
  return data;
}

/** Casters sharing a Battle Meld copy and the rank each shared; copies made before holders existed have only source. */
function meldHolders(item) {
  const holders = item.getFlag(ID, "holders");
  if (Array.isArray(holders)) return holders;
  const rank = Number(item.system.ranks?.current) || 1;
  return [{ uuid: item.getFlag(ID, "source"), rank }];
}

/** Rank and holders update for a shared copy: it shows the highest rank any remaining caster shared. */
const meldUpdate = (item, holders) => ({
  _id: item.id,
  "system.ranks.current": item.system.ranks?.ranked ? Math.max(1, ...holders.map((h) => Number(h.rank) || 1)) : 1,
  [`flags.${ID}.holders`]: holders,
  [`flags.${ID}.source`]: holders[0].uuid,
});

/** One Battle Meld copy per talent per target: join another caster's copy instead of adding a second one. */
async function addMeld(actor, talent, casterUuid, { ownsTalent = false } = {}) {
  const copy = actor.items.find((i) => i.getFlag(ID, "meld") === talent.name);
  if (!copy) return actor.createEmbeddedDocuments("Item", [await meldItemData({ ...talent, casterUuid }, { stripEffects: ownsTalent })]);
  const holders = meldHolders(copy).filter((h) => h.uuid !== casterUuid).concat({ uuid: casterUuid, rank: talent.rank });
  return actor.updateEmbeddedDocuments("Item", [meldUpdate(copy, holders)]);
}

/**
 * Apply. data: { casterUuid, targets: [uuid], successes, skill: {key, rank}|null,
 * talent: {name}|null, commit, strain, summaryRows }. Upgrades the caster hasn't learned are ignored.
 */
async function apply(data, user) {
  const caster = await casterFor(data.casterUuid, user);
  if (activeState(caster)) throw new Error(`${caster.name} already has Battle Meditation running. End it first.`);
  const lim = limits(caster);
  if (data.skill && !lim.mastery) throw new Error(`${caster.name} has not learned Mastery.`);
  if (data.talent && !lim.meld) throw new Error(`${caster.name} has no ${MELD}.`);

  const targets = (await Promise.all(data.targets.map((u) => fromUuid(u)))).filter(Boolean);
  // the request names the talent only: its rank and the item or spec talent to copy come from the caster's and
  // targets' own talents, so a request can't hand anyone an invented talent or modifiers
  const talent = data.talent ? meldOptions([caster, ...targets]).find((t) => t.name === data.talent.name) : null;
  if (data.talent && !talent) throw new Error("That talent does not belong to the caster or a target.");
  const destiny = !!talent;
  if (destiny && n(game.settings.get("starwarsffg", "dPoolLight")) < 1) throw new Error("No light side Destiny point to flip for Battle Meld.");
  const successes = data.successes === 2 && lim.strength ? 2 : 1;
  const summaryRows = Array.isArray(data.summaryRows) ? data.summaryRows.filter((r) => Array.isArray(r) && r.length === 2).map(([k, v]) => [String(k), String(v)]) : [];

  // Written before any target changes, so a failure part way still leaves End to clean up what was made
  await caster.update({ [`flags.${ID}.active`]: { targets: targets.map((a) => a.uuid), committed: 0, summaryRows, startedBy: user.id } });

  for (const actor of targets) {
    const changes = Object.keys(actor.system.skills ?? {}).map((key) => successChange(key, successes));
    const flag = { source: caster.uuid };
    const natural = data.skill ? naturalRank(actor, data.skill.key) : 0;
    if (data.skill && natural < data.skill.rank) {
      changes.push(masteryChange(data.skill.key, data.skill.rank));
      Object.assign(flag, { skill: data.skill.key, natural, rank: data.skill.rank });
    }
    await actor.createEmbeddedDocuments("ActiveEffect", [{
      name: EFFECT_NAME, img: "icons/svg/aura.svg", origin: caster.uuid, changes, flags: { [ID]: flag },
    }]);
    if (talent) {
      const own = forceTalents(actor).get(talent.name);
      if (!own || (talent.ranked && own.rank < talent.rank)) {
        await addMeld(actor, talent, caster.uuid, { ownsTalent: !!own });
      }
    }
  }

  const fp = caster.system.stats?.forcePool;
  const update = {};
  const committed = data.commit && lim.duration ? 3 : 0;
  if (committed) update["system.stats.forcePool.value"] = n(caster._source.system.stats?.forcePool?.value) + committed;
  if (data.strain && lim.planetary) update["system.stats.strain.value"] = n(caster._source.system.stats?.strain?.value) + 4;
  update[`flags.${ID}.active.committed`] = committed;
  await caster.update(update);
  if (destiny) {
    await game.settings.set("starwarsffg", "dPoolLight", n(game.settings.get("starwarsffg", "dPoolLight")) - 1);
    await game.settings.set("starwarsffg", "dPoolDark", n(game.settings.get("starwarsffg", "dPoolDark")) + 1);
  }
  sendPulse(pulseUserIds(targets));
  return { targets: targets.map((a) => a.name), committed, forcePoolMax: n(fp?.max) };
}

/** End: removes every effect and Meld copy this caster made, uncommits the dice. */
async function end(data, user) {
  const caster = await casterFor(data.casterUuid, user);
  const state = activeState(caster);
  const actors = new Map(game.actors.map((a) => [a.uuid, a]));
  for (const u of state?.targets ?? []) {
    const a = await fromUuid(u);
    if (a) actors.set(u, a);
  }
  let cleared = 0;
  for (const actor of actors.values()) {
    const effects = actor.effects.filter((e) => e.getFlag(ID, "source") === caster.uuid).map((e) => e.id);
    // a copy other casters also share stays, at the highest rank they shared
    const items = [], updates = [];
    for (const i of actor.items) {
      if (!i.getFlag(ID, "meld") && !i.getFlag(ID, "source")) continue;
      const holders = meldHolders(i);
      if (!holders.some((h) => h.uuid === caster.uuid)) continue;
      const rest = holders.filter((h) => h.uuid !== caster.uuid);
      if (rest.length) updates.push(meldUpdate(i, rest)); else items.push(i.id);
    }
    if (effects.length) await actor.deleteEmbeddedDocuments("ActiveEffect", effects);
    if (items.length) await actor.deleteEmbeddedDocuments("Item", items);
    if (updates.length) await actor.updateEmbeddedDocuments("Item", updates);
    if (effects.length || items.length || updates.length) cleared++;
  }
  const update = { [`flags.${ID}.-=active`]: null };
  const committed = n(state?.committed);
  if (committed) update["system.stats.forcePool.value"] = Math.max(0, n(caster._source.system.stats?.forcePool?.value) - committed);
  await caster.update(update);
  return { cleared, committed };
}

const OPS = { apply, end };
