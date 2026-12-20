// The Projects window (spec: Phase 4, "A project tracker window") and the Mods window (spec: Phase 4, Mods).
import { ID, buildPool, rollCraft, skillLabel, credits, addCredits } from "./adapter.js";
import { loadData, modCheck } from "./rules.js";
import { gameDay } from "./logdata.js";
import { writeLog } from "./log.js";
import { advanceTime } from "./gm.js";
import { SimpleWindow } from "./windows.js";
import { componentsOf, droidsOf, stageText } from "./stages.js";

const esc = (s) => Handlebars.escapeExpression(String(s ?? ""));
const today = () => new Date().toLocaleDateString("en-CA");

/** A log entry outside the Craft window (crystal, backup, mod); fields fill in the rest. */
function entry(actor, fields) {
  const now = new Date();
  return {
    id: foundry.utils.randomID(), date: today(), time: now.toTimeString().slice(0, 5), gameDay: gameDay(game.time.worldTime),
    actorId: actor.id, actor: actor.name, user: game.user.name, item: "", itemUuid: "", copies: 1, template: "", templateId: "",
    category: "project", categoryLabel: "Project", skill: "", difficulty: 0, schematics: 0, pool: "", success: 0, advantage: 0,
    triumph: 0, threat: 0, despair: 0, features: "", parts: 0, deducted: 0, refund: 0, value: 0, hours: 0, outcome: "", learned: "", project: "",
    ...fields,
  };
}

function rollFields(r) {
  return { pool: r.pool, success: r.success ?? 0, advantage: r.advantage ?? 0, triumph: r.triumph ?? 0, threat: r.threat ?? 0, despair: r.despair ?? 0 };
}

async function chat(actor, title, text) {
  await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), content: `<div class="swcraft-chat"><h3>${esc(title)}</h3>${text}</div>` });
}

async function gmNote(actor, title, text) {
  await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), whisper: ChatMessage.getWhisperRecipients("GM"), content: `<div class="swcraft-chat"><h3>${esc(title)}</h3><p>${esc(text)}</p></div>` });
}

// ---------------------------------------------------------------- Projects

/** Opens (or brings forward) the Projects window for a character. */
export function openProjects(actor) {
  const existing = foundry.applications.instances.get(`${ID}-projects-${actor.id}`);
  if (existing) return existing.render({ force: true });
  return new ProjectsWindow(actor).render({ force: true });
}

class ProjectsWindow extends SimpleWindow {
  static DEFAULT_OPTIONS = { classes: ["swcraft"], window: { icon: "fas fa-diagram-project", resizable: true }, position: { width: 560, height: 640 } };

  constructor(actor) {
    super({ id: `${ID}-projects-${actor.id}` });
    this.actor = actor;
    const rerender = () => this.rendered && this.render();
    this.hooks = [["updateActor", rerender], ["createActor", rerender], ["createItem", rerender], ["updateItem", rerender], ["deleteItem", rerender]]
      .map(([h, f]) => [h, Hooks.on(h, f)]);
  }

  get title() { return `Projects: ${this.actor.name}`; }

  async close(options) {
    for (const [h, id] of this.hooks) Hooks.off(h, id);
    return super.close(options);
  }

  _onRender() {
    super._onRender();
    this.element.querySelectorAll("[data-hilt]").forEach((el) => {
      el.addEventListener("dragover", (ev) => ev.preventDefault());
      el.addEventListener("drop", (ev) => this.onCrystal(ev, el.dataset.hilt));
    });
  }

