// The GM's template editor (spec: Phase 5, Template editor): add, copy, edit, hide and reset templates without touching
// code. Edits are saved in a world setting and merged over the built-in data (templates.js).
import { ID, skillList } from "./adapter.js";
import { loadData, refreshTemplates, RANGES } from "./rules.js";
import { CATEGORIES } from "./logdata.js";
import { ITEM_TYPES, PROFILE_FIELDS, emptyEdits, templateStatus, slugId, parseQualities, qualitiesText, validateTemplate, checkImport } from "./templates.js";
import { SimpleWindow } from "./windows.js";
import { L } from "./i18n.js";

const esc = (s) => Handlebars.escapeExpression(String(s ?? ""));
const opt = (value, label, sel) => `<option value="${esc(value)}" ${String(value) === String(sel) ? "selected" : ""}>${esc(label)}</option>`;
const DIFFICULTIES = ["Simple", "Easy", "Average", "Hard", "Daunting", "Formidable"];
// Template keys the form has no field for; kept as they are when a template is saved (attachments, programs, hulls).
const KEPT = ["minHours", "needsItem", "hardpoints", "formula", "perSilhouette", "silhouette"];

/** The GM's saved edits, as a copy that can be changed. */
export function getEdits() {
  return foundry.utils.mergeObject(emptyEdits(), foundry.utils.deepClone(game.settings.get(ID, "templateEdits") ?? {}));
}

/** Called when the edits setting changes on any client: re-merge and fix open windows that showed a removed template. */
export function onEditsChanged() {
  const data = refreshTemplates();
  if (!data) return;
  for (const app of foundry.applications.instances.values()) {
    if (app.s?.step === "choose" && !data.templates.some((t) => t.id === app.s.templateId)) {
      app.s.templateId = data.templates[0].id;
      app.s.skill = data.templates[0].skills[0];
      app.s.name = data.templates[0].name;
    }
    if (app.s?.step === "choose" || app instanceof TemplateEditor) app.render();
  }
}

/** Opens (or brings forward) the template editor. GM only. */
export async function openEditor() {
  if (!game.user.isGM) return ui.notifications.warn(L("Editor.GMOnly"));
  const existing = foundry.applications.instances.get(`${ID}-editor`);
  if (existing) return existing.render({ force: true });
  return new TemplateEditor(await loadData()).render({ force: true });
}

/** Settings-menu entry that opens the editor (the editor itself needs the loaded data first). */
export class EditorMenu extends foundry.applications.api.ApplicationV2 {
  render() { openEditor(); return this; }
}

export class TemplateEditor extends SimpleWindow {
  static DEFAULT_OPTIONS = {
    id: `${ID}-editor`, classes: ["swcraft", "swcraft-editor"],
    window: { title: "SWCRAFT.Editor.Title", icon: "fas fa-pen-ruler", resizable: true },
    position: { width: 900, height: 700 },
  };

  constructor(data) {
    super();
    this.data = data;
    this.draft = null;  // the template in the form
    this.isNew = false;
    this.errors = [];
  }

  get skills() { return skillList(); }
  get tables() { return Object.keys(this.data.tables).sort(); }
  get allIds() { return new Set([...this.data.builtIn.map((t) => t.id), ...Object.keys(getEdits().templates)]); }

  /** Every template the editor lists: the ones in use plus hidden ones, with their status. */
  listed() {
    const edits = getEdits();
    const hidden = new Set(edits.hidden);
    const byId = new Map(this.data.builtIn.map((t) => [t.id, edits.templates[t.id] ?? t]));
    for (const t of Object.values(edits.templates)) if (!byId.has(t.id)) byId.set(t.id, t);
    return [...byId.values()].map((t) => ({ t, status: templateStatus(t.id, this.data.builtIn, edits), hidden: hidden.has(t.id) }));
  }

  /** A new template's starting values for a category: the first built-in of that category, so its special keys come along. */
  defaults(category, name = "") {
    const base = this.data.builtIn.find((t) => t.category === category) ?? this.data.builtIn[0];
    return { ...foundry.utils.deepClone(base), id: null, name };
  }

