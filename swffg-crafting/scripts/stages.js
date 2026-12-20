// Phase 4 project stages (spec: Phase 4: Multi-stage crafts and Mods). Each stage is a normal crafting roll in the
// Craft window; this file builds what each stage makes: vehicle components, droid actors, directives and assembled
// vehicles, and the failed-check rules for hilts, directives and assembly.
import { ID, createItem, componentData, droidPreview, droidActorData, talentData, worldItem, vehicleActorData, shipAttachmentData, modEntry, skillLabel } from "./adapter.js";
import { combineVehicle, vehicleMod, skillsOfType } from "./rules.js";
import { asGM } from "./gm.js";
import { L } from "./i18n.js";

const esc = (s) => Handlebars.escapeExpression(String(s ?? ""));

/** Template category -> stage kind. Anything else is a single item craft. */
export const KIND = { frame: "component", engine: "component", hull: "component", chassis: "droid", directive: "directive", assembly: "vehicle" };

const CHARS = ["Brawn", "Agility", "Intellect", "Cunning", "Willpower", "Presence"];

/** Vehicle components of a kind ("frame", "engine", "hull") in the actor's inventory. */
export function componentsOf(actor, kind) {
  return actor.items.filter((i) => i.getFlag(ID, "component")?.kind === kind);
}

/** Droids this user can program: droid actors they own. The crafter's own droids first. */
export function droidsOf(actor) {
  const list = game.actors.filter((a) => a.getFlag(ID, "droid") && a.isOwner);
  return list.sort((a, b) => Number(b.getFlag(ID, "droid").crafter === actor.uuid) - Number(a.getFlag(ID, "droid").crafter === actor.uuid));
}

/** One-line text for stage data, or "" for ordinary items. */
export function stageText(data) {
  const f = data.flags?.[ID] ?? {};
  if (f.component) return componentText(f.component);
  if (f.droid?.stats) {
    const s = f.droid.stats;
    const chars = CHARS.map((k) => `${L(`Profile.Char.${k}`)} ${s.characteristics[k]}`).join(" ");
    const type = `${s.actorType[0].toUpperCase()}${s.actorType.slice(1)}`;
    return `${L("Profile.Droid", { type, silhouette: s.silhouette, chars, soak: s.soak, wounds: s.wounds })}${s.strain ? `, ${L("Profile.Strain", { n: s.strain })}` : ""}, ${L("Profile.DroidDefense", { melee: s.defMelee, ranged: s.defRanged })}`;
  }
  if (f.directive) return f.directive.summary;
  if (f.vehicle?.stats) return vehicleText(f.vehicle.stats);
  if (f.hilt) return L("Profile.Hilt", { encumbrance: data.system.encumbrance.value, hardpoints: data.system.hardpoints.value });
  return "";
}

function componentText(c) {
  const s = c.stats;
  if (c.kind === "frame") return L("Profile.Frame", s);
  if (c.kind === "engine") {
    const d = s.defense;
    return L("Profile.Engine", { speed: s.speed, defense: `${d.fore}/${d.port}/${d.starboard}/${d.aft}`, sst: s.sstPerSil, bonus: s.sstBonus ? ` + ${s.sstBonus}` : "", hardpoints: s.hardpoints });
  }
  return L("Profile.Hull", { silhouette: s.silhouette, armour: s.armour, handling: `${s.handling >= 0 ? "+" : ""}${s.handling}`, hardpoints: s.hardpoints,
    encumbrance: s.encumbrance ? L("Profile.HullEncumbrance", { n: s.encumbrance }) : "", passengers: s.passengers ? L("Profile.HullPassengers", { n: s.passengers }) : "" });
}

function vehicleText(s) {
  const d = s.defense;
  return L("Profile.Vehicle", { ...s, defense: `${d.fore}/${d.port}/${d.starboard}/${d.aft}` });
}

/** The three components chosen for Assembly, as items. */
function parts(win) {
  return ["frameId", "engineId", "hullId"].map((k) => win.actor.items.get(win.s[k]));
}

