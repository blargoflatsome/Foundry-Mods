// Every string the module adds lives in strings.js (English only, no translation files).
import { STRINGS } from "./strings.js";

/** The string at a dotted key such as "Editor.Title", with {placeholders} filled from data when given. */
export function L(key, data) {
  const s = key.split(".").reduce((o, k) => o?.[k], STRINGS);
  if (typeof s !== "string") return key;
  return data ? s.replace(/{([^}]+)}/g, (m, k) => (data[k] ?? m)) : s;
}
/** The One or Many form of a string for count n ({n} is filled in, with data). */
export function Ln(key, n, data = {}) {
  return L(`${key}.${n === 1 ? "One" : "Many"}`, { n, ...data });
}
