// Crafting rules from the Crafting Guide: data loading, spend checks, feature effects, time and price. No Foundry document calls.
import { ID } from "./adapter.js";

const RANGES = ["Engaged", "Short", "Medium", "Long", "Extreme"];
const SPEND = ["advantage", "triumph", "light"];
let cache;

/** Templates and feature tables from data/*.json, loaded once. */
export async function loadData() {
  if (cache) return cache;
  const get = async (f) => (await fetch(`modules/${ID}/data/${f}`)).json();
  const templates = await get("templates.json");
  const tables = {};
  for (const t of new Set(templates.map((x) => x.featureTable))) tables[t] = await get(`features-${t}.json`);
  cache = { templates, tables };
  return cache;
}

/** Totals spent by the picks: [{ feature, cost }]. */
export function spent(picks) {
  const out = { advantage: 0, triumph: 0, light: 0 };
  for (const { cost } of picks) for (const k of SPEND) out[k] += cost[k] ?? 0;
  return out;
}

/** Why this purchase can't be made, or "" if it can. Checks once-only limits and what's left of each result. */
export function blocked(feature, cost, picks, results) {
  if (feature.once && picks.some((p) => p.feature.id === feature.id)) return "Only once";
  const used = spent(picks);
  for (const k of SPEND) if ((cost[k] ?? 0) > (results[k] ?? 0) - used[k]) return `Not enough ${k}`;
  return "";
}

/** Spec: extra successes cut 2 hours each, to a 1-hour minimum. */
export function craftHours(template, success) {
  return Math.max(1, template.hours - 2 * Math.max(0, success - 1));
}

/** Spec (Item created): material cost +5% per Advantage spent and +10% per Triumph spent. Threat and Despair adjust it when flaws are applied. */
export function salePrice(template, picks) {
  const s = spent(picks);
  return Math.round(template.parts * (1 + 0.05 * s.advantage + 0.1 * s.triumph));
}

/**
 * Applies each picked feature's automation to the item data. Returns the qualities to add as [{ name, rank }];
 * features with no automation are only listed in the description.
 */
export function applyFeatures(data, picks) {
  const qualities = new Map();
  for (const { feature } of picks) {
    for (const op of feature.apply) {
      if (op.op === "add") {
        const v = Number(foundry.utils.getProperty(data, op.path)) || 0;
        foundry.utils.setProperty(data, op.path, Math.max(op.min ?? -Infinity, v + op.value));
      } else if (op.op === "range") {
        const i = Math.max(0, RANGES.indexOf(data.system.range.value));
        data.system.range.value = RANGES[Math.min(i + op.steps, RANGES.indexOf(op.max))];
      } else if (op.op === "quality") {
        const had = qualities.get(op.name);
        const rank = had === undefined ? op.rank : had + (op.add || 0);
        qualities.set(op.name, Math.min(op.max ?? Infinity, rank));
      }
    }
  }
  return [...qualities].map(([name, rank]) => ({ name, rank }));
}

/** Short cost label, e.g. "3 AD" or "1 TR". */
export function costLabel(cost) {
  const abbr = { advantage: "AD", triumph: "TR", threat: "TH", despair: "DE", light: "LP" };
  return Object.entries(cost).map(([k, v]) => `${v} ${abbr[k] ?? k}`).join(" + ");
}
