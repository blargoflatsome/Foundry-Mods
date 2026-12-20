// The Crafting log window (sort, filter, CSV) and the Schematics window (spec: Crafting log; Phase 3 decisions).
import { ID, known, setKnown } from "./adapter.js";
import { LOG_CATEGORIES as CATEGORIES, CATEGORIES as TEMPLATE_CATEGORIES, sortEntries, filterEntries, toCSV, RANGES, rangeDates } from "./logdata.js";
import { loadData } from "./rules.js";
import { visibleEntries, queued, logJournal } from "./log.js";
import { L, Ln } from "./i18n.js";

const { ApplicationV2 } = foundry.applications.api;
const esc = (s) => Handlebars.escapeExpression(String(s ?? ""));
const opt = (value, label, sel) => `<option value="${esc(value)}" ${value === sel ? "selected" : ""}>${esc(label)}</option>`;

/** Base for this module's windows: plain HTML strings, click/change wiring by data attributes. */
export class SimpleWindow extends ApplicationV2 {
  _replaceHTML(result, content) {
    content.innerHTML = result;
  }

  _onRender() {
    this.element.querySelectorAll("[data-action]").forEach((el) => el.addEventListener("click", (ev) => { ev.preventDefault(); this.onAction(el); }));
    this.element.querySelectorAll("[data-field]").forEach((el) => el.addEventListener("change", () => this.onField(el)));
  }

  onAction() {}
  onField() {}
}

// Columns the window shows; the CSV has every column (logdata COLUMNS).
const SHOWN = ["date", "actor", "item", "project", "template", "category", "difficulty", "roll", "features", "parts", "refund", "value", "hours", "outcome"];

/** Opens (or brings forward) the Crafting log window. */
export function openLog() {
  const existing = foundry.applications.instances.get(`${ID}-log`);
  if (existing) return existing.render({ force: true });
  return new LogWindow().render({ force: true });
}

class LogWindow extends SimpleWindow {
  static DEFAULT_OPTIONS = {
    id: `${ID}-log`, classes: ["swcraft", "swcraft-log"],
    window: { title: L("Log.Title"), icon: "fas fa-book", resizable: true },
    position: { width: 960, height: 600 },
  };

  filters = { actor: "", category: "", project: "", range: "month", from: "", to: "" };
  sort = { key: "date", dir: "desc" };

  /** Written entries plus this user's entries still waiting for a GM. */
  entries() {
    const waiting = queued().map((e) => ({ ...e, outcome: L("Outcome.Waiting", { outcome: e.outcome }) }));
    return [...visibleEntries(), ...waiting];
  }

  /** Filters with the date range preset turned into from/to dates (custom keeps the typed dates). */
  activeFilters() {
    const f = this.filters;
    return f.range === "custom" ? f : { ...f, ...rangeDates(f.range) };
  }

  shown() {
    return sortEntries(filterEntries(this.entries(), this.activeFilters()), this.sort.key, this.sort.dir);
  }

