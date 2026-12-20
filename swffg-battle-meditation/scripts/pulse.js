// Blue screen pulse for the players whose characters Battle Meditation targets. Cosmetic only: it plays once on Apply,
// then the overlay removes itself so the screen is back to normal.
import { ID } from "./rules.js";

const CLASS = "swbm-pulse";
const MAX_MS = 6000; // fallback removal if animationend never fires (tab hidden, animations off)

/**
 * Users who see the pulse: players owning a target, plus a GM whose assigned character is a target.
 * GMs own every actor, so ownership alone would flash every GM screen on every Apply.
 */
export function pulseUserIds(targets) {
  return game.users.filter((u) => u.active && targets.some((a) =>
    u.isGM ? u.character?.uuid === a.uuid : a.testUserPermission(u, "OWNER"))).map((u) => u.id);
}

/** Sends the pulse to the given users; socket messages don't echo to the sender, so this client plays its own. */
export function sendPulse(userIds) {
  if (!userIds.length) return;
  game.socket.emit(`module.${ID}`, { type: "pulse", userIds });
  if (userIds.includes(game.user.id)) playPulse();
}

/** Socket handler: only a GM may trigger it, so a player client can't flash other screens. */
export function onPulseMessage(msg, senderId) {
  if (!game.users.get(senderId)?.isGM) return;
  if (Array.isArray(msg.userIds) && msg.userIds.includes(game.user.id)) playPulse();
}

/** Plays the pulse on this client. A pulse already running restarts instead of stacking. */
export function playPulse() {
  document.querySelector(`.${CLASS}`)?.remove();
  const el = document.createElement("div");
  el.className = CLASS;
  el.setAttribute("aria-hidden", "true");
  const done = () => { clearTimeout(timer); el.remove(); };
  const timer = setTimeout(done, MAX_MS);
  el.addEventListener("animationend", done, { once: true });
  document.body.append(el);
}