/** The directive's skills: fixed ranks plus the crafter's choices (or every skill of a type). { key: rank } */
function directiveSkills(win, droid) {
  const p = win.template.profile ?? {};
  const out = { ...(p.skills ?? {}) };
  const choose = p.choose;
  if (choose) {
    const keys = choose[0] === "all" ? skillsOfType(droid?.system.skills, choose[2]) : win.s.choices;
    for (const k of keys) if (k) out[k] = Math.max(out[k] ?? 0, choose[1]);
  }
  return out;
}

/** Data the features work on, before anything is created. */
export function stagePreview(win, name) {
  const t = win.template;
  if (win.kind === "component") return componentData(name, t);
  if (win.kind === "droid") return droidPreview(name, t);
  if (win.kind === "directive") {
    const skills = directiveSkills(win, win.droid);
    const talents = (t.profile?.talents ?? []).map(([n, r]) => `${n} ${r}`);
    const minion = win.droid?.getFlag(ID, "droid")?.minion;
    const summary = `${win.droid?.name ?? L("Stages.NoDroid")}: ${Object.entries(skills).map(([k, r]) => `${skillLabel(win.droid ?? win.actor, k)} ${r}`).join(", ") || L("Stages.NoSkills")}${talents.length ? L("Stages.Talents", { list: talents.join(", ") }) : ""}${minion ? L("Stages.Minion") : ""}`;
    return { name, type: "directive", system: {}, flags: { [ID]: { directive: { skills, summary } } } };
  }
  const [frame, engine, hull] = parts(win);
  const stats = frame && engine && hull ? combineVehicle(...[frame, engine, hull].map((i) => i.getFlag(ID, "component").stats), frame.name) : null;
  return { name, type: "vehicle", system: {}, flags: { [ID]: { vehicle: { stats } } } };
}

/** Asks which skill, talent or quirk a feature adds. Returns the choice, undefined when none is needed, or null if cancelled. */
export async function choiceFor(feature, win) {
  const op = feature.apply.find((o) => (o.op === "skill" && o.choose) || (o.op === "talent" && o.choose) || o.op === "quirk");
  if (!op) return undefined;
  const { DialogV2 } = foundry.applications.api;
  let field;
  if (op.op === "quirk") {
    field = `<label>${L("Stages.Trait")} <input type="text" name="choice" maxlength="200" required autofocus></label><p class="hint">${L("Stages.TraitHint")}</p>`;
  } else {
    let keys = [];
    const droid = win.droid;
    const planned = Object.keys(directiveSkills(win, droid));
    const has = (k) => (Number(droid?.system.skills?.[k]?.rank) || 0) > 0 || planned.includes(k);
    if (op.op === "talent") keys = win.actor.items.filter((i) => i.type === "talent").map((i) => i.name).sort();
    else if (op.choose === "droid") keys = Object.keys(droid?.system.skills ?? {}).filter(has);
    else keys = skillsOfType(droid?.system.skills, op.choose).filter((k) => !has(k));
    if (!keys.length) {
      ui.notifications.warn(L("Stages.NothingToChoose", { name: feature.name }));
      return null;
    }
    const label = (k) => (op.op === "talent" ? k : skillLabel(droid ?? win.actor, k));
    field = `<label>${op.op === "talent" ? L("Stages.Talent") : L("Stages.Skill")} <select name="choice">${keys.map((k) => `<option value="${esc(k)}">${esc(label(k))}</option>`).join("")}</select></label>`;
  }
  const value = await DialogV2.prompt({
    window: { title: feature.name }, content: `<div class="swcraft">${field}</div>`, rejectClose: false,
    ok: { label: L("Stages.Choose"), callback: (ev, button) => button.form.elements.choice.value.trim() },
  });
  return value || null;
}

/** Makes the stage's result. Returns { doc, name, copies, value, project, chat, log, summaries, verb }. */
export async function stageCreate(win, { hours, value, crafted, flags, logId }) {
  const t = win.template;
  const { data, duplicate, extras } = win.preview();
  if (win.kind === "component") {
    data.system.description = crafted;
    data.flags[ID] = { ...data.flags[ID], ...flags, logId, hours, parts: t.parts };
    const doc = await createItem(win.actor, data, duplicate ? 2 : 1);
    return { doc, name: data.name, copies: duplicate ? 2 : 1, project: data.name };
  }
  if (win.kind === "droid") return createDroid(win, data, duplicate, extras, { crafted, flags, logId, hours });
  if (win.kind === "directive") return programDroid(win, data, extras, { hours, crafted, logId });
  return assemble(win, data, { hours, value, crafted, flags, logId });
}