  async _renderHTML() {
    const list = this.listed();
    const tag = (x) => [x.status && `<span class="swcraft-tag">${L(`Editor.Status.${x.status}`)}</span>`, x.hidden && `<span class="swcraft-tag">${L("Editor.Status.hidden")}</span>`].filter(Boolean).join("");
    const groups = Object.entries(CATEGORIES).map(([c, label]) => {
      const rows = list.filter((x) => x.t.category === c).sort((a, b) => a.t.name.localeCompare(b.t.name));
      if (!rows.length) return "";
      return `<li><h4>${esc(label)}</h4><ul>${rows.map((x) => `<li><button type="button" class="swcraft-pick ${this.draft?.id === x.t.id ? "active" : ""}" data-action="select" data-id="${esc(x.t.id)}" ${this.draft?.id === x.t.id ? 'aria-current="true"' : ""}><span>${esc(x.t.name)}</span>${tag(x)}</button></li>`).join("")}</ul></li>`;
    }).join("");
    return `
      <div class="swcraft-editor-cols">
        <nav class="swcraft-editor-list" aria-label="${esc(L("Editor.ListLabel"))}">
          <div class="swcraft-row-actions">
            <button type="button" data-action="new"><i class="fas fa-plus"></i> ${L("Editor.New")}</button>
            <button type="button" data-action="export"><i class="fas fa-file-export"></i> ${L("Editor.Export")}</button>
            <button type="button" data-action="import"><i class="fas fa-file-import"></i> ${L("Editor.Import")}</button>
          </div>
          <ul class="swcraft-editor-groups">${groups}</ul>
        </nav>
        <div class="swcraft-editor-form">${this.draft ? this.formHTML() : `<p class="hint">${L("Editor.Intro")}</p>`}</div>
      </div>`;
  }

  /** The error message for a field, if the last Save found one. */
  err(field) {
    const e = this.errors.find((x) => x.field === field);
    return e ? `<p class="warn" id="swe-err-${field}">${esc(L(`Editor.Error.${e.key}`))}</p>` : "";
  }

  /** aria attributes tying a field to its error. */
  aria(field) {
    return this.errors.some((x) => x.field === field) ? `aria-invalid="true" aria-describedby="swe-err-${field}"` : "";
  }

  num(field, label, value, min, max) {
    return `<label for="swe-${field}">${esc(label)}</label><div><input id="swe-${field}" name="${field}" type="number" step="1" min="${min}" max="${max}" value="${esc(value)}" ${this.aria(field)}>${this.err(field)}</div>`;
  }

  /** Profile fields for weapons, armor and gear; a JSON box for everything else and for keys without a field. */
  profileHTML(t) {
    const p = t.profile ?? {};
    const fields = PROFILE_FIELDS[t.itemType] ?? [];
    const rest = Object.fromEntries(Object.entries(p).filter(([k]) => !fields.includes(k)));
    let html = "";
    if (t.itemType === "weapon") {
      html += `<label for="swe-skill">${L("Editor.WeaponSkill")}</label><div><select id="swe-skill" name="skill" ${this.aria("skill")}>${this.skills.map((s) => opt(s.key, s.label, p.skill)).join("")}</select>${this.err("skill")}</div>`;
      html += this.num("damage", L("Editor.Damage"), p.damage ?? 0, -10, 100);
      html += `<label for="swe-brawn">${L("Editor.Brawn")}</label><span><input id="swe-brawn" name="brawn" type="checkbox" ${p.brawn ? "checked" : ""}> ${L("Editor.BrawnHint")}</span>`;
      html += this.num("crit", L("Editor.Crit"), p.crit ?? 0, -10, 100);
      html += `<label for="swe-range">${L("Editor.Range")}</label><select id="swe-range" name="range">${RANGES.map((r) => opt(r, r, p.range)).join("")}</select>`;
      html += this.num("encumbrance", L("Editor.Encumbrance"), p.encumbrance ?? 0, -10, 100);
      html += this.num("hardpoints", L("Editor.HardPoints"), p.hardpoints ?? 0, -10, 100);
      html += `<label for="swe-qualities">${L("Editor.Qualities")}</label><div><input id="swe-qualities" name="qualities" type="text" maxlength="300" value="${esc(qualitiesText(p.qualities))}" aria-describedby="swe-q-hint"><p class="hint" id="swe-q-hint">${L("Editor.QualitiesHint")}</p></div>`;
      html += `<label for="swe-special">${L("Editor.Special")}</label><input id="swe-special" name="special" type="text" maxlength="300" value="${esc(p.special)}">`;
    } else if (t.itemType === "armour") {
      html += this.num("soak", L("Editor.Soak"), p.soak ?? 0, -10, 100) + this.num("defence", L("Editor.Defense"), p.defence ?? 0, -10, 100)
        + this.num("encumbrance", L("Editor.Encumbrance"), p.encumbrance ?? 0, -10, 100) + this.num("hardpoints", L("Editor.HardPoints"), p.hardpoints ?? 0, -10, 100);
    } else if (t.itemType === "gear") {
      html += this.num("encumbrance", L("Editor.Encumbrance"), p.encumbrance ?? 0, -10, 100);
      html += `<label for="swe-effect">${L("Editor.Effect")}</label><textarea id="swe-effect" name="effect" rows="3" maxlength="2000">${esc(p.effect)}</textarea>`;
    }
    // After a JSON error the box keeps what was typed, so the GM can fix it rather than start over.
    const json = this.badJSON ?? (Object.keys(rest).length || !fields.length ? JSON.stringify(rest, null, 2) : "");
    const box = `<label for="swe-profile">${L(fields.length ? "Editor.MoreProfile" : "Editor.Profile")}</label><div><textarea id="swe-profile" name="profileJSON" rows="${fields.length ? 4 : 10}" class="swcraft-json" spellcheck="false" ${this.aria("profileJSON")} aria-describedby="swe-p-hint">${esc(json)}</textarea>${this.err("profileJSON")}<p class="hint" id="swe-p-hint">${L("Editor.ProfileHint")}</p></div>`;
    return `<div class="swcraft-form">${html}${fields.length && !json ? "" : box}</div>`;
  }

