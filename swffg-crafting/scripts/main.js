const ID = "swffg-crafting";
const SYSTEM_OK = /^1\.9\d\d$/; // spec targets 1.906; module.json allows 1.906-1.910

Hooks.once("init", () => {
  const v = game.system.version;
  if (game.system.id !== "starwarsffg" || !SYSTEM_OK.test(v)) {
    console.warn(`${ID} | Unsupported system version ${v}; module disabled.`);
    Hooks.once("ready", () => ui.notifications.warn(`SW FFG Crafting supports StarWarsFFG 1.9xx only (found ${v}). It is inactive.`));
    return;
  }
  console.log(`${ID} | Loaded on starwarsffg ${v}`);
});