async function createDroid(win, data, duplicate, extras, { crafted, flags, logId, hours }) {
  const t = win.template;
  const stats = data.flags[ID].droid.stats;
  const talents = [];
  const missing = [];
  for (const { op } of extras.filter((e) => e.op.op === "talent" && e.op.name)) {
    const td = talentData(op.name, op.rank);
    if (td) talents.push(td);
    else missing.push(op.name);
  }
  const actorData = droidActorData(data.name, t, stats, win.actor.uuid, talents);
  actorData.system.biography += crafted + (missing.length ? `<p>${L("Stages.ByHand", { list: esc(missing.join(", ")) })}</p>` : "");
  Object.assign(actorData.flags[ID].droid, { logIds: [logId], parts: t.parts, hours, features: flags.features });
  const copies = duplicate ? 2 : 1; // Doppelganger: a second identical droid
  let doc;
  for (let i = 0; i < copies; i++) {
    const name = i ? `${data.name} (2)` : data.name;
    const uuid = await asGM("createActor", { data: { ...actorData, name, prototypeToken: { ...actorData.prototypeToken, name } }, crafter: win.actor.uuid });
    doc ??= await fromUuid(uuid);
  }
  const chat = `<p>${L("Stages.Offline")}</p>${missing.length ? `<p>${L("Stages.ByHand", { list: esc(missing.join(", ")) })}</p>` : ""}`;
  return { doc, name: data.name, copies, project: data.name, chat, verb: "built" };
}

/** Directive stage: skills and talents go onto the droid, which comes online (spec: Droids, stage 2). */
async function programDroid(win, data, extras, { hours, crafted, logId }) {
  const t = win.template;
  const droid = win.droid;
  const df = droid.getFlag(ID, "droid");
  const minion = df.minion;
  const update = {};
  const rankOf = (k) => Number(foundry.utils.getProperty(update, `system.skills.${k}.rank`) ?? droid.system.skills?.[k]?.rank) || 0;
  const setRank = (k, r) => {
    update[`system.skills.${k}.rank`] = r;
    if (minion) update[`system.skills.${k}.groupskill`] = true; // spec: Phase 4 risks, minion group skills
  };
  for (const [k, r] of Object.entries(data.flags[ID].directive.skills)) setRank(k, Math.max(rankOf(k), r));
  const talents = [];
  const missing = [];
  const quirks = [];
  const addTalent = (name, rank) => {
    if (droid.items.some((i) => i.type === "talent" && i.name.toLowerCase() === name.toLowerCase())) return;
    const td = talentData(name, rank);
    if (td) talents.push(td);
    else missing.push(name);
  };
  for (const [n, r] of t.profile?.talents ?? []) addTalent(n, r);
  for (const { op, choice, feature } of extras) {
    if (op.op === "skill") {
      const k = op.skill ?? choice;
      if (op.add) setRank(k, rankOf(k) + op.add);
      else setRank(k, Math.max(rankOf(k), op.rank));
    } else if (op.op === "talent") {
      const name = op.name ?? choice;
      const own = op.choose === "crafter" ? win.actor.items.find((i) => i.type === "talent" && i.name === name) : null;
      if (own) {
        const td = own.toObject();
        delete td._id;
        if (!droid.items.some((i) => i.type === "talent" && i.name === name)) talents.push(td);
      } else addTalent(name, op.rank ?? 1);
    } else if (op.op === "quirk") quirks.push(`${feature.name}: ${choice}`);
  }
  const directives = [...(df.directives ?? []), { id: t.id, name: t.name, difficulty: t.baseDifficulty, date: new Date().toLocaleDateString("en-CA"), crafter: win.actor.name }];
  const firstOnline = !df.online;
  update[`flags.${ID}.droid.directives`] = directives;
  update[`flags.${ID}.droid.online`] = true;
  update[`flags.${ID}.droid.logIds`] = [...(df.logIds ?? []), logId];
  update[`flags.${ID}.droid.hours`] = (df.hours ?? 0) + hours;
  if (quirks.length) update[`flags.${ID}.droid.quirks`] = [...(df.quirks ?? []), ...quirks];
  const bio = `${droid.system.biography ?? ""}<h3>${esc(t.name)}</h3>${crafted}${quirks.length ? `<p>${L("Stages.QuirksBio", { list: esc(quirks.join("; ")) })}</p>` : ""}${missing.length ? `<p>${L("Stages.ByHand", { list: esc(missing.join(", ")) })}</p>` : ""}`;
  update["system.biography"] = bio.replace("Offline until a directive is programmed.", L("Stages.OnlineBio")); // matches the biography adapter.js writes
  await droid.update(update);
  if (talents.length) await droid.createEmbeddedDocuments("Item", talents);
  const summaries = firstOnline ? [summaryEntry(win, {
    item: droid.name, itemUuid: droid.uuid, project: droid.name, outcome: L("Outcome.DroidOnline"),
    template: `${df.chassisName} + ${t.name}`, parts: df.parts ?? 0, hours: (df.hours ?? 0) + hours, relink: df.logIds ?? [],
    features: L("Stages.DroidFeatures", { chassis: df.chassisName, directive: t.name }),
  })] : [];
  const chat = `<p>${L("Stages.IsOnline", { name: esc(droid.name) })}${missing.length ? L("Stages.ByHandInline", { list: esc(missing.join(", ")) }) : ""}</p>`;
  return { doc: droid, name: droid.name, copies: 1, value: 0, project: droid.name, chat, summaries, verb: "programmed", log: { item: `${droid.name}: ${t.name}` } };
}