  async _renderHTML() {
    const a = this.actor;
    const hilts = a.items.filter((i) => i.getFlag(ID, "hilt"));
    const sabers = hilts.map((h) => {
      const f = h.getFlag(ID, "hilt");
      const status = f.crystal ? `Complete: ${esc(f.crystal)} installed` : "Needs a kyber crystal";
      return `<li class="${f.crystal ? "" : "swcraft-dropzone"}" ${f.crystal ? "" : `data-hilt="${h.id}"`}><div><b>${esc(h.name)}</b><div class="hint">${status}${f.attachCost > 1 ? ". Attachments cost double (double-bladed hilt)" : ""}</div></div>${f.crystal ? "" : '<span class="hint">Drop a crystal here</span>'}</li>`;
    }).join("");
    const directive = (await loadData()).templates.find((t) => t.category === "directive");
    const droids = droidsOf(a).map((d) => {
      const f = d.getFlag(ID, "droid");
      const dirs = (f.directives ?? []).map((x) => esc(x.name)).join(", ") || "none";
      return `<li><div><b>${esc(d.name)}</b> <small>(${esc(f.chassisName)}, ${f.online ? "online" : "offline"})</small>
        <div class="hint">Directives: ${dirs}. ${f.backup ? `Backup ${esc(f.backup)}.` : "No backup."}${f.quirks?.length ? ` Quirks: ${esc(f.quirks.join("; "))}.` : ""}</div></div>
        <span class="swcraft-row-actions">
          <button type="button" data-action="program" data-id="${d.id}" ${directive ? "" : "disabled"}>Program directive</button>
          <button type="button" data-action="backup" data-id="${d.id}" ${f.directives?.length ? "" : 'disabled title="Program a directive first"'}>Memory backup</button>
          <button type="button" data-action="sheet" data-id="${d.id}" aria-label="Open ${esc(d.name)}"><i class="fas fa-user"></i></button>
        </span></li>`;
    }).join("");
    const kinds = ["frame", "engine", "hull"];
    const comps = kinds.flatMap((k) => componentsOf(a, k));
    const crafter = async (i) => (await fromUuid(i.getFlag(ID, "crafter") ?? ""))?.name ?? "unknown";
    const names = await Promise.all(comps.map(crafter));
    const compRows = comps.map((i, n) => `<li><div><b>${esc(i.name)}</b> <small>built by ${esc(names[n])}, ${Number(i.getFlag(ID, "parts")) || 0} credits, ${Number(i.getFlag(ID, "hours")) || 0} hours</small><div class="hint">${esc(stageText(i))}</div></div></li>`).join("");
    const have = kinds.filter((k) => componentsOf(a, k).length);
    const cost = comps.reduce((n, i) => n + (Number(i.getFlag(ID, "parts")) || 0), 0);
    const hours = comps.reduce((n, i) => n + (Number(i.getFlag(ID, "hours")) || 0), 0);
    const vehicles = game.actors.filter((v) => v.getFlag(ID, "vehicle") && v.isOwner).map((v) => `<li><div><b>${esc(v.name)}</b><div class="hint">${esc((v.getFlag(ID, "vehicle").components ?? []).join(", "))}</div></div><button type="button" data-action="sheet" data-id="${v.id}" aria-label="Open ${esc(v.name)}"><i class="fas fa-shuttle-space"></i></button></li>`).join("");
    return `
      <section><h3>Lightsabers</h3>
        <p class="hint">Stage 1 crafts a hilt. Stage 2: drag a kyber crystal attachment onto a hilt below. No check is needed.</p>
        ${sabers ? `<ul class="swcraft-known">${sabers}</ul>` : '<p class="hint">No hilts.</p>'}</section>
      <section><h3>Droids</h3>
        <p class="hint">Stage 1 crafts a chassis (a droid actor, offline). Stage 2 programs a directive and brings it online; each directive after the first upgrades the check once.</p>
        ${droids ? `<ul class="swcraft-known">${droids}</ul>` : '<p class="hint">No droids.</p>'}</section>
      <section><h3>Vehicle components</h3>
        <p class="hint">Craft a frame, an engine and a hull in any order, even by different characters, then assemble them. Components are items, so they can be traded.</p>
        ${compRows ? `<ul class="swcraft-known">${compRows}</ul><p>So far: ${cost} credits, ${hours} hours.</p>` : '<p class="hint">No components.</p>'}
        <button type="button" data-action="assemble" ${have.length === 3 ? "" : `disabled title="Needs ${kinds.filter((k) => !have.includes(k)).join(", ")}"`}>Assemble</button></section>
      <section><h3>Vehicles</h3>${vehicles ? `<ul class="swcraft-known">${vehicles}</ul>` : '<p class="hint">None assembled.</p>'}</section>`;
  }

