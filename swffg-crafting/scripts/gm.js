// Requests only a GM can carry out (creating actors, advancing world time), sent through the module socket to the
// active GM's client, which answers the asking user (spec: Phase 4, Droids: "the droid is created on the GM's client").
import { ID } from "./adapter.js";
import { L } from "./i18n.js";

const SOCKET = `module.${ID}`;
const pending = new Map();
const isActiveGM = () => game.user.isGM && game.user === game.users.activeGM;

const HANDLERS = {
  /** Creates an actor owned by every owner of the crafter. data: actor data; crafter: the crafting actor's uuid. */
  async createActor({ data, crafter }) {
    const OWN = CONST.DOCUMENT_OWNERSHIP_LEVELS;
    const source = await fromUuid(crafter);
    const ownership = { default: OWN.NONE };
    for (const u of game.users) if (!u.isGM && source?.testUserPermission(u, "OWNER")) ownership[u.id] = OWN.OWNER;
    const actor = await Actor.create({ ...data, ownership });
    return actor.uuid;
  },
  /** Advances the world clock (spec: Settings, Advance world time by craft time). */
  async advanceTime({ seconds }) {
    await game.time.advance(seconds);
    return game.time.worldTime;
  },
};

/** Socket listener; called on ready. */
export function registerGM() {
  game.socket.on(SOCKET, async (msg) => {
    if (msg?.type === "gm-reply" && msg.to === game.user.id) {
      pending.get(msg.rid)?.(msg);
      pending.delete(msg.rid);
    } else if (msg?.type === "gm-request" && isActiveGM()) {
      let reply;
      try {
        reply = { ok: true, result: await HANDLERS[msg.action](msg.payload) };
      } catch (err) {
        console.error(`${ID} | GM request ${msg.action}`, err);
        reply = { ok: false, error: err.message };
      }
      game.socket.emit(SOCKET, { type: "gm-reply", rid: msg.rid, to: msg.from, ...reply });
    }
  });
}

/** Runs a GM action here if this user is a GM, otherwise on the active GM's client. Rejects when no GM is connected. */
export function asGM(action, payload) {
  if (game.user.isGM) return HANDLERS[action](payload);
  if (!game.users.activeGM) return Promise.reject(new Error(L("GM.NoGM")));
  return new Promise((resolve, reject) => {
    const rid = foundry.utils.randomID();
    const timer = setTimeout(() => { pending.delete(rid); reject(new Error(L("GM.NoAnswer"))); }, 20000);
    pending.set(rid, (m) => { clearTimeout(timer); if (m.ok) resolve(m.result); else reject(new Error(m.error)); });
    game.socket.emit(SOCKET, { type: "gm-request", action, payload, rid, from: game.user.id });
  });
}

/** Advances world time by a craft's hours when the GM turned the setting on. Never blocks a craft. */
export async function advanceTime(hours) {
  if (!game.settings.get(ID, "advanceTime") || !(hours > 0)) return;
  try {
    await asGM("advanceTime", { seconds: hours * 3600 });
  } catch (err) {
    ui.notifications.warn(L("GM.TimeNotAdvanced", { error: err.message }));
  }
}
