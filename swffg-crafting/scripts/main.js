import { ID } from "./adapter.js";
import { openCraft } from "./wizard.js";
import { registerLog, syncPageOwnership } from "./log.js";
import { openLog } from "./windows.js";
import { registerGM } from "./gm.js";
import { openProjects, openMods } from "./projects.js";
import { EditorMenu, openEditor, onEditsChanged } from "./editor.js";
import { MacroMenu } from "./macros.js";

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
    Hooks.once("ready", () => ui.notifications.warn(game.i18n.format("SWCRAFT.Unsupported", { version: v })));
    return;
  }
  registerSettings();
  registerHooks();
});

/** Spec: Settings, with the Phase 3 decisions as defaults. Names and hints are lang keys (spec: Phase 5, Localization). */
function registerSettings() {
  const S = (key) => ({ name: `SWCRAFT.Settings.${key}.Name`, hint: `SWCRAFT.Settings.${key}.Hint` });
  game.settings.register(ID, "deductCredits", { ...S("DeductCredits"), scope: "world", config: true, type: Boolean, default: false });
  game.settings.register(ID, "craftFromItems", { ...S("CraftFromItems"), scope: "world", config: true, type: Boolean, default: true });
  game.settings.register(ID, "logVisibility", {
    ...S("LogVisibility"), scope: "world", config: true, type: String, default: "own",
    choices: { own: "SWCRAFT.Settings.LogVisibility.Own", all: "SWCRAFT.Settings.LogVisibility.All" },
    onChange: () => syncPageOwnership(),
  });
  game.settings.register(ID, "advanceTime", { ...S("AdvanceTime"), scope: "world", config: true, type: Boolean, default: false });
  // Spec: Phase 5, Template editor. { templates: { id: template }, hidden: [id] }, merged over data/templates.json.
  game.settings.register(ID, "templateEdits", {
    scope: "world", config: false, type: Object, default: { templates: {}, hidden: [] }, onChange: () => onEditsChanged(),
  });
  game.settings.registerMenu(ID, "templateEditor", {
    name: "SWCRAFT.Settings.Editor.Name", label: "SWCRAFT.Settings.Editor.Label", hint: "SWCRAFT.Settings.Editor.Hint",
    icon: "fas fa-pen-ruler", type: EditorMenu, restricted: true,
  });
  game.settings.registerMenu(ID, "createMacros", {
    name: "SWCRAFT.Settings.Macros.Name", label: "SWCRAFT.Settings.Macros.Label", hint: "SWCRAFT.Settings.Macros.Hint",
    icon: "fas fa-terminal", type: MacroMenu, restricted: true,
  });
}

/** API and the Craft button in the token controls, beside Battle Meditation. Exported so a running world can load it for testing. */
export function registerHooks() {
  const mod = game.modules.get(ID);
  if (mod) {
    mod.api = {
      open: (actor) => openCraft(actor ?? pickActor()), log: openLog,
      projects: (actor) => openProjects(actor ?? pickActor()), mods: (actor) => openMods(actor ?? pickActor()),
      templates: openEditor,
    };
  }
  const ready = () => { registerLog(); registerGM(); };
  if (game.ready) ready();
  else Hooks.once("ready", ready);
  Hooks.on("updateActor", (actor, changes) => { if (changes.ownership) syncPageOwnership(); });

  Hooks.on("getSceneControlButtons", (controls) => {
    const token = controls.find((c) => c.name === "token");
    token?.tools.push({
      name: "swffg-craft", title: "SWCRAFT.Tools.Craft", icon: "fas fa-hammer", button: true,
      onClick: () => openCraft(pickActor()),
    }, {
      name: "swffg-craft-log", title: "SWCRAFT.Tools.Log", icon: "fas fa-book", button: true,
      onClick: () => openLog(),
    });
  });
}