  async onAction(el) {
    const a = el.dataset.action;
    const { openCraft } = await import("./wizard.js");
    const data = await loadData();
    if (a === "program") return openCraft(this.actor, { templateId: data.templates.find((t) => t.category === "directive").id, droidId: el.dataset.id });
    if (a === "assemble") return openCraft(this.actor, { templateId: data.templates.find((t) => t.category === "assembly").id, frameId: componentsOf(this.actor, "frame")[0]?.id });
    if (a === "sheet") return game.actors.get(el.dataset.id)?.sheet.render(true);
    if (a === "backup") return this.backup(game.actors.get(el.dataset.id));
  }

  /** Stage 2 of a lightsaber: the crystal goes in, hilt rules apply (spec: Lightsabers). */
  async onCrystal(ev, hiltId) {
    ev.preventDefault();
    const drop = TextEditor.getDragEventData(ev);
    if (drop?.type !== "Item") return;
    const crystal = await fromUuid(drop.uuid);
    if (crystal?.type !== "itemattachment") return ui.notifications.warn("Drag a kyber crystal attachment item.");
    const hilt = this.actor.items.get(hiltId);
    const f = hilt?.getFlag(ID, "hilt");
    if (!f || f.crystal) return;
    const data = crystal.toObject();
    data._id = foundry.utils.randomID();
    const update = { "system.itemattachment": [...(hilt.system.itemattachment ?? []), data] };
    // Precision and Defensive hilts: -1 damage to the crystal (Crafting Guide: Lightsaber Templates).
    if (f.crystalDamage) update["system.attributes.crafthilt"] = { mod: "damage", modtype: "Weapon Stat", value: f.crystalDamage, isCheckbox: false };
    update[`flags.${ID}.hilt.crystal`] = crystal.name;
    update[`flags.${ID}.hilt.crystalId`] = data._id;
    update["system.description"] = (hilt.system.description ?? "").replace(/<p><b>Lightsaber hilt\.<\/b>.*?<\/p>/, `<p><b>Lightsaber.</b> Kyber crystal: ${esc(crystal.name)}.</p>`);
    await hilt.update(update);
    if (crystal.parent === this.actor) await crystal.delete(); // the crystal moves from the inventory into the hilt
    const project = hilt.name;
    const stage = entry(this.actor, { item: hilt.name, itemUuid: hilt.uuid, template: "Kyber crystal", category: "lightsaber", categoryLabel: "Lightsabers", outcome: "Crystal installed", features: crystal.name, project });
    await writeLog(stage);
    await writeLog(entry(this.actor, {
      item: hilt.name, itemUuid: hilt.uuid, template: `${hilt.getFlag(ID, "template") ?? "Hilt"} + ${crystal.name}`, outcome: "Project complete: lightsaber",
      parts: Number(hilt.system.price?.value) || 0, hours: Number(hilt.getFlag(ID, "hours")) || 0, project, relink: [hilt.getFlag(ID, "logId")].filter(Boolean),
    }));
    await chat(this.actor, `${this.actor.name} finished ${hilt.name}`, `<p>${esc(crystal.name)} installed. The lightsaber is usable.${f.crystalDamage ? ` The hilt gives ${f.crystalDamage} damage to the crystal.` : ""}${f.attachCost > 1 ? " Attachments on this hilt cost double." : ""}</p>`);
  }

