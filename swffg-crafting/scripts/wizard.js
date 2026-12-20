// The Craft window: choose a template, roll, spend Advantage and Triumph, create the item.
import { ID, buildPool, rollCraft, skillData, skillLabel, itemData, itemFrom, itemQualities, itemSummary, finishItem, createItem, credits, addCredits, known, setKnown, schematicCount } from "./adapter.js";
import { loadData, spent, blocked, convertLight, featureLimit, costOrder, craftTemplate, craftHours, salePrice, applyFeatures, suggestTemplate, costLabel, schematicDifficulty, featureList, sourceSpecial, refund, learned, assemblyFor, skillsOfType, blastRules } from "./rules.js";
import { CATEGORIES, gameDay } from "./logdata.js";
import { writeLog } from "./log.js";
import { openSchematics } from "./windows.js";
import { KIND, stageText, stagePreview, stageCreate, stageFailure, componentsOf, droidsOf, choiceFor } from "./stages.js";
import { advanceTime } from "./gm.js";
import { openProjects, openMods } from "./projects.js";
import { openEditor } from "./editor.js";
import { L, Ln } from "./i18n.js";

const { ApplicationV2 } = foundry.applications.api;
const esc = (s) => Handlebars.escapeExpression(String(s ?? ""));
const DROPPABLE = ["weapon", "armour", "gear", "itemattachment", "shipattachment"];

/** One-line profile of item data, by item type. */
function profileText(data) {
  const stage = stageText(data);
  if (stage) return stage;
  const s = data.system;
  if (data.type === "weapon") {
    const damage = s.characteristic?.value === "Brawn" ? L("Profile.Brawn", { n: s.damage.value }) : s.damage.value;
    return L("Profile.Weapon", { skill: s.skill.value, damage, crit: s.crit.value, range: s.range.value, encumbrance: s.encumbrance.value, hardpoints: s.hardpoints.value });
  }
  if (data.type === "armour") return L("Profile.Armor", { soak: s.soak.value, defense: s.defence.value, encumbrance: s.encumbrance.value, hardpoints: s.hardpoints.value });
  if (["itemattachment", "shipattachment"].includes(data.type)) return L("Profile.Attachment", { n: s.hardpoints.value });
  return L("Profile.Gear", { n: s.encumbrance.value });
}

/** Opens (or brings forward) the Craft window for an actor. preset: { templateId, droidId, frameId } (Projects window). */
export async function openCraft(actor, preset = null) {
  if (!actor) return ui.notifications.warn(L("Wizard.NoActor"));
  if (!actor.isOwner) return ui.notifications.warn(L("Wizard.NotOwner", { name: actor.name }));
  const existing = foundry.applications.instances.get(`${ID}-${actor.id}`);
  const win = existing ?? new CraftWindow(actor, await loadData());
  if (preset && win.s.step === "choose") win.preset(preset);
  return win.render({ force: true });
}