/** Assembly: the components are consumed and a vehicle actor is made with combined stats (spec: Vehicles and ships). */
async function assemble(win, data, { hours, value, crafted, flags, logId }) {
  const t = win.template;
  const [frame, engine, hull] = parts(win);
  const stats = data.flags[ID].vehicle.stats;
  const sil = stats.silhouette;
  const fc = [frame, engine, hull].map((i) => i.getFlag(ID, "component"));
  const attachments = [[engine, fc[1]], [hull, fc[2]]].map(([item, c]) => {
    const mods = [];
    for (const [label, count] of c.stats.mods ?? []) {
      const m = vehicleMod(label, sil);
      for (let i = 0; i < count; i++) mods.push(modEntry(label, {}, "", m));
    }
    return shipAttachmentData(L(`Stages.Attachment.${c.kind === "engine" ? "engine" : "hull"}`, { name: item.name }), mods, `<p>${L("Stages.BuiltIn", { kind: L(`Projects.Kind.${c.kind}`) })}</p>`);
  });
  const missing = [];
  const weapons = [];
  for (const n of stats.weapons) {
    const w = worldItem("shipweapon", n);
    if (w) weapons.push(w);
    else missing.push(n);
  }
  const cost = [frame, engine, hull].reduce((n, i) => n + (Number(i.system.price?.value) || 0), 0) + value;
  const rarity = Math.max(...[frame, engine, hull].map((i) => Number(i.system.rarity?.value) || 0));
  const crafters = await Promise.all([frame, engine, hull].map(async (i) => (await fromUuid(i.getFlag(ID, "crafter") ?? ""))?.name ?? L("Projects.Unknown")));
  const lines = [frame, engine, hull].map((i, n) => `<li>${L("Stages.BuiltBy", { name: esc(i.name), kind: L(`Projects.Kind.${["frame", "engine", "hull"][n]}`), crafter: esc(crafters[n]) })}</li>`).join("");
  const extraText = [stats.crew ? L("Stages.Crew", { n: stats.crew }) : "", stats.maxAltitude ? L("Stages.MaxAltitude", { n: stats.maxAltitude }) : "", stats.massive ? L("Stages.Massive", { n: stats.massive }) : "",
    stats.modifiable ? L("Stages.Modifiable") : "", missing.length ? L("Stages.StockWeapons", { list: missing.join(", ") }) : ""].filter(Boolean).join(" ");
  const biography = `<p>${L("Stages.AssembledFrom")}</p><ul>${lines}</ul>${extraText ? `<p>${esc(extraText)}</p>` : ""}${crafted}`;
  const compLogIds = fc.map((c, n) => [frame, engine, hull][n].getFlag(ID, "logId")).filter(Boolean);
  const vehFlags = { ...flags, logId, silhouette: sil, massive: stats.massive, modifiable: stats.modifiable, components: [frame, engine, hull].map((i) => i.name), maxSpeed: stats.maxSpeed };
  const actorData = vehicleActorData(data.name, stats, { cost, rarity, biography, items: [...attachments, ...weapons], flags: vehFlags });
  const uuid = await asGM("createActor", { data: actorData, crafter: win.actor.uuid });
  const doc = await fromUuid(uuid);
  await win.actor.deleteEmbeddedDocuments("Item", [frame.id, engine.id, hull.id]); // the final stage consumes the components
  const compHours = [frame, engine, hull].reduce((n, i) => n + (Number(i.getFlag(ID, "hours")) || 0), 0);
  const compParts = [frame, engine, hull].reduce((n, i) => n + (Number(i.getFlag(ID, "parts")) || 0), 0);
  const summaries = [summaryEntry(win, {
    item: data.name, itemUuid: uuid, project: data.name, outcome: L("Outcome.Vehicle"), template: `${frame.name} + ${engine.name} + ${hull.name}`,
    parts: compParts + t.parts, hours: compHours + hours, value: cost, relink: compLogIds,
    features: [frame, engine, hull].map((i, n) => L("Stages.PartBy", { name: i.name, crafter: crafters[n] })).join("; "),
  })];
  const chat = `<p>${L("Stages.Combined", { stats: esc(vehicleText(stats)) })}</p>${missing.length ? `<p>${L("Stages.StockWeapons", { list: esc(missing.join(", ")) })}</p>` : ""}`;
  return { doc, name: data.name, copies: 1, value: cost, project: data.name, chat, summaries, verb: "assembled" };
}