  /** Memory backup: Computers check at the droid's most complex directive; records the date (spec: Droids). */
  async backup(droid) {
    const f = droid.getFlag(ID, "droid");
    const difficulty = Math.max(...f.directives.map((d) => d.difficulty || 0));
    const pool = buildPool(this.actor, "Computers", difficulty);
    const label = skillLabel(this.actor, "Computers");
    const r = await rollCraft(this.actor, pool, `Memory backup of ${droid.name}: ${label}`, label);
    if (!r) return;
    const ok = r.success > 0;
    if (ok) await droid.setFlag(ID, "droid.backup", today());
    await writeLog(entry(this.actor, { item: droid.name, itemUuid: droid.uuid, template: "Memory backup", skill: label, difficulty, outcome: ok ? "Backup made" : "Backup failed", project: droid.name, ...rollFields(r) }));
    await chat(this.actor, `${this.actor.name} ${ok ? "backed up" : "failed to back up"} ${droid.name}`, `<p>${ok ? `Backup dated ${today()}.` : "No viable backup."} Restoring a backup is narrative: the GM runs it.</p>`);
  }
}

// ---------------------------------------------------------------- Mods

/** Opens (or brings forward) the Mods window for a character. */
export function openMods(actor) {
  const existing = foundry.applications.instances.get(`${ID}-mods-${actor.id}`);
  if (existing) return existing.render({ force: true });
  return new ModsWindow(actor).render({ force: true });
}

/**
 * Every attachment with mod options the character can work on: attachments on their weapons, armor and gear, and the
 * ship attachments of vehicles they own. { key, label, host, index, vehicle, attachment, mods }
 */
function slots(actor) {
  const out = [];
  for (const item of actor.items.filter((i) => ["weapon", "armour", "gear"].includes(i.type))) {
    (item.system.itemattachment ?? []).forEach((att, index) => {
      if (att.system?.itemmodifier?.length) out.push({ key: `${item.id}:${index}`, label: `${item.name}: ${att.name}`, host: item, index, vehicle: null, attachment: att, mods: att.system.itemmodifier });
    });
  }
  for (const v of game.actors.filter((x) => x.type === "vehicle" && x.isOwner)) {
    for (const item of v.items.filter((i) => i.type === "shipattachment" && i.system.itemmodifier?.length)) {
      out.push({ key: `${v.id}:${item.id}`, label: `${v.name}: ${item.name}`, host: item, index: -1, vehicle: v, attachment: item.toObject(), mods: item.system.itemmodifier });
    }
  }
  return out;
}

class ModsWindow extends SimpleWindow {
  static DEFAULT_OPTIONS = { classes: ["swcraft"], window: { icon: "fas fa-screwdriver-wrench", resizable: true }, position: { width: 520, height: 600 } };

  constructor(actor) {
    super({ id: `${ID}-mods-${actor.id}` });
    this.actor = actor;
    this.key = "";
    const rerender = () => this.rendered && !this.busy && this.render();
    this.hooks = [["updateItem", rerender], ["updateActor", rerender]].map(([h, f]) => [h, Hooks.on(h, f)]);
  }

  get title() { return `Mods: ${this.actor.name}`; }

  async close(options) {
    for (const [h, id] of this.hooks) Hooks.off(h, id);
    return super.close(options);
  }

  get slot() {
    const list = slots(this.actor);
    return list.find((s) => s.key === this.key) ?? list[0] ?? null;
  }

  /** Difficulty reductions: own lightsaber 2, Personalized Inlay on its crystal 1, Modifiable vehicle 1 (Crafting Guide). */
  reduction(slot) {
    const hilt = slot.host.getFlag?.(ID, "hilt");
    let n = 0;
    const why = [];
    if (hilt && slot.host.getFlag(ID, "crafter") === this.actor.uuid) { n += 2; why.push("own lightsaber −2"); }
    if (hilt?.inlay && slot.attachment._id === hilt.crystalId) { n -= hilt.inlay; why.push(`Personalized Inlay −${-hilt.inlay}`); }
    const modifiable = Number(slot.vehicle?.getFlag(ID, "vehicle")?.modifiable) || 0;
    if (modifiable) { n += modifiable; why.push(`Modifiable −${modifiable}`); }
    return { n, why };
  }

