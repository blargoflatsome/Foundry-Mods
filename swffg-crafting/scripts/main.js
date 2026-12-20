import { ID } from "./adapter.js";
import { openCraft } from "./wizard.js";
import { registerLog, syncPageOwnership } from "./log.js";
import { openLog } from "./windows.js";
import { registerGM } from "./gm.js";
import { openProjects, openMods } from "./projects.js";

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
  registerSettings();
  registerHooks();
});

/** Spec: Settings, with the Phase 3 decisions as defaults. */
function registerSettings() {
  game.settings.register(ID, "deductCredits", {
    name: "Deduct credits automatically", scope: "world", config: true, type: Boolean, default: false,
    hint: "Take the material cost from the character's credits when the construction check is rolled, and give back refunds.",
  });
  game.settings.register(ID, "craftFromItems", {
    name: "Players can craft from existing items", scope: "world", config: true, type: Boolean, default: true,
    hint: "Players can drag an item into the Craft window. Attachments and programs need this.",
  });
  game.settings.register(ID, "logVisibility", {
    name: "Log visibility for players", scope: "world", config: true, type: String, default: "own",
    choices: { own: "Own crafts only", all: "Everyone's crafts" },
    onChange: () => syncPageOwnership(),
  });
  game.settings.register(ID, "advanceTime", {
    name: "Advance world time by craft time", scope: "world", config: true, type: Boolean, default: false,
    hint: "Each finished craft, project stage or mod moves the world clock forward by its hours.",
  });
}

/** API and the Craft button in the token controls, beside Battle Meditation. Exported so a running world can load it for testing. */
export function registerHooks() {
  const mod = game.modules.get(ID);
  if (mod) {
    mod.api = {
      open: (actor) => openCraft(actor ?? pickActor()), log: openLog,
      projects: (actor) => openProjects(actor ?? pickActor()), mods: (actor) => openMods(actor ?? pickActor()),
    };
  }
  const ready = () => { registerLog(); registerGM(); };
  if (game.ready) ready();
  else Hooks.once("ready", ready);
  Hooks.on("updateActor", (actor, changes) => { if (changes.ownership) syncPageOwnership(); });

  Hooks.on("getSceneControlButtons", (controls) => {
    const token = controls.find((c) => c.name === "token");
    token?.tools.push({
      name: "swffg-craft", title: "Craft", icon: "fas fa-hammer", button: true,
      onClick: () => openCraft(pickActor()),
    }, {
      name: "swffg-craft-log", title: "Crafting log", icon: "fas fa-book", button: true,
      onClick: () => openLog(),
    });
  });
}