  formHTML() {
    const t = this.draft;
    const edits = getEdits();
    const status = this.isNew ? "new" : templateStatus(t.id, this.data.builtIn, edits);
    const hidden = edits.hidden.includes(t.id);
    const types = ITEM_TYPES[t.category] ?? [t.itemType];
    const checked = new Set(t.skills ?? []);
    const skills = this.skills.map((s) => `<label class="swcraft-check"><input type="checkbox" name="skills" value="${esc(s.key)}" ${checked.has(s.key) ? "checked" : ""}> ${esc(s.label)}</label>`).join("");
    const kept = KEPT.filter((k) => t[k] !== undefined && t[k] !== false);
    const builtin = !this.isNew && status !== "custom";
    return `
      <form novalidate>
        <h3>${this.isNew ? L("Editor.NewTitle") : esc(t.name)} ${status && status !== "new" ? `<span class="swcraft-tag">${L(`Editor.Status.${status}`)}</span>` : ""}${hidden ? ` <span class="swcraft-tag">${L("Editor.Status.hidden")}</span>` : ""}</h3>
        ${this.errors.length ? `<p class="warn" role="alert">${L("Editor.FixErrors", { n: this.errors.length })}</p>` : ""}
        <section>
          <div class="swcraft-form">
            <label for="swe-name">${L("Editor.Name")}</label><div><input id="swe-name" name="name" type="text" maxlength="100" value="${esc(t.name)}" ${this.aria("name")}>${this.err("name")}</div>
            <label for="swe-category">${L("Editor.Category")}</label><div><select id="swe-category" name="category" data-field="category" ${this.aria("category")}>${Object.entries(CATEGORIES).map(([c, l]) => opt(c, l, t.category)).join("")}</select>${this.err("category")}</div>
            ${types.length > 1 ? `<label for="swe-itemType">${L("Editor.ItemType")}</label><div><select id="swe-itemType" name="itemType" data-field="itemType">${types.map((x) => opt(x, L(`Editor.Type.${x}`), t.itemType)).join("")}</select>${this.err("itemType")}</div>` : `<input type="hidden" name="itemType" value="${esc(types[0])}">`}
            <label for="swe-featureTable">${L("Editor.FeatureTable")}</label><div><select id="swe-featureTable" name="featureTable" ${this.aria("featureTable")}>${this.tables.map((x) => opt(x, x, t.featureTable)).join("")}</select>${this.err("featureTable")}</div>
            <label for="swe-difficulty">${L("Editor.Difficulty")}</label><div><select id="swe-difficulty" name="difficulty">${DIFFICULTIES.map((d, i) => opt(i, `${d} (${i})`, t.difficulty)).join("")}</select>${this.err("difficulty")}</div>
            ${this.num("hours", L("Editor.Hours"), t.hours, 0, 10000)}
            ${this.num("parts", L("Editor.Parts"), t.parts, 0, 1e9)}
            ${this.num("rarity", L("Editor.Rarity"), t.rarity, 0, 10)}
          </div>
          ${kept.length ? `<p class="hint">${L("Editor.Kept", { keys: kept.join(", ") })}</p>` : ""}
        </section>
        <fieldset class="swcraft-skills" ${this.aria("skills")}>
          <legend>${L("Editor.Skills")}</legend>
          ${this.err("skills")}
          <div class="swcraft-skill-grid">${skills}</div>
        </fieldset>
        <section>
          <h3>${L("Editor.ProfileTitle")}</h3>
          ${this.profileHTML(t)}
        </section>
        <footer class="swcraft-editor-footer">
          <button type="submit" class="swcraft-roll"><i class="fas fa-floppy-disk"></i> ${L("Editor.Save")}</button>
          ${this.isNew ? "" : `<button type="button" data-action="copy"><i class="fas fa-copy"></i> ${L("Editor.Copy")}</button>`}
          ${status === "edited" ? `<button type="button" data-action="reset"><i class="fas fa-rotate-left"></i> ${L("Editor.Reset")}</button>` : ""}
          ${builtin || status === "custom" ? `<button type="button" data-action="${hidden ? "show" : "hide"}"><i class="fas fa-eye${hidden ? "" : "-slash"}"></i> ${L(hidden ? "Editor.Show" : "Editor.Hide")}</button>` : ""}
          ${status === "custom" ? `<button type="button" data-action="delete"><i class="fas fa-trash"></i> ${L("Editor.Delete")}</button>` : ""}
          <button type="button" data-action="cancel">${L("Editor.Cancel")}</button>
        </footer>
      </form>`;
  }