  async _renderHTML() {
    const list = slots(this.actor);
    const s = this.slot;
    if (!s) return '<section><p class="hint">No attachments with mod options on this character\'s weapons, armor or gear, or on vehicles you own.</p></section>';
    this.key = s.key;
    const rec = s.attachment.flags?.[ID]?.mods ?? {};
    const failed = rec.failed ?? [];
    const red = this.reduction(s);
    const check = modCheck(rec.attempts ?? 0, !!s.vehicle, red.n);
    const useless = s.attachment.flags?.[ID]?.useless;
    const rows = s.mods.map((m) => {
      const state = m.system?.active ? "Installed" : failed.includes(m._id) ? "Failed: can't be tried again" : "";
      return `<li><span>${esc(m.name)}</span>${state ? `<span class="hint">${state}</span>` : `<button type="button" data-action="try" data-id="${esc(m._id)}" ${useless ? "disabled" : ""}>Try</button>`}</li>`;
    }).join("");
    const opts = list.map((x) => `<option value="${esc(x.key)}" ${x.key === s.key ? "selected" : ""}>${esc(x.label)}</option>`).join("");
    const money = game.settings.get(ID, "deductCredits") ? `${check.cost} credits come off ${esc(this.actor.name)}'s credits (${credits(this.actor)} now).` : `${check.cost} credits, settled with the GM.`;
    return `
      <section><div class="swcraft-form"><label for="swc-slot">Attachment</label><select id="swc-slot" data-field="slot">${opts}</select></div>
        ${useless ? '<p class="warn">This attachment is useless after a Despair.</p>' : ""}</section>
      <section><h3>Next mod check</h3>
        <dl class="swcraft-stats"><dt>Check</dt><dd>Mechanics, difficulty ${check.difficulty}${check.upgrades ? `, upgraded ${check.upgrades}` : ""} (${rec.attempts ?? 0} tried before${red.why.length ? `; ${red.why.join(", ")}` : ""})</dd>
        <dt>Cost</dt><dd>${money}</dd><dt>Time</dt><dd>${check.hours} hours (at least ${check.minHours})</dd></dl>
        <p class="hint">Each mod tried makes the next one harder, success or not. A failed mod can't be tried again on this attachment; a failure with Despair makes the attachment useless.</p></section>
      <section><h3>Mod options</h3><ul class="swcraft-known">${rows}</ul></section>`;
  }

  onField(el) {
    this.key = el.value;
    this.render();
  }

  async onAction(el) {
    if (el.dataset.action === "try") return this.tryMod(el.dataset.id);
  }