class CraftWindow extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    classes: ["swcraft"],
    window: { title: L("Wizard.Title"), icon: "fas fa-hammer", resizable: true },
    position: { width: 520, height: 680 },
  };

  constructor(actor, data) {
    super({ id: `${ID}-${actor.id}` });
    this.actor = actor;
    this.data = data;
    const t = data.templates[0];
    this.source = null; // item dragged in to craft from
    this.s = { step: "choose", templateId: t.id, skill: t.skills[0], name: t.name, results: null, picks: [], item: null, suggestion: null,
      silhouette: null, droidId: "", choices: [], frameId: "", engineId: "", hullId: "", team: false };
    // Schematics, qualities and credits can change while the window is open (GM edits, another craft).
    this.hookId = Hooks.on("updateActor", (a) => { if (a === actor && this.s.step === "choose") this.render(); });
  }

  async close(options) {
    Hooks.off("updateActor", this.hookId);
    return super.close(options);
  }

  get title() { return L("Wizard.TitleActor", { name: this.actor.name }); }

  /** Starts on a given template and target (Program directive, Assemble). */
  preset({ templateId, droidId, frameId }) {
    this.source = null;
    Object.assign(this.s, { templateId, droidId: droidId ?? this.s.droidId, frameId: frameId ?? this.s.frameId, choices: [], suggestion: null });
    this.s.skill = this.baseTemplate.skills[0];
    this.s.name = this.kind === "directive" ? this.baseTemplate.name : (this.kind === "vehicle" ? L("Wizard.NewVehicle") : this.baseTemplate.name);
    if (this.kind === "vehicle") this.s.templateId = this.template.id;
  }

  /** Inputs a project stage needs before the roll, and why the roll can't be made yet ("" when it can). */
  stageHTML() {
    const t = this.template;
    const opts = (list, sel) => list.map(([v, label]) => `<option value="${esc(v)}" ${String(v) === String(sel) ? "selected" : ""}>${esc(label)}</option>`).join("");
    if (this.kind === "component" && t.category === "hull") {
      const sils = Array.from({ length: 10 }, (_, i) => [i, L("Wizard.Silhouette", { n: i })]);
      return { html: `<label for="swc-sil">${L("Wizard.VehicleSilhouette")}</label><select id="swc-sil" data-field="silhouette">${opts(sils, this.silhouette)}</select>`, why: "" };
    }
    if (this.kind === "directive") {
      const droids = droidsOf(this.actor);
      if (!droids.length) return { html: "", why: L("Wizard.NoDroid", { name: this.actor.name }) };
      if (!this.droid) this.s.droidId = droids[0].id;
      const d = this.droid;
      let html = `<label for="swc-droid">${L("Wizard.Droid")}</label><select id="swc-droid" data-field="droidId">${opts(droids.map((x) => [x.id, x.name]), d.id)}</select>`;
      const choose = t.profile?.choose;
      let why = "";
      if (choose && choose[0] !== "all") {
        const fixed = Object.keys(t.profile.skills ?? {});
        const keys = skillsOfType(d.system.skills, choose[2]).filter((k) => !fixed.includes(k));
        for (let i = 0; i < choose[0]; i++) {
          this.s.choices[i] ??= keys.find((k) => !this.s.choices.includes(k)) ?? keys[0];
          html += `<label for="swc-ch${i}">${Ln("Wizard.ChoiceSkill", choose[1], { type: choose[2], i: i + 1 })}</label><select id="swc-ch${i}" data-field="choice-${i}">${opts(keys.map((k) => [k, skillLabel(d, k)]), this.s.choices[i])}</select>`;
        }
        this.s.choices.length = choose[0];
        if (new Set(this.s.choices).size < this.s.choices.length) why = L("Wizard.DifferentSkills");
      }
      return { html, why };
    }
    if (this.kind === "vehicle") {
      const pick = (kind, field) => {
        const list = componentsOf(this.actor, kind);
        if (!list.find((i) => i.id === this.s[field])) this.s[field] = list[0]?.id ?? "";
        const label = L(`Wizard.Part.${kind}`);
        return list.length ? `<label for="swc-${kind}">${label}</label><select id="swc-${kind}" data-field="${field}">${opts(list.map((i) => [i.id, i.name]), this.s[field])}</select>`
          : `<span>${label}</span><span class="warn">${L("Wizard.NoneInInventory", { name: esc(this.actor.name) })}</span>`;
      };
      let html = pick("frame", "frameId") + pick("engine", "engineId") + pick("hull", "hullId");
      if (this.s.frameId && this.baseTemplate.id !== this.template.id) this.s.templateId = this.template.id;
      let why = !(this.s.frameId && this.s.engineId && this.s.hullId) ? L("Wizard.AssemblyNeeds") : "";
      if (t.profile?.team) {
        html += `<label for="swc-team">${L("Wizard.Team")}</label><span><input id="swc-team" type="checkbox" data-field="team" ${this.s.team ? "checked" : ""}> ${L("Wizard.TeamHelping", { team: esc(t.profile.team) })}</span>`;
        if (!why && !this.s.team) why = L("Wizard.ConfirmTeam", { team: t.profile.team });
      }
      return { html, why };
    }
    return { html: "", why: "" };
  }
  get baseTemplate() { return this.data.templates.find((t) => t.id === this.s.templateId); }
  /** Project stage kind of the chosen template: item, component, droid, directive or vehicle (spec: Phase 4). */
  get kind() { return KIND[this.baseTemplate.category] ?? "item"; }
  get droid() { return game.actors.get(this.s.droidId) ?? null; }
  /** Hull silhouette: chosen, else the first frame in the crafter's inventory, else 3. */
  get silhouette() {
    return Number(this.s.silhouette) || componentsOf(this.actor, "frame")[0]?.getFlag(ID, "component").stats.silhouette || 3;
  }
  /** The template for this craft, its difficulty lowered by the crafter's schematics (spec: Phase 3 decisions). Fixed once rolled. */
  get template() {
    if (this.s.craft) return this.s.craft;
    let base = this.baseTemplate;
    if (base.category === "assembly") {
      // Assembly is set by the frame's silhouette (Crafting Guide: Assembling Vehicles and Starships).
      const sil = this.actor.items.get(this.s.frameId)?.getFlag(ID, "component")?.stats.silhouette;
      base = (sil !== undefined && assemblyFor(this.data.templates, sil)) || base;
    }
    const t = craftTemplate(base, this.source && itemSummary(this.source), this.silhouette);
    const schematics = Math.min(schematicCount(this.actor, t.id), t.difficulty);
    // Each directive after the first upgrades the check once (Crafting Guide: Step 4: Program Directives).
    const upgrades = t.category === "directive" ? (this.droid?.getFlag(ID, "droid")?.directives?.length ?? 0) : 0;
    // Learning Experience: a boost on the next hilt attempt (spec: Phase 4 decisions).
    const boost = Number(this.actor.getFlag(ID, `boost.${t.category}`)) || 0;
    return { ...t, baseDifficulty: t.difficulty, schematics, difficulty: schematicDifficulty(t.difficulty, schematics), upgrades, boost };
  }
  get deducting() { return game.settings.get(ID, "deductCredits"); }
  /** Players keep a suggested template; the GM can override it (spec: craft from an existing item). */
  get locked() { return !!(this.source && this.s.suggestion?.id && !game.user.isGM); }
  get rows() { return this.data.tables[this.template.featureTable] ?? []; }
  get features() {
    const list = featureList(this.rows, this.data.tables.general, known(this.actor).qualities, this.source?.name, this.specialRows);
    const minion = this.droid?.getFlag(ID, "droid")?.minion;
    return list.filter((f) => !(f.notMinion && minion));
  }
  /** Limits on features that depend on the craft (Layered Plating up to the silhouette). */
  get limits() { return { silhouette: this.template.silhouette }; }
  /**
   * Special Quality rows from other tables this template may take: Ordnance specials on Ranged templates, since
   * grenades, mines and missiles are Ranged templates in Notion. Hilts, Melee and other tables get only their own.
   */
  get specialRows() {
    return this.template.featureTable === "ranged" ? (this.data.tables.ordnance ?? []).filter((f) => f.special) : [];
  }

  async _renderHTML() {
    return this[`${this.s.step}HTML`]();
  }

  _replaceHTML(result, content) {
    content.innerHTML = result;
  }

  _onRender() {
    const root = this.element;
    root.querySelectorAll("[data-action]").forEach((el) => el.addEventListener("click", (ev) => this.onAction(ev, el)));
    root.querySelectorAll('a[role="button"]').forEach((el) => el.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") this.onAction(ev, el); }));
    root.querySelectorAll("[data-field]").forEach((el) => el.addEventListener("change", () => this.onField(el)));
    // The name on the spend step updates as it's typed, without a re-render that would drop the focus.
    root.querySelectorAll("[data-name-input]").forEach((el) => el.addEventListener("input", () => {
      this.s.name = el.value.trim();
      const label = root.querySelector("[data-create-name]");
      if (label) label.textContent = this.s.name || this.template.name;
    }));
    if (this.dropBound) return; // the window element survives re-renders, so bind once
    this.dropBound = true;
    root.addEventListener("dragover", (ev) => ev.preventDefault());
    root.addEventListener("drop", (ev) => this.onDrop(ev));
  }

  async onDrop(ev) {
    ev.preventDefault();
    if (this.s.step !== "choose") return;
    const drop = TextEditor.getDragEventData(ev);
    if (drop?.type !== "Item") return;
    if (!game.user.isGM && !game.settings.get(ID, "craftFromItems")) return ui.notifications.warn(L("Wizard.DropOff"));
    const item = await fromUuid(drop.uuid);
    if (!item || !DROPPABLE.includes(item.type)) return ui.notifications.warn(L("Wizard.DropWrong"));
    this.source = item;
    const suggestion = suggestTemplate(this.data, itemSummary(item));
    this.s.suggestion = suggestion;
    const fits = this.data.templates.filter((t) => t.itemType === item.type);
    const id = suggestion.id ?? fits[0]?.id ?? this.s.templateId;
    this.s.templateId = id;
    this.s.skill = this.baseTemplate.skills[0];
    this.s.name = item.name;
    this.render();
  }

  onField(el) {
    const f = el.dataset.field;
    if (f === "templateId") {
      this.s.templateId = el.value;
      this.s.skill = this.baseTemplate.skills[0];
      if (!this.source) this.s.name = this.baseTemplate.name;
      this.s.choices = [];
    } else if (f.startsWith("choice-")) this.s.choices[Number(f.slice(7))] = el.value;
    else if (f === "team") this.s.team = el.checked;
    else this.s[f] = el.value;
    if (f === "droidId") this.s.choices = [];
    if (f === "frameId" && this.kind === "vehicle") this.s.templateId = this.template.id;
    this.render();
  }

  async onAction(ev, el) {
    ev.preventDefault();
    const a = el.dataset.action;
    if (a === "roll") return this.roll();
    if (a === "buy") {
      const feature = this.features.find((f) => f.id === el.dataset.feature);
      const cost = feature.costs[Number(el.dataset.cost)];
      if (blocked(feature, cost, this.s.picks, this.s.results, this.spendLimits())) return;
      const choice = await choiceFor(feature, this); // skill, talent or quirk features ask which (spec: Phase 4 decisions)
      if (choice === null) return;
      this.s.picks.push({ feature, cost, choice });
    } else if (a === "convert" || a === "unconvert") {
      const next = convertLight(this.s.results, a === "convert" ? 1 : -1, this.s.picks);
      if (!next) return ui.notifications.warn(a === "convert" ? L("Wizard.NoLightPip") : L("Wizard.AdvantageSpent"));
      this.s.results = next;
    } else if (a === "unbuy") this.s.picks.splice(Number(el.dataset.index), 1);
    else if (a === "unbuy-one") {
      const i = this.s.picks.findLastIndex((p) => p.feature.id === el.dataset.feature); // the most recent purchase
      if (i >= 0) this.s.picks.splice(i, 1);
    }
    else if (a === "create") return this.create();
    else if (a === "clear") {
      this.source = null;
      Object.assign(this.s, { suggestion: null, name: this.baseTemplate.name });
    } else if (a === "again") {
      this.source = null;
      Object.assign(this.s, { step: "choose", results: null, picks: [], item: null, suggestion: null, craft: null, deducted: 0, name: this.baseTemplate.name, team: false, creating: false, failure: null });
    }
    else if (a === "close") return this.close();
    else if (a === "schematics") return openSchematics(this.actor);
    else if (a === "projects") return openProjects(this.actor);
    else if (a === "mods") return openMods(this.actor);
    else if (a === "templates") return openEditor();
    this.render();
  }

  /** Step 1: template (or an item to craft from), skill and item name. */
  chooseHTML() {
    const t = this.template;
    const opts = (list, sel, label = (x) => x) => list.map((x) => `<option value="${esc(x.id ?? x)}" ${(x.id ?? x) === sel ? "selected" : ""}>${esc(label(x))}</option>`).join("");
    const groups = Object.entries(CATEGORIES).map(([c, label]) => {
      const list = this.data.templates.filter((x) => x.category === c && (!this.source || x.itemType === this.source.type));
      return list.length ? `<optgroup label="${esc(label)}">${opts(list, t.id, (x) => x.name)}</optgroup>` : "";
    }).join("");
    const missing = !skillData(this.actor, this.s.skill);
    const needs = t.needsItem && !this.source;
    const sug = this.s.suggestion;
    const sugText = !this.source ? "" : sug?.id ? L("Wizard.Suggested", { source: esc(sug.source) }) : sug?.source === "catalogue" ? L("Wizard.Catalogue") : L("Wizard.NoMatch");
    const noncraft = this.source && sug?.source === "catalogue" && !sug.id && !game.user.isGM;
    const stage = this.stageHTML();
    const preview = needs || stage.why ? null : this.preview().data;
    const broke = !needs && this.deducting && credits(this.actor) < t.parts;
    const extra = [t.upgrades ? `, ${Ln("Wizard.Upgraded", t.upgrades)}` : "", t.boost ? `, ${L("Wizard.Boost", { n: t.boost })}` : ""].join("");
    const schem = t.schematics ? ` (${Ln("Wizard.SchematicLess", t.schematics, { base: t.baseDifficulty })})` : "";
    const money = this.deducting ? L("Wizard.MoneyDeduct", { name: esc(this.actor.name), credits: credits(this.actor) }) : L("Wizard.MoneyTable");
    return `
      <section class="swcraft-drop">
        <h3>${L("Wizard.FromItemTitle")}</h3>
        ${this.source ? `<p><img src="${esc(this.source.img)}" alt="" width="24" height="24"> <b>${esc(this.source.name)}</b> <a role="button" tabindex="0" data-action="clear" aria-label="${L("Wizard.StopFrom", { name: esc(this.source.name) })}"><i class="fas fa-xmark"></i></a></p><p class="hint">${sugText}${this.locked ? ` ${L("Wizard.GMOnlyChange")}` : ""}</p>`
          : `<p class="hint">${L("Wizard.DropHint")}</p>`}
      </section>
      <section>
        <h3>${L("Wizard.WhatToMake")}</h3>
        <div class="swcraft-form">
          <label for="swc-t">${L("Wizard.Template")}</label>
          <select id="swc-t" data-field="templateId" ${this.locked ? "disabled" : ""}>${groups}</select>
          <label for="swc-name">${L("Wizard.ItemName")}</label>
          <input id="swc-name" type="text" maxlength="100" data-field="name" value="${esc(this.s.name)}">
          <label for="swc-skill">${L("Wizard.Skill")}</label>
          <select id="swc-skill" data-field="skill">${opts(t.skills, this.s.skill, (k) => skillLabel(this.actor, k))}</select>
          ${stage.html}
        </div>
        ${stage.why ? `<p class="warn">${esc(stage.why)}</p>` : ""}
        ${missing ? `<p class="warn">${L("Wizard.NoSkill", { name: esc(this.actor.name), skill: esc(this.s.skill) })}</p>` : ""}
        ${needs ? `<p class="warn">${L("Wizard.NeedsItem", { what: L(`Wizard.Needs.${t.category}`), stat: L(`Wizard.NeedsStat.${t.category === "code" ? "code" : "other"}`) })}</p>` : ""}
        ${noncraft ? `<p class="warn">${L("Wizard.NotCraftable")}</p>` : ""}
      </section>
      <section>
        <h3>${esc(t.name)}</h3>
        <dl class="swcraft-stats">
          <dt>${L("Wizard.Check")}</dt><dd>${L("Wizard.CheckLine", { skill: esc(skillLabel(this.actor, this.s.skill)), difficulty: needs ? L("Wizard.FromItem") : `${t.difficulty}${schem}${extra}` })}</dd>
          <dt>${L("Wizard.Materials")}</dt><dd>${needs ? L("Wizard.FromItem") : L("Wizard.Credits", { n: t.parts })}</dd>
          <dt>${L("Wizard.Time")}</dt><dd>${needs ? L("Wizard.FromItem") : L("Wizard.Hours", { n: t.hours })}</dd>
          <dt>${L("Wizard.Rarity")}</dt><dd>${needs ? L("Wizard.FromItem") : t.rarity}</dd>
          ${preview ? `<dt>${L("Wizard.Profile")}</dt><dd>${esc(profileText(preview))}</dd>` : ""}
        </dl>
        ${broke ? `<p class="warn">${L("Wizard.NeedsCredits", { name: esc(this.actor.name), n: t.parts })}</p>` : ""}
        <p class="hint">${L("Wizard.TriumphHint")} ${money} ${L("Wizard.DiceHint")}</p>
      </section>
      <footer class="swcraft-choose-footer"><button type="button" class="swcraft-roll" data-action="roll" ${missing || needs || noncraft || broke || stage.why ? "disabled" : ""}><i class="fas fa-dice-d20"></i> ${L("Wizard.Roll", { check: L(`Wizard.CheckKind.${this.kind === "directive" || this.kind === "vehicle" ? this.kind : "item"}`) })}</button>
        <button type="button" data-action="schematics"><i class="fas fa-scroll"></i> ${L("Wizard.Schematics")}</button>
        <button type="button" data-action="projects"><i class="fas fa-diagram-project"></i> ${L("Wizard.Projects")}</button>
        <button type="button" data-action="mods"><i class="fas fa-screwdriver-wrench"></i> ${L("Wizard.Mods")}</button>
        ${game.user.isGM ? `<button type="button" data-action="templates"><i class="fas fa-pen-ruler"></i> ${L("Wizard.Templates")}</button>` : ""}</footer>`;
  }

  async roll() {
    const t = this.template;
    const pool = buildPool(this.actor, this.s.skill, t.difficulty);
    if (t.upgrades) pool.upgradeDifficulty(t.upgrades);
    if (t.boost) pool.boost += t.boost;
    const label = skillLabel(this.actor, this.s.skill);
    const results = await rollCraft(this.actor, pool, L("Wizard.RollFlavor", { name: this.s.name || t.name, skill: label }), label);
    if (!results) return;
    if (t.boost) await this.actor.unsetFlag(ID, `boost.${t.category}`); // used up by this attempt
    this.s.craft = t;
    this.s.deducted = 0;
    if (this.deducting && t.parts) {
      await addCredits(this.actor, -t.parts); // spec: deducted when the roll is made, so a failure loses them
      this.s.deducted = t.parts;
    }
    this.s.results = results;
    this.s.picks = [];
    this.s.step = results.success > 0 ? "spend" : "failed";
    if (this.s.step === "failed") this.s.failure = await this.postFailure();
    this.render();
  }

  /** The roll's symbols; Advantage, Triumph and Light pips show what's left after the picks. */
  resultsHTML() {
    const r = this.s.results;
    const used = spent(this.s.picks ?? [], r);
    const pill = (k, label, spendable) => {
      const have = r[k] ?? 0;
      if (!spendable) return `<span class="swcraft-pill swcraft-pill-${k}"><b>${have}</b> ${label}</span>`;
      const left = have - (used[k] ?? 0);
      return `<span class="swcraft-pill swcraft-pill-${k}${left ? "" : " empty"}"><b>${left}</b> ${label} <small>${L("Wizard.OfLeft", { n: have })}</small></span>`;
    };
    const spend = this.s.step === "spend";
    const conv = r.converted ?? 0;
    const pips = (r.light ?? 0) + conv;
    // Spec: Spend step. Each Light pip can become one Advantage; − undoes it while that Advantage is unspent.
    const convert = spend && pips ? `<div class="swcraft-convert"><span>${L("Wizard.ConvertLabel")}</span>
        <button type="button" class="swcraft-icon" data-action="unconvert" ${conv ? "" : "disabled"} aria-label="${L("Wizard.UnconvertAria")}"><i class="fas fa-minus"></i></button>
        <b>${conv} / ${pips}</b>
        <button type="button" class="swcraft-icon" data-action="convert" ${r.light - used.light > 0 ? "" : "disabled"} aria-label="${L("Wizard.ConvertAria")}"><i class="fas fa-plus"></i></button></div>` : "";
    const note = !spend && conv ? ` <small>${L("Wizard.FromPips", { n: conv })}</small>` : "";
    return `<div class="swcraft-results">${pill("success", L("Roll.Success"), false)}${pill("advantage", L("Roll.Advantage"), spend)}${note}${pill("triumph", L("Roll.Triumph"), spend)}${pips ? pill("light", L("Roll.Light"), spend) : ""}${pill("threat", L("Roll.Threat"), false)}${pill("despair", L("Roll.Despair"), false)}</div>${convert}`;
  }

  /** The item as it will be created with the current picks. */
  preview() {
    const t = this.template;
    if (this.kind !== "item") {
      const data = stagePreview(this, this.s.name || t.name);
      return { data, ...applyFeatures(data, this.s.picks, []) };
    }
    const data = this.source ? itemFrom(this.source) : itemData(t.name, t);
    data.name = this.s.name || data.name;
    const base = this.source ? itemQualities(data) : (t.profile?.qualities ?? []).map(([name, rank]) => ({ name, rank }));
    return { data, ...applyFeatures(data, this.s.picks, base) };
  }

  /** Spend limits for the current picks: silhouette caps plus the item as it stands, for "to a maximum of" values. */
  spendLimits() {
    const { data, qualities } = this.preview();
    return { ...this.limits, preview: { data, qualities } };
  }

  /** Step 2: spend Advantage and Triumph on the feature table, cheapest Advantage cost first (spec: Spend step). */
  spendHTML() {
    const r = this.s.results;
    const t = this.template;
    const limits = this.spendLimits();
    const ordered = this.features.filter((f) => f.side === "positive").sort((a, b) => costOrder(a) - costOrder(b) || a.name.localeCompare(b.name));
    const rows = ordered.map((f) => {
      const name = esc(f.name);
      const owned = this.s.picks.filter((p) => p.feature.id === f.id).length;
      const max = featureLimit(f, this.s.picks, limits);
      const full = owned >= max;
      const group = !owned && f.group && this.s.picks.some((p) => p.feature.group === f.group);
      const tag = max === 0 ? "" : max === 1 ? L("Wizard.Once") : max < Infinity ? L("Wizard.UpTo", { n: max }) : L("Wizard.Repeatable");
      const count = owned ? `<span class="swcraft-owned">
          <button type="button" class="swcraft-icon" data-action="unbuy-one" data-feature="${esc(f.id)}" aria-label="${L("Wizard.RemoveOne", { name })}"><i class="fas fa-minus"></i></button>
          <b>${owned}${max < Infinity ? ` / ${max}` : ""}</b></span>` : "";
      const buttons = full ? `<span class="swcraft-note">${max ? L("Wizard.MaxReached") : L("Wizard.NoEffect")}</span>`
        : group ? `<span class="swcraft-note">${L("Wizard.GroupChosen")}</span>`
        : f.costs.map((c, i) => {
          const why = blocked(f, c, this.s.picks, r, limits);
          return `<button type="button" data-action="buy" data-feature="${esc(f.id)}" data-cost="${i}" ${why ? `disabled title="${esc(why)}"` : ""} aria-label="${L("Wizard.AddFor", { name, cost: esc(costLabel(c)) })}${why ? ` (${esc(why)})` : ""}"><i class="fas fa-plus"></i> ${esc(costLabel(c))}</button>`;
        }).join("");
      return `<li class="${owned ? "owned" : ""}${full || group ? " full" : ""}">
        <div class="swcraft-feature-head"><b>${name}</b>${tag ? `<span class="swcraft-tag">${tag}</span>` : ""}${count}</div>
        <div class="swcraft-buy">${buttons}</div>
        <p class="swcraft-feature-text">${esc(f.text)}</p></li>`;
    }).join("");
    const picks = this.s.picks.map((p, i) => `<li><span>${esc(p.feature.name)}${p.choice ? `: ${esc(p.choice)}` : ""}</span><span class="swcraft-tag">${esc(costLabel(p.cost))}</span>
      <button type="button" class="swcraft-icon" data-action="unbuy" data-index="${i}" aria-label="${L("Wizard.Remove", { name: esc(p.feature.name) })}" title="${L("Wizard.RemoveTitle")}"><i class="fas fa-xmark"></i></button></li>`).join("");
    const { data, qualities, duplicate, specials } = this.preview();
    const back = refund(t, this.s.picks);
    const learn = this.learnText();
    const left = spent(this.s.picks, r);
    const budget = ["advantage", "triumph", "light"].filter((k) => r[k]).map((k) => `${(r[k] ?? 0) - left[k]} ${L(`Wizard.Abbr.${k}`)}`).join(", ");
    return `
      <section>${this.resultsHTML()}<p class="hint">${L("Wizard.TriumphHint")}${(r.light ?? 0) + (r.converted ?? 0) ? ` ${L("Wizard.PipsHint")}` : ""}</p></section>
      <section>
        <div class="swcraft-form">
          <label for="swc-final-name">${L("Wizard.ItemName")}</label>
          <input id="swc-final-name" type="text" maxlength="100" data-name-input value="${esc(this.s.name || t.name)}" placeholder="${esc(t.name)}">
        </div>
      </section>
      <section class="swcraft-summary">
        <h3>${L("Wizard.ChosenFeatures")}${this.s.picks.length ? ` (${this.s.picks.length})` : ""}</h3>
        ${picks ? `<ul class="swcraft-chosen">${picks}</ul>` : `<p class="hint">${L("Wizard.NoneYet")}</p>`}
        <dl class="swcraft-stats">
          <dt>${L("Wizard.Result")}</dt><dd>${esc(profileText(data))}${duplicate ? `, ${L("Wizard.TwoCopies")}` : ""}</dd>
          ${this.kind === "item" ? `<dt>${L("Wizard.Qualities")}</dt><dd>${qualities.map((q) => esc(`${q.name} ${q.rank}`)).join(", ") || L("Wizard.None")}</dd>` : ""}
          <dt>${L("Wizard.Time")}</dt><dd>${L("Wizard.Hours", { n: craftHours(t, r.success, this.s.picks) })}</dd>
          ${specials.length ? `<dt>${L("Wizard.Special")}</dt><dd>${specials.map((q) => esc(q.name)).join(", ")}</dd>` : ""}
          <dt>${L("Wizard.Value")}</dt><dd>${L("Wizard.Credits", { n: salePrice(t, this.s.picks, r) })}</dd>
          ${back ? `<dt>${L("Wizard.CreditsBack")}</dt><dd>${back}${this.deducting ? "" : ` ${L("Wizard.SettleGM")}`}</dd>` : ""}
          ${learn ? `<dt>${L("Wizard.Learn")}</dt><dd>${esc(learn)}</dd>` : ""}
        </dl>
      </section>
      <section class="swcraft-features">
        <h3>${L("Wizard.Features")} <small>${budget ? L("Wizard.Left", { budget: esc(budget) }) : L("Wizard.NothingLeft")} · ${L("Wizard.Cheapest")}</small></h3>
        <ul>${rows}</ul>
      </section>
      <footer><button type="button" class="swcraft-roll" data-action="create"><i class="fas fa-hammer"></i> ${L("Wizard.Create")} <span data-create-name>${esc(this.s.name || t.name)}</span></button></footer>`;
  }

  async create() {
    if (this.s.item || this.s.creating) return;
    this.s.creating = true;
    const t = this.template;
    const r = this.s.results;
    const hours = craftHours(t, r.success, this.s.picks);
    const value = salePrice(t, this.s.picks, r);
    const date = new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD in local time, not UTC
    const conv = r.converted ? `<li>${Ln("Wizard.Converted", r.converted)}</li>` : "";
    const list = conv + this.s.picks.map((p) => `<li>${esc(p.feature.name)}${p.choice ? `: ${esc(p.choice)}` : ""} (${esc(costLabel(p.cost))})</li>`).join("");
    const crafted = `<h3>${L("Wizard.CraftedBy", { name: esc(this.actor.name) })}</h3><p>${L("Wizard.CraftedLine", { template: esc(t.name), date, hours })}</p>${list ? `<ul>${list}</ul>` : ""}`;
    const flags = {
      template: t.id, crafter: this.actor.uuid, date, hours,
      roll: { ...r }, features: this.s.picks.map((p) => ({ id: p.feature.id, cost: p.cost, ...(p.choice ? { choice: p.choice } : {}) })),
      ...(this.source ? { from: this.source.uuid } : {}),
    };
    const logId = foundry.utils.randomID();
    let made;
    try {
      made = this.kind === "item" ? await this.createItemStage({ hours, value, crafted, flags, logId }) : await stageCreate(this, { hours, value, crafted, flags, logId });
    } catch (err) {
      console.error(`${ID} | create`, err);
      ui.notifications.error(L("Wizard.CreateFailed", { name: this.s.name || t.name, error: err.message }));
      this.s.creating = false;
      return this.render();
    }
    this.s.item = made.doc;
    this.s.step = "done";
    const back = refund(t, this.s.picks);
    if (back && this.deducting) await addCredits(this.actor, back);
    const learn = this.learnText();
    await this.learn();
    await writeLog(this.logEntry(L("Outcome.Success"), {
      id: logId, item: made.name, itemUuid: made.doc?.uuid ?? "", copies: made.copies ?? 1, hours, value: made.value ?? value, refund: back, learned: learn,
      features: [...(r.converted ? [Ln("Wizard.Converted", r.converted)] : []), ...this.s.picks.map((p) => `${p.feature.name}${p.choice ? `: ${p.choice}` : ""} (${costLabel(p.cost)})`), ...(made.homeRules ?? []).map((n) => L("Wizard.HomeRule", { name: n }))].join("; "),
      project: made.project ?? "", ...(made.log ?? {}),
    }));
    for (const entry of made.summaries ?? []) await writeLog(entry);
    await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor: this.actor }),
      content: `<div class="swcraft-chat"><h3>${L("Wizard.ChatTitle", { actor: esc(this.actor.name), verb: L(`Wizard.Verb.${made.verb ?? "crafted"}`), item: esc(made.name) })}</h3><p>${L("Wizard.ChatLine", { template: esc(t.name), hours, value: made.value ?? value })}${(made.copies ?? 1) > 1 ? `, ${L("Wizard.ChatCopies", { n: made.copies })}` : ""}${back ? `, ${L("Wizard.ChatBack", { n: back })}` : ""}.</p>${list ? `<ul>${list}</ul>` : ""}${made.chat ?? ""}${learn ? `<p>${L("Wizard.Learned", { what: esc(learn) })}</p>` : ""}</div>`,
    });
    await advanceTime(hours);
    this.render();
  }

  /** Single-roll item crafts (Phases 1 to 3) and lightsaber hilts: the item goes into the crafter's inventory. */
  async createItemStage({ value, crafted, flags, logId }) {
    const t = this.template;
    const { data, qualities, duplicate, specials, flags: picked } = this.preview();
    finishItem(data, qualities);
    data.system.price.value = value;
    const effect = t.profile?.effect ? `<p>${esc(t.profile.effect)}</p>` : "";
    const special = specials.map((q) => `<p><b>${L("Wizard.SpecialQuality", { name: esc(q.name) })}</b> ${esc(q.text)}</p>`).join("");
    if (specials.length && data.type === "weapon") {
      data.system.special.value = [data.system.special.value, ...specials.map((q) => q.name)].filter(Boolean).join(", ");
    }
    const rules = blastRules(data.type, qualities, this.actor.items.filter((i) => i.type === "talent").map((i) => i.name));
    const blast = data.system.itemmodifier.find((q) => q.name.toLowerCase() === "blast");
    const ruleText = rules.map((r) => `<p><b>${L("Wizard.HomeRule", { name: esc(r.talent) })}:</b> ${esc(r.text)}</p>`).join("");
    if (blast && rules.length) blast.system.description = `${blast.system.description ?? ""}${ruleText}`;
    const hilt = t.category === "lightsaber";
    const note = hilt ? `<p><b>${L("Wizard.HiltHead")}</b> ${L("Wizard.HiltNote")}</p>` : "";
    data.system.description = `${this.source ? data.system.description ?? "" : effect}${note}${ruleText}${crafted}${special}`;
    const own = data.flags?.[ID] ?? {};
    data.flags = { [ID]: { ...own, ...flags, logId } };
    if (rules.length) data.flags[ID].homeRules = rules.map((r) => r.talent);
    if (hilt) Object.assign(data.flags[ID].hilt ??= {}, picked); // Personalized Design and Inlay, read by Mods
    const copies = duplicate ? 2 : 1;
    const doc = await createItem(this.actor, data, copies);
    return {
      doc, name: data.name, copies, project: hilt ? data.name : "", homeRules: rules.map((r) => r.talent),
      chat: rules.length ? `<p>${L("Wizard.HomeRules", { list: rules.map((r) => `${esc(r.talent)}: ${esc(r.text)}`).join(" ") })}</p>` : "",
    };
  }

  /** What the picks teach: schematics for this template and the dragged item's special quality. */
  learnText() {
    const { schematics, quality } = learned(this.s.picks);
    const q = quality && sourceSpecial([...this.rows, ...this.specialRows], this.source?.name);
    return [schematics ? Ln("Wizard.LearnSchematics", schematics, { name: this.template.name }) : "", q ? L("Wizard.LearnQuality", { name: q }) : ""].filter(Boolean).join(L("Wizard.And"));
  }

  /** Saves new schematics and special qualities on the crafter (spec: Phase 3 decisions). */
  async learn() {
    const { schematics, quality } = learned(this.s.picks);
    const q = quality && sourceSpecial([...this.rows, ...this.specialRows], this.source?.name);
    if (!schematics && !q) return;
    const k = known(this.actor);
    const id = this.template.id;
    if (schematics) {
      const s = k.schematics.find((x) => x.id === id);
      if (s) s.count += schematics;
      else k.schematics.push({ id, count: schematics });
    }
    if (q && !k.qualities.includes(q)) k.qualities.push(q);
    await setKnown(this.actor, k);
  }

  /** A crafting log entry for this craft (spec: Crafting log); extra holds the outcome-specific fields. */
  logEntry(outcome, extra) {
    const t = this.template;
    const r = this.s.results;
    const now = new Date();
    return {
      id: foundry.utils.randomID(), date: now.toLocaleDateString("en-CA"), time: now.toTimeString().slice(0, 5),
      gameDay: gameDay(game.time.worldTime), actorId: this.actor.id, actor: this.actor.name, user: game.user.name,
      item: this.s.name || t.name, itemUuid: "", copies: 0, template: t.name, templateId: t.id, category: t.category,
      categoryLabel: CATEGORIES[t.category], skill: skillLabel(this.actor, this.s.skill), difficulty: t.difficulty,
      schematics: t.schematics ?? 0, pool: r.pool, success: r.success ?? 0, advantage: r.advantage ?? 0, triumph: r.triumph ?? 0,
      threat: r.threat ?? 0, despair: r.despair ?? 0, features: "", parts: t.parts, deducted: this.s.deducted ?? 0,
      refund: 0, value: 0, hours: 0, outcome, learned: "", project: "", ...extra,
    };
  }

  /** Logs and announces a failed check; project stages have their own failure rules (stages.js). Returns the failure text. */
  async postFailure() {
    const t = this.template;
    const f = await stageFailure(this);
    if (f.refund && this.s.deducted) await addCredits(this.actor, f.refund); // Learning Experience keeps the materials
    await writeLog(this.logEntry(f.outcome, { project: f.project ?? "" }));
    await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor: this.actor }),
      content: `<div class="swcraft-chat"><h3>${L("Wizard.FailTitle", { actor: esc(this.actor.name), verb: L(`Wizard.FailVerb.${f.verb ?? "craft"}`), item: esc(this.s.name || t.name) })}</h3><p>${esc(f.text)}</p></div>`,
    });
    if (f.gm) {
      await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor: this.actor }), whisper: ChatMessage.getWhisperRecipients("GM"),
        content: `<div class="swcraft-chat"><h3>${esc(f.gm.title)}</h3><p>${esc(f.gm.text)}</p></div>`,
      });
    }
    return f.text;
  }

  failedHTML() {
    return `<section>${this.resultsHTML()}<p class="warn">${esc(this.s.failure ?? L("Stages.Fail.Default"))}</p></section>
      <footer><button type="button" data-action="again">${L("Wizard.Again")}</button></footer>`;
  }

  doneHTML() {
    const where = this.s.item?.documentName === "Actor" ? L(this.kind === "directive" ? "Wizard.InActorsOnline" : "Wizard.InActors") : L("Wizard.InInventory", { name: esc(this.actor.name) });
    return `<section><p><b>${esc(this.s.item?.name)}</b> ${where}.</p></section>
      <footer><button type="button" data-action="again">${L("Wizard.CraftAnother")}</button><button type="button" data-action="close">${L("Wizard.Close")}</button></footer>`;
  }
}