  _onRender(context, options) {
    super._onRender(context, options);
    this.element.querySelector("form")?.addEventListener("submit", (ev) => { ev.preventDefault(); this.save(ev.target); });
  }

  /** The template as the form shows it. Keys without a field come from the draft. Throws "profileJSON" on bad JSON. */
  readForm(form) {
    const f = form.elements;
    const n = (k) => (f[k]?.value === "" ? NaN : Number(f[k]?.value));
    const t = this.draft;
    let profile = {};
    const box = f.profileJSON?.value.trim();
    if (box) {
      try { profile = JSON.parse(box); } catch { profile = null; }
      if (!profile || typeof profile !== "object" || Array.isArray(profile)) return { error: "profileJSON" };
    }
    if (t.itemType === "weapon") {
      Object.assign(profile, { skill: f.skill.value, damage: n("damage"), crit: n("crit"), range: f.range.value, encumbrance: n("encumbrance"),
        hardpoints: n("hardpoints"), brawn: f.brawn.checked, qualities: parseQualities(f.qualities.value), special: f.special.value.trim() });
    } else if (t.itemType === "armour") {
      Object.assign(profile, { soak: n("soak"), defence: n("defence"), encumbrance: n("encumbrance"), hardpoints: n("hardpoints") });
    } else if (t.itemType === "gear") {
      Object.assign(profile, { encumbrance: n("encumbrance"), effect: f.effect.value.trim() });
    }
    const out = {
      id: t.id, name: f.name.value.trim(), category: f.category.value, parts: n("parts"), rarity: n("rarity"),
      skills: [...form.querySelectorAll('input[name="skills"]:checked')].map((el) => el.value),
      difficulty: n("difficulty"), hours: n("hours"), itemType: f.itemType.value, featureTable: f.featureTable.value, profile,
    };
    for (const k of KEPT) if (t[k] !== undefined) out[k] = t[k];
    return { template: out };
  }

  async save(form) {
    const { template, error } = this.readForm(form);
    this.badJSON = error ? form.elements.profileJSON.value : null;
    if (error) {
      this.errors = [{ field: error, key: "ProfileJSON" }];
      return this.render().then(() => this.focusError());
    }
    const taken = this.allIds;
    if (this.isNew) template.id = slugId(template.name || "template", taken);
    taken.delete(template.id);
    this.errors = validateTemplate(template, { tables: this.tables, skills: this.skills.map((s) => s.key), taken });
    if (this.errors.length) {
      this.draft = { ...this.draft, ...template, id: this.isNew ? null : template.id };
      return this.render().then(() => this.focusError());
    }
    const edits = getEdits();
    const shipped = this.data.builtIn.find((t) => t.id === template.id);
    // Saving a built-in unchanged keeps it as shipped, so later module updates still reach it.
    if (shipped && foundry.utils.objectsEqual(shipped, template)) delete edits.templates[template.id];
    else edits.templates[template.id] = template;
    this.draft = template;
    this.isNew = false;
    await game.settings.set(ID, "templateEdits", edits);
    ui.notifications.info(L("Editor.Saved", { name: template.name }));
  }