/** A project summary log entry: the finished project, with its stage entries regrouped under its name. */
function summaryEntry(win, fields) {
  const base = win.logEntry(L("Outcome.ProjectComplete"), {});
  return { ...base, id: foundry.utils.randomID(), skill: "", difficulty: 0, schematics: 0, pool: "", success: 0, advantage: 0, triumph: 0, threat: 0, despair: 0, deducted: 0, refund: 0, value: 0, copies: 1, learned: "", category: "project", categoryLabel: L("Category.projectOne"), ...fields };
}

/**
 * Failed-check rules by stage (spec: Phase 4 decisions). Returns { outcome, text, refund, gm, project, verb }.
 * Hilt: Triumph gives Learning Experience (boost next hilt attempt, materials kept); Despair is a Horrible Accident.
 * Directive: no cost beyond time. Assembly: the components are kept; the extra resources are lost.
 */
export async function stageFailure(win) {
  const t = win.template;
  const r = win.s.results;
  const name = win.s.name || t.name;
  if (t.category === "lightsaber") {
    const learn = (r.triumph ?? 0) > 0;
    const accident = (r.despair ?? 0) > 0;
    const out = { outcome: L("Outcome.MaterialsLost"), text: L("Stages.Fail.Hilt"), project: name };
    if (learn) {
      await win.actor.setFlag(ID, "boost.lightsaber", (Number(win.actor.getFlag(ID, "boost.lightsaber")) || 0) + 1);
      Object.assign(out, { outcome: L("Outcome.Learning"), text: L("Stages.Fail.Learning"), refund: accident ? 0 : win.s.deducted });
    }
    if (accident) {
      out.outcome = learn ? L("Outcome.LearningAccident") : L("Outcome.Accident");
      out.text = `${learn ? L("Stages.Fail.LearningShort") : ""}${L("Stages.Fail.Accident")}`;
      out.gm = { title: L("Stages.Fail.AccidentTitle", { name: win.actor.name }), text: L("Stages.Fail.AccidentGM", { name: win.actor.name }) };
    }
    return out;
  }
  if (t.category === "directive") {
    return { outcome: L("Outcome.TryAgain"), verb: "program", text: L("Stages.Fail.Directive"), project: win.droid?.name ?? "" };
  }
  if (t.category === "assembly") {
    return { outcome: L("Outcome.ResourcesLost"), verb: "assemble", text: L("Stages.Fail.Assembly"), project: name };
  }
  return { outcome: L("Outcome.MaterialsLost"), text: L("Stages.Fail.Default"), project: KIND[t.category] ? name : "" };
}
