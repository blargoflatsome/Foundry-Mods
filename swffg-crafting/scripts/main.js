import { ID } from "./adapter.js";
import { openCraft } from "./wizard.js";

const SYSTEM_OK = /^1\.9\d\d$/; // spec targets 1.906; module.json allows 1.906-1.910

/** Crafter for the toolbar button and API: controlled token, else the user's character, else their only owned character. */
function pickActor() {
  const token = canvas.tokens?.controlled.find((t) => t.actor?.isOwner)?.actor;
  if (token) return token;
  if (game.user.character) return game.user.character;
  const owned = game.actors.filter((a) => a.isOwner && a.type === "character" && (!game.user.isGM || a.hasPlayerOwner));
  return owned.length === 1 ? owned[0] : null;
}

Hooks.once("init", () => {
  const v = game.system.version;
  if (game.system.id !== "starwarsffg" || !SYSTEM_OK.test(v)) {
    console.warn(`${ID} | Unsupported system version ${v}; module disabled.`);
    Hooks.once("ready", () => ui.notifications.warn(`SW FFG Crafting supports StarWarsFFG 1.9xx only (found ${v}). It is inactive.`));
    return;
  }
  registerHooks();
});

/** API and the Craft button in the token controls, beside Battle Meditation. Exported so a running world can load it for testing. */
export function registerHooks() {
  const mod = game.modules.get(ID);
  if (mod) mod.api = { open: (actor) => openCraft(actor ?? pickActor()) };

  Hooks.on("getSceneControlButtons", (controls) => {
    const token = controls.find((c) => c.name === "token");
    token?.tools.push({
      name: "swffg-craft", title: "Craft", icon: "fas fa-hammer", button: true,
      onClick: () => openCraft(pickActor()),
    });
  });
}