  async _renderHTML() {
    const all = this.entries();
    const list = this.shown();
    const actors = [...new Map(all.map((e) => [e.actorId, e.actor])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
    const projects = [...new Set(all.map((e) => e.project).filter(Boolean))].sort();
    const f = this.filters;
    const today = new Date().toLocaleDateString("en-CA");
    const { from, to } = this.activeFilters();
    const span = from || to ? `${from ? L("Log.SpanFrom", { date: from }) : ""}${to ? L("Log.SpanTo", { date: to }) : L("Log.SpanToday")}` : L("Log.SpanAll");
    const empty = !all.length
      ? (logJournal() || queued().length ? L("Log.Empty") : L("Log.EmptyGone"))
      : `${L("Log.NoMatch")} <button type="button" class="swcraft-link" data-action="all">${L("Log.ShowAll")}</button>`;
    const head = SHOWN.map((k) => {
      const label = L(`Log.Shown.${k}`);
      const key = k === "roll" ? "success" : k;
      const on = this.sort.key === key;
      const aria = on ? `aria-sort="${this.sort.dir === "asc" ? "ascending" : "descending"}"` : "";
      return `<th ${aria}><button type="button" class="swcraft-sort" data-action="sort" data-key="${key}">${esc(label)}${on ? ` <i class="fas fa-caret-${this.sort.dir === "asc" ? "up" : "down"}" aria-hidden="true"></i>` : ""}</button></th>`;
    }).join("");
    const cell = (e, k) => {
      if (k === "date") return `${esc(e.date)} ${esc(e.time)}<br><small>${esc(L("Log.GameDayUser", { n: e.gameDay, user: e.user }))}</small>`;
      if (k === "item") return `${esc(e.item)}${e.copies > 1 ? ` ×${e.copies}` : ""}`;
      if (k === "category") return esc(CATEGORIES[e.category] ?? e.category);
      if (k === "difficulty") return `${esc(e.skill)} ${esc(e.difficulty)}${e.schematics ? `<br><small>${Ln("Log.Schematics", e.schematics)}</small>` : ""}`;
      if (k === "roll") return `${L("Roll.ShortA", e)}<br><small>${L("Roll.ShortB", { ...e, pool: esc(e.pool) })}</small>`;
      if (k === "outcome") return `${esc(e.outcome)}${e.learned ? `<br><small>${esc(L("Log.Learned", { what: e.learned }))}</small>` : ""}`;
      if (k === "parts") return `${esc(e.parts)}${e.deducted ? `<br><small>${L("Log.Deducted", { n: e.deducted })}</small>` : ""}`;
      return esc(e[k]);
    };
    const rows = list.map((e) => `<tr>${SHOWN.map((k) => `<td>${cell(e, k)}</td>`).join("")}</tr>`).join("");
    return `
      <section class="swcraft-filters">
        <label>${L("Log.Character")} <select data-field="actor">${opt("", L("Log.All"), f.actor)}${actors.map(([id, name]) => opt(id, name, f.actor)).join("")}</select></label>
        <label>${L("Log.Category")} <select data-field="category">${opt("", L("Log.All"), f.category)}${Object.entries(CATEGORIES).map(([k, l]) => opt(k, l, f.category)).join("")}</select></label>
        ${projects.length ? `<label>${L("Log.Project")} <select data-field="project">${opt("", L("Log.All"), f.project)}${projects.map((p) => opt(p, p, f.project)).join("")}</select></label>` : ""}
        <label>${L("Log.Dates")} <select data-field="range">${Object.entries(RANGES).map(([k, l]) => opt(k, l, f.range)).join("")}</select></label>
        ${f.range === "custom" ? `<span class="swcraft-dates">
          <label>${L("Log.From")} <input type="date" data-field="from" value="${esc(f.from)}" max="${esc(f.to || today)}"></label>
          <label>${L("Log.To")} <input type="date" data-field="to" value="${esc(f.to)}" min="${esc(f.from)}" max="${esc(today)}"></label>
        </span>` : ""}
        <button type="button" data-action="csv"><i class="fas fa-file-csv"></i> ${L("Log.ExportCSV")}</button>
        ${logJournal() ? `<button type="button" data-action="journal"><i class="fas fa-book-open"></i> ${L("Log.OpenJournal")}</button>` : ""}
      </section>
      <p class="hint">${esc(L("Log.Showing", { shown: list.length, total: all.length, span }))}</p>
      <div class="swcraft-table"><table><thead><tr>${head}</tr></thead><tbody>${rows || `<tr><td colspan="${SHOWN.length}" class="swcraft-empty">${empty}</td></tr>`}</tbody></table></div>`;
  }

  onField(el) {
    const key = el.dataset.field;
    if (key === "range" && el.value === "custom") Object.assign(this.filters, rangeDates(this.filters.range)); // start from the preset's dates
    this.filters[key] = el.value;
    this.render();
  }

  onAction(el) {
    const a = el.dataset.action;
    if (a === "sort") {
      const key = el.dataset.key;
      this.sort = { key, dir: this.sort.key === key && this.sort.dir === "desc" ? "asc" : "desc" };
      this.render();
    } else if (a === "all") {
      this.filters = { actor: "", category: "", project: "", range: "all", from: "", to: "" };
      this.render();
    } else if (a === "csv") {
      const date = new Date().toLocaleDateString("en-CA");
      saveDataToFile(toCSV(this.shown()), "text/csv", `crafting-log-${date}.csv`);
    } else if (a === "journal") logJournal()?.sheet.render(true);
  }
}

/** Opens the Schematics window for a character: the GM edits, players read. */
export async function openSchematics(actor) {
  const existing = foundry.applications.instances.get(`${ID}-schematics-${actor.id}`);
  if (existing) return existing.render({ force: true });
  return new SchematicsWindow(actor, await loadData()).render({ force: true });
}

class SchematicsWindow extends SimpleWindow {
  static DEFAULT_OPTIONS = {
    classes: ["swcraft"], window: { icon: "fas fa-scroll", resizable: true }, position: { width: 480, height: "auto" },
  };

  constructor(actor, data) {
    super({ id: `${ID}-schematics-${actor.id}` });
    this.actor = actor;
    this.data = data;
    this.hookId = Hooks.on("updateActor", (a) => { if (a === actor) this.render(); });
  }

  get title() { return L("Schematics.Title", { name: this.actor.name }); }

  async close(options) {
    Hooks.off("updateActor", this.hookId);
    return super.close(options);
  }

  /** Every special quality name in the feature tables. */
  specials() {
    return [...new Set(Object.values(this.data.tables).flat().filter((f) => f.special).map((f) => f.special))].sort();
  }

  async _renderHTML() {
    const k = known(this.actor);
    const gm = game.user.isGM;
    const template = (id) => this.data.templates.find((t) => t.id === id);
    const cat = (id) => TEMPLATE_CATEGORIES[template(id)?.category] ?? "";
    const list = k.schematics.filter((s) => s.count > 0)
      .sort((a, b) => cat(a.id).localeCompare(cat(b.id)) || (template(a.id)?.name ?? a.id).localeCompare(template(b.id)?.name ?? b.id));
    const schem = list.map((s) => {
      const name = esc(template(s.id)?.name ?? s.id);
      const count = gm ? `<span class="swcraft-stepper">
          <button type="button" data-action="minus" data-id="${esc(s.id)}" aria-label="${L("Schematics.RemoveOne", { name })}"><i class="fas fa-minus"></i></button>
          <output aria-label="${L("Schematics.Count", { name })}">${s.count}</output>
          <button type="button" data-action="plus" data-id="${esc(s.id)}" aria-label="${L("Schematics.AddOne", { name })}"><i class="fas fa-plus"></i></button>
        </span>
        <button type="button" class="swcraft-icon" data-action="give" data-id="${esc(s.id)}" title="${L("Schematics.GiveTitle")}" aria-label="${L("Schematics.GiveAria", { name })}"><i class="fas fa-share"></i></button>`
        : `<span class="swcraft-count">×${s.count}</span>`;
      return `<li><div><b>${name}</b><small>${esc(L("Schematics.Difficulty", { category: cat(s.id), n: s.count }))}</small></div>${count}</li>`;
    }).join("");
    const quals = k.qualities.map((q) => `<li class="swcraft-chip">${esc(q)}${gm ? `<button type="button" data-action="forget" data-name="${esc(q)}" aria-label="${esc(L("Schematics.Remove", { name: q }))}"><i class="fas fa-xmark"></i></button>` : ""}</li>`).join("");
    const groups = Object.entries(TEMPLATE_CATEGORIES).map(([c, label]) => {
      const opts = this.data.templates.filter((t) => t.category === c && !t.needsItem).map((t) => opt(t.id, t.name, "")).join("");
      return opts ? `<optgroup label="${esc(label)}">${opts}</optgroup>` : "";
    }).join("");
    const unknown = this.specials().filter((q) => !k.qualities.includes(q)).map((q) => opt(q, q, "")).join("");
    return `
      <section>
        <h3><i class="fas fa-scroll"></i> ${L("Schematics.Heading")}</h3>
        <p class="hint">${L("Schematics.Hint")}</p>
        ${schem ? `<ul class="swcraft-schem">${schem}</ul>` : `<p class="swcraft-none">${L("Schematics.None")}</p>`}
        ${gm ? `<div class="swcraft-add"><select id="swc-add-t" aria-label="${L("Schematics.AddTemplate")}"><option value="">${L("Schematics.ChooseTemplate")}</option>${groups}</select><button type="button" data-action="add"><i class="fas fa-plus"></i> ${L("Schematics.Add")}</button></div>` : ""}
      </section>
      <section>
        <h3><i class="fas fa-star"></i> ${L("Schematics.Qualities")}</h3>
        <p class="hint">${L("Schematics.QualitiesHint")}</p>
        ${quals ? `<ul class="swcraft-chips">${quals}</ul>` : `<p class="swcraft-none">${L("Schematics.NoQualities")}</p>`}
        ${gm && unknown ? `<div class="swcraft-add"><select id="swc-add-q" aria-label="${L("Schematics.AddQuality")}"><option value="">${L("Schematics.ChooseQuality")}</option>${unknown}</select><button type="button" data-action="learn"><i class="fas fa-plus"></i> ${L("Schematics.Add")}</button></div>` : ""}
      </section>
      ${gm ? "" : `<p class="hint">${L("Schematics.GMOnly")}</p>`}`;
  }

  /** Asks which character gets a schematic; null when cancelled. */
  async pickRecipient(id) {
    const others = game.actors.filter((a) => a.type === "character" && a !== this.actor);
    if (!others.length) { ui.notifications.warn(L("Schematics.NoOther")); return null; }
    const name = this.data.templates.find((t) => t.id === id)?.name ?? id;
    const chosen = await foundry.applications.api.DialogV2.prompt({
      window: { title: L("Schematics.GiveDialog", { name }) },
      content: `<div class="form-group"><label for="swc-give">${L("Schematics.GiveTo")}</label><select id="swc-give" name="to">${others.map((a) => opt(a.id, a.name, "")).join("")}</select></div>`,
      ok: { label: L("Schematics.Give"), icon: "fas fa-share", callback: (ev, button) => button.form.elements.to.value },
      rejectClose: false,
    });
    return chosen ? game.actors.get(chosen) : null;
  }

  async onAction(el) {
    if (!game.user.isGM) return;
    const k = known(this.actor);
    const bump = (list, id, n) => {
      const s = list.find((x) => x.id === id);
      if (s) s.count += n;
      else list.push({ id, count: n });
      return list.filter((x) => x.count > 0);
    };
    const a = el.dataset.action;
    if (a === "add") {
      const id = this.element.querySelector("#swc-add-t").value;
      if (!id) return ui.notifications.warn(L("Schematics.PickTemplate"));
      k.schematics = bump(k.schematics, id, 1);
    } else if (a === "plus") k.schematics = bump(k.schematics, el.dataset.id, 1);
    else if (a === "minus") k.schematics = bump(k.schematics, el.dataset.id, -1);
    else if (a === "learn") {
      const q = this.element.querySelector("#swc-add-q").value;
      if (!q) return ui.notifications.warn(L("Schematics.PickQuality"));
      k.qualities.push(q);
    } else if (a === "forget") k.qualities = k.qualities.filter((q) => q !== el.dataset.name);
    else if (a === "give") {
      const to = await this.pickRecipient(el.dataset.id);
      if (!to) return;
      const theirs = known(to);
      theirs.schematics = bump(theirs.schematics, el.dataset.id, 1);
      await setKnown(to, theirs);
      k.schematics = bump(k.schematics, el.dataset.id, -1);
      ui.notifications.info(L("Schematics.Gave", { name: to.name }));
    }
    await setKnown(this.actor, k);
  }
}