  /** Moves focus to the first field with an error (spec: forms check on Save). */
  focusError() {
    const first = this.errors[0];
    if (!first) return;
    const el = this.element.querySelector(`[name="${first.field}"]`) ?? this.element.querySelector(".swcraft-skills input");
    el?.focus();
  }

  onField(el) {
    if (!this.draft) return;
    const form = el.form;
    const read = this.readForm(form).template ?? this.draft;
    if (el.dataset.field === "category") {
      const fresh = this.isNew ? this.defaults(el.value, read.name) : null;
      const itemType = ITEM_TYPES[el.value]?.[0] ?? read.itemType;
      this.draft = fresh ?? { ...read, category: el.value, itemType, profile: itemType === read.itemType ? read.profile : this.defaults(el.value).profile };
    } else if (el.dataset.field === "itemType") {
      this.draft = { ...read, itemType: el.value };
    }
    this.errors = [];
    this.badJSON = null;
    this.render();
  }

  async onAction(el) {
    const a = el.dataset.action;
    this.badJSON = null;
    const edits = getEdits();
    const id = this.draft?.id;
    if (a === "select") {
      const x = this.listed().find((y) => y.t.id === el.dataset.id);
      Object.assign(this, { draft: foundry.utils.deepClone(x.t), isNew: false, errors: [] });
    } else if (a === "new") {
      Object.assign(this, { draft: this.defaults(this.draft?.category ?? "gadget"), isNew: true, errors: [] });
    } else if (a === "copy") {
      Object.assign(this, { draft: { ...foundry.utils.deepClone(this.draft), id: null, name: L("Editor.CopyName", { name: this.draft.name }) }, isNew: true, errors: [] });
    } else if (a === "cancel") {
      Object.assign(this, { draft: null, isNew: false, errors: [] });
    } else if (a === "reset") {
      if (!await this.confirm(L("Editor.ResetTitle"), L("Editor.ResetText", { name: this.draft.name }))) return;
      delete edits.templates[id];
      this.draft = foundry.utils.deepClone(this.data.builtIn.find((t) => t.id === id));
      return game.settings.set(ID, "templateEdits", edits);
    } else if (a === "hide" || a === "show") {
      edits.hidden = a === "hide" ? [...new Set([...edits.hidden, id])] : edits.hidden.filter((x) => x !== id);
      return game.settings.set(ID, "templateEdits", edits);
    } else if (a === "delete") {
      if (!await this.confirm(L("Editor.DeleteTitle"), L("Editor.DeleteText", { name: this.draft.name }))) return;
      delete edits.templates[id];
      edits.hidden = edits.hidden.filter((x) => x !== id);
      this.draft = null;
      return game.settings.set(ID, "templateEdits", edits);
    } else if (a === "export") {
      return saveDataToFile(JSON.stringify(edits, null, 2), "application/json", `crafting-templates-${new Date().toLocaleDateString("en-CA")}.json`);
    } else if (a === "import") return this.importFile();
    this.render();
  }

  confirm(title, content) {
    return foundry.applications.api.DialogV2.confirm({ window: { title }, content: `<p>${esc(content)}</p>`, rejectClose: false });
  }

  /** Reads an exported file: its templates replace ones with the same id, the rest are kept (spec: Phase 5 decisions). */
  async importFile() {
    const input = Object.assign(document.createElement("input"), { type: "file", accept: ".json,application/json" });
    input.addEventListener("change", async () => {
      const file = input.files?.[0];
      if (!file) return;
      let raw;
      try { raw = JSON.parse(await file.text()); } catch { return ui.notifications.error(L("Editor.ImportBad")); }
      const { edits: incoming, errors } = checkImport(raw, { tables: this.tables, skills: this.skills.map((s) => s.key) });
      if (errors[0] === "format") return ui.notifications.error(L("Editor.ImportBad"));
      const count = Object.keys(incoming.templates).length;
      const text = L("Editor.ImportText", { n: count, file: file.name }) + (errors.length ? ` ${L("Editor.ImportSkipped", { list: errors.join("; ") })}` : "");
      if (!await this.confirm(L("Editor.ImportTitle"), text)) return;
      const edits = getEdits();
      Object.assign(edits.templates, incoming.templates);
      edits.hidden = [...new Set([...edits.hidden, ...incoming.hidden])];
      await game.settings.set(ID, "templateEdits", edits);
      ui.notifications.info(L("Editor.Imported", { n: count }));
    });
    input.click();
  }
}
