// Document writes for Apply and End. They run on the GM's client (players reach it through the socket),
// because targets are usually other players' actors and the Destiny pool is a world setting.
import { ID, MELD_LABEL, forceTalents } from "./rules.js";

const EFFECT_NAME = "Battle Meditation";
const n = (v) => Number(v) || 0;
const pending = new Map();

/** The caster's live Battle Meditation, or null. */
export const activeState = (actor) => actor?.getFlag(ID, "active") ?? null;

/**
 * Runs a GM operation: here if this user is a GM, else through the active GM's client.
 * Resolves with the operation's result; rejects with its error message.
 */
export function runAsGM(action, data) {
  if (game.user.isGM) return OPS[action](data, game.user);
  if (!game.users.activeGM) return Promise.reject(new Error("A GM must be logged in to apply Battle Meditation."));
  const reqId = foundry.utils.randomID();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(reqId); reject(new Error("The GM's client did not answer.")); }, 15000);
    pending.set(reqId, { resolve, reject, timer });
    game.socket.emit(`module.${ID}`, { type: "request", reqId, userId: game.user.id, action, data });
  });
}

/** Socket listener: the active GM runs requests, the requester gets the answer. */
export function registerSocket() {
  game.socket.on(`module.${ID}`, async (msg) => {
    if (msg?.type === "response") {
      const p = pending.get(msg.reqId);
      if (!p) return;
      pending.delete(msg.reqId); clearTimeout(p.timer);
      return msg.ok ? p.resolve(msg.result) : p.reject(new Error(msg.error));
    }
    if (msg?.type !== "request" || !game.users.activeGM?.isSelf || !OPS[msg.action]) return;
    const reply = (body) => game.socket.emit(`module.${ID}`, { type: "response", reqId: msg.reqId, ...body });
    try {
      const user = game.users.get(msg.userId);
      reply({ ok: true, result: await OPS[msg.action](msg.data, user) });
    } catch (err) {
      console.error(`${ID} |`, err);
      reply({ ok: false, error: err.message });
    }
  });
}

async function casterFor(uuid, user) {
  const caster = await fromUuid(uuid);
  if (!caster) throw new Error("Battle Meditation user not found.");
  if (!caster.testUserPermission(user, "OWNER")) throw new Error(`${user.name} does not own ${caster.name}.`);
  return caster;
}

/** Talent item data for a Battle Meld copy at the given rank. */
async function meldItemData(talent) {
  let data;
  if (talent.source?.itemUuid) {
    data = (await fromUuid(talent.source.itemUuid))?.toObject();
  }
  if (!data) {
    const t = talent.source?.spec ?? {};
    data = { type: "talent", system: { description: t.description ?? "", activation: { value: t.activation ?? "Passive" }, isForceTalent: true, ranks: { ranked: !!t.isRanked, current: 1 } } };
  }
  delete data._id;
  data.name = `${talent.name} (${MELD_LABEL})`;
  data.system.ranks = { ...(data.system.ranks ?? {}), ranked: talent.ranked, current: talent.ranked ? talent.rank : 1 };
  foundry.utils.setProperty(data, `flags.${ID}`, { source: talent.casterUuid, meld: talent.name });
  return data;
}

/**
 * Apply. data: { casterUuid, targets: [uuid], successes, skill: {key, rank}|null,
 * talent: {name, ranked, rank, source}|null, commit, strain, destiny, summary }
 */
async function apply(data, user) {
  const caster = await casterFor(data.casterUuid, user);
  if (activeState(caster)) throw new Error(`${caster.name} already has Battle Meditation running. End it first.`);
  if (data.destiny && n(game.settings.get("starwarsffg", "dPoolLight")) < 1) throw new Error("No light side Destiny point to flip for Battle Meld.");

  const targets = (await Promise.all(data.targets.map((u) => fromUuid(u)))).filter(Boolean);
  for (const actor of targets) {
    const changes = Object.keys(actor.system.skills ?? {}).map((key) => ({
      key: `system.skills.${key}.success`, mode: CONST.ACTIVE_EFFECT_MODES.ADD, value: String(data.successes),
    }));
    const flag = { source: caster.uuid };
    const natural = n(actor.system.skills?.[data.skill?.key]?.rank);
    if (data.skill && natural < data.skill.rank) {
      // UPGRADE runs after the ADD effects XP purchases use, so the shared rank wins only when higher
      changes.push({ key: `system.skills.${data.skill.key}.rank`, mode: CONST.ACTIVE_EFFECT_MODES.UPGRADE, value: String(data.skill.rank) });
      Object.assign(flag, { skill: data.skill.key, natural, rank: data.skill.rank });
    }
    await actor.createEmbeddedDocuments("ActiveEffect", [{
      name: EFFECT_NAME, img: "icons/svg/aura.svg", origin: caster.uuid, changes, flags: { [ID]: flag },
    }]);
    if (data.talent) {
      const own = forceTalents(actor).get(data.talent.name);
      if (!own || (data.talent.ranked && own.rank < data.talent.rank)) {
        await actor.createEmbeddedDocuments("Item", [await meldItemData({ ...data.talent, casterUuid: caster.uuid })]);
      }
    }
  }

  const fp = caster.system.stats?.forcePool;
  const update = {};
  const committed = data.commit ? 3 : 0;
  if (committed) update["system.stats.forcePool.value"] = n(caster._source.system.stats?.forcePool?.value) + committed;
  if (data.strain) update["system.stats.strain.value"] = n(caster._source.system.stats?.strain?.value) + 4;
  update[`flags.${ID}.active`] = { targets: targets.map((a) => a.uuid), committed, summary: data.summary, startedBy: user.id };
  await caster.update(update);
  if (data.destiny) {
    await game.settings.set("starwarsffg", "dPoolLight", n(game.settings.get("starwarsffg", "dPoolLight")) - 1);
    await game.settings.set("starwarsffg", "dPoolDark", n(game.settings.get("starwarsffg", "dPoolDark")) + 1);
  }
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
    const items = actor.items.filter((i) => i.getFlag(ID, "source") === caster.uuid).map((i) => i.id);
    if (effects.length) await actor.deleteEmbeddedDocuments("ActiveEffect", effects);
    if (items.length) await actor.deleteEmbeddedDocuments("Item", items);
    if (effects.length || items.length) cleared++;
  }
  const update = { [`flags.${ID}.-=active`]: null };
  const committed = n(state?.committed);
  if (committed) update["system.stats.forcePool.value"] = Math.max(0, n(caster._source.system.stats?.forcePool?.value) - committed);
  await caster.update(update);
  return { cleared, committed };
}

const OPS = { apply, end };
