// Hotbar macros for the module's windows (spec: Phase 5, Macros). The GM makes them once from the module settings.
import { ID } from "./adapter.js";
import { L } from "./i18n.js";

/** [name key, API call (main.js registers the API), image]. */
const MACROS = [
  ["Craft", "open", "icons/tools/smithing/hammer-sledge-steel-grey.webp"],
  ["Log", "log", "icons/sundries/books/book-red-exclamation.webp"],
  ["Projects", "projects", "icons/tools/scribal/ink-quill-pink.webp"],
  ["Mods", "mods", "icons/tools/hand/screwdriver-flat-steel-black.webp"],
];

/**
 * Creates the macros in a "Crafting" macro folder, or updates the ones already there by name, so running it twice makes
 * no copies. Players get Observer so they can put them on their hotbar.
 */
export async function createMacros() {
  if (!game.user.isGM) return ui.notifications.warn(L("Editor.GMOnly"));
  const folderName = L("Macros.Folder");
  const folder = game.folders.find((f) => f.type === "Macro" && f.name === folderName && f.getFlag(ID, "macros"))
    ?? await Folder.create({ name: folderName, type: "Macro", flags: { [ID]: { macros: true } } });
  const L1 = CONST.DOCUMENT_OWNERSHIP_LEVELS;
  let made = 0;
  for (const [key, call, img] of MACROS) {
    const data = {
      name: L(`Macros.${key}`), type: "script", img, folder: folder.id, ownership: { default: L1.OBSERVER },
      command: `game.modules.get("${ID}")?.api?.${call}();`, flags: { [ID]: { macro: call } },
    };
    const existing = game.macros.find((m) => m.getFlag(ID, "macro") === call);
    if (existing) await existing.update(data);
    else { await Macro.create(data); made++; }
  }
  ui.notifications.info(L("Macros.Done", { made, updated: MACROS.length - made, folder: folderName }));
}

/** Settings-menu entry. Foundry wants an ApplicationV2 class and only calls render(), so render runs createMacros instead. */
export class MacroMenu extends foundry.applications.api.ApplicationV2 {
  render() { createMacros(); return this; }
}
