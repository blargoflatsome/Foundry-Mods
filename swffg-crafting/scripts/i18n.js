// Localization (spec: Phase 5): every string the module adds lives in lang/en.json under SWCRAFT.
/** A SWCRAFT.* string, with {placeholders} filled from data when given. */
export function L(key, data) {
  return data ? game.i18n.format(`SWCRAFT.${key}`, data) : game.i18n.localize(`SWCRAFT.${key}`);
}