  /** One Mods check (Crafting Guide: Modifications). */
  async tryMod(modId) {
    const s = this.slot;
    const mod = s.mods.find((m) => m._id === modId);
    const rec = s.attachment.flags?.[ID]?.mods ?? {};
    const red = this.reduction(s);
    const check = modCheck(rec.attempts ?? 0, !!s.vehicle, red.n);
    const deduct = game.settings.get(ID, "deductCredits");
    if (deduct && credits(this.actor) < check.cost) return ui.notifications.warn(`${this.actor.name} needs ${check.cost} credits.`);
    const pool = buildPool(this.actor, "Mechanics", check.difficulty);
    if (check.upgrades) pool.upgradeDifficulty(check.upgrades);
    const label = skillLabel(this.actor, "Mechanics");
    const r = await rollCraft(this.actor, pool, `Mod ${mod.name} on ${s.label}: ${label}`, label);
    if (!r) return;
    this.busy = true;
    try {
      if (deduct) await addCredits(this.actor, -check.cost);
      const ok = r.success > 0;
      const useless = !ok && (r.despair ?? 0) > 0;
      const hours = ok ? Math.max(check.minHours, check.hours - 2 * Math.max(0, r.success - 1)) : check.hours;
      const flags = foundry.utils.deepClone(s.attachment.flags ?? {});
      const m = (flags[ID] ??= {});
      m.mods = { attempts: (rec.attempts ?? 0) + 1, failed: ok ? rec.failed ?? [] : [...(rec.failed ?? []), modId] };
      if (useless) m.useless = true;
      const mods = s.mods.map((x) => (x._id === modId && ok ? foundry.utils.mergeObject(foundry.utils.deepClone(x), { system: { active: true } }) : x));
      const name = useless && !s.attachment.name.endsWith("(useless)") ? `${s.attachment.name} (useless)` : s.attachment.name;
      if (s.vehicle) {
        await s.host.update({ name, flags, "system.itemmodifier": mods });
        if (ok) await this.applyVehicleMod(s.vehicle, mod);
      } else {
        const atts = foundry.utils.deepClone(s.host.system.itemattachment);
        Object.assign(atts[s.index], { name, flags });
        atts[s.index].system.itemmodifier = mods;
        await s.host.update({ "system.itemattachment": atts });
      }
      const hilt = s.host.getFlag?.(ID, "hilt");
      const outcome = ok ? "Mod installed" : useless ? "Mod failed, attachment useless" : "Mod failed";
      await writeLog(entry(this.actor, {
        item: s.label, itemUuid: s.host.uuid, template: `Mod: ${mod.name}`, category: "mod", categoryLabel: "Mods", skill: label,
        difficulty: check.difficulty, parts: check.cost, deducted: deduct ? check.cost : 0, hours: ok ? hours : 0, outcome, ...rollFields(r),
        project: hilt ? s.host.name : s.vehicle?.name ?? "",
      }));
      await chat(this.actor, `${this.actor.name}: ${outcome}`, `<p>${esc(mod.name)} on ${esc(s.label)}${ok ? `, ${hours} hour${hours === 1 ? "" : "s"}` : ""}.${useless ? " The attachment is useless." : ""}</p>`);
      if (useless && hilt) await gmNote(this.actor, `Kyber crystal at risk: ${this.actor.name}`, `A mod on ${s.host.name} failed with Despair. Decide whether its kyber crystal is destroyed.`);
      if (ok) await advanceTime(hours);
    } finally {
      this.busy = false;
      this.render();
    }
  }

  /**
   * starwarsffg 1.9xx doesn't apply ship attachment mods to vehicle stats, so an installed vehicle mod changes the
   * vehicle's stats directly (speed to a maximum of 6).
   */
  async applyVehicleMod(vehicle, mod) {
    const e = mod.flags?.[ID]?.effect ?? {};
    const st = vehicle.system.stats;
    const u = {};
    if (e.mod === "Speed") {
      const v = Math.min(e.max ?? 6, (Number(st.speed.max) || 0) + e.value);
      Object.assign(u, { "system.stats.speed.max": v, "system.stats.speed.value": v });
    } else if (e.mod === "Systemstrain") u["system.stats.systemStrain.max"] = (Number(st.systemStrain.max) || 0) + e.value;
    else if (e.mod?.startsWith("Shields.")) {
      const z = e.mod.split(".")[1].toLowerCase();
      u[`system.stats.shields.${z}`] = (Number(st.shields[z]) || 0) + e.value;
    } else if (e.mod === "Armour") u["system.stats.armour.value"] = (Number(st.armour.value) || 0) + e.value;
    else if (e.mod === "Handling") u["system.stats.handling.value"] = (Number(st.handling.value) || 0) + e.value;
    else if (e.direct === "hullTrauma") u["system.stats.hullTrauma.max"] = (Number(st.hullTrauma.max) || 0) + e.value;
    else if (e.direct === "encumbrance") u["system.stats.encumbrance.max"] = (Number(st.encumbrance.max) || 0) + e.value;
    else if (e.direct === "passengers") u["system.stats.passengerCapacity.value"] = (Number(st.passengerCapacity.value) || 0) + e.value;
    if (Object.keys(u).length) await vehicle.update(u);
  }
}
