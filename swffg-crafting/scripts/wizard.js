// The Craft window: choose a template, roll, spend Advantage and Triumph, create the item.
import { ID, buildPool, rollCraft, skillData, skillLabel, weaponData, qualityEntry, createItem } from "./adapter.js";
import { loadData, spent, blocked, craftHours, salePrice, applyFeatures, costLabel } from "./rules.js";

const { ApplicationV2 } = foundry.applications.api;
const esc = (s) => Handlebars.escapeExpression(String(s ?? ""));

/** Opens (or brings forward) the Craft window for an actor. */
export async function openCraft(actor) {
  if (!actor) return ui.notifications.warn("Select a token or assign a character to craft.");
  if (!actor.isOwner) return ui.notifications.warn(`You don't own ${actor.name}.`);
  const existing = foundry.applications.instances.get(`${ID}-${actor.id}`);
  if (existing) return existing.render({ force: true });
  const data = await loadData();
  return new CraftWindow(actor, data).render({ force: true });
}

class CraftWindow extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    classes: ["swcraft"],
    window: { title: "Craft", icon: "fas fa-hammer", resizable: true },
    position: { width: 520, height: 680 },
  };

  constructor(actor, data) {
    super({ id: `${ID}-${actor.id}` });
    this.actor = actor;
    this.data = data;
    const t = data.templates[0];
    this.s = { step: "choose", templateId: t.id, skill: t.skills[0], name: t.name, results: null, picks: [], item: null };
  }

  get title() { return `Craft: ${this.actor.name}`; }
  get template() { return this.data.templates.find((t) => t.id === this.s.templateId); }
  get features() { return this.data.tables[this.template.featureTable] ?? []; }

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
  }

  onField(el) {
    const f = el.dataset.field;
    if (f === "templateId") {
      this.s.templateId = el.value;
      this.s.skill = this.template.skills[0];
      this.s.name = this.template.name;
    } else this.s[f] = el.value;
    this.render();
  }

  async onAction(ev, el) {
    ev.preventDefault();
    const a = el.dataset.action;
    if (a === "roll") return this.roll();
    if (a === "buy") {
      const feature = this.features.find((f) => f.id === el.dataset.feature);
      const cost = feature.costs[Number(el.dataset.cost)];
      if (!blocked(feature, cost, this.s.picks, this.s.results)) this.s.picks.push({ feature, cost });
    } else if (a === "unbuy") this.s.picks.splice(Number(el.dataset.index), 1);
    else if (a === "create") return this.create();
    else if (a === "again") Object.assign(this.s, { step: "choose", results: null, picks: [], item: null });
    else if (a === "close") return this.close();
    this.render();
  }

  /** Step 1: template, skill and item name. */
  chooseHTML() {
    const t = this.template;
    const opts = (list, sel, label = (x) => x) => list.map((x) => `<option value="${esc(x.id ?? x)}" ${(x.id ?? x) === sel ? "selected" : ""}>${esc(label(x))}</option>`).join("");
    const p = t.profile;
    const missing = !skillData(this.actor, this.s.skill);
    return `
      <section>
        <h3>What to make</h3>
        <div class="swcraft-form">
          <label for="swc-t">Template</label>
          <select id="swc-t" data-field="templateId">${opts(this.data.templates, t.id, (x) => x.name)}</select>
          <label for="swc-name">Item name</label>
          <input id="swc-name" type="text" maxlength="100" data-field="name" value="${esc(this.s.name)}">
          <label for="swc-skill">Skill</label>
          <select id="swc-skill" data-field="skill">${opts(t.skills, this.s.skill, (k) => skillLabel(this.actor, k))}</select>
        </div>
        ${missing ? `<p class="warn">${esc(this.actor.name)} has no ${esc(this.s.skill)} skill.</p>` : ""}
      </section>
      <section>
        <h3>${esc(t.name)}</h3>
        <dl class="swcraft-stats">
          <dt>Check</dt><dd>${esc(skillLabel(this.actor, this.s.skill))}, difficulty ${t.difficulty}</dd>
          <dt>Materials</dt><dd>${t.parts} parts</dd>
          <dt>Time</dt><dd>${t.hours} hours</dd>
          <dt>Rarity</dt><dd>${t.rarity}</dd>
          <dt>Profile</dt><dd>${esc(p.skill)}, Damage ${p.damage}, Crit ${p.crit}, ${esc(p.range)}, Encumbrance ${p.encumbrance}, Hard points ${p.hardpoints}</dd>
        </dl>
        <p class="hint">A Triumph can pay for an Advantage cost. Materials are settled with the GM at the table. Add boosts, setbacks and upgrades for talents the sheet doesn't apply in the dice window.</p>
      </section>
      <footer><button type="button" data-action="roll" ${missing ? "disabled" : ""}><i class="fas fa-dice-d20"></i> Roll construction check</button></footer>`;
  }

  async roll() {
    const t = this.template;
    const pool = buildPool(this.actor, this.s.skill, t.difficulty);
    const label = skillLabel(this.actor, this.s.skill);
    const results = await rollCraft(this.actor, pool, `Crafting ${this.s.name || t.name}: ${label}`, label);
    if (!results) return;
    this.s.results = results;
    this.s.picks = [];
    this.s.step = results.success > 0 ? "spend" : "failed";
    if (this.s.step === "failed") await this.postFailure();
    this.render();
  }

  resultsHTML() {
    const r = this.s.results;
    const used = spent(this.s.picks, r);
    const box = (k, label) => `<span class="swcraft-res"><b>${label}</b> ${r[k] ?? 0}${k in used ? ` <small>(${(r[k] ?? 0) - used[k]} left)</small>` : ""}</span>`;
    return `<div class="swcraft-results">${box("success", "Success")}${box("advantage", "Advantage")}${box("triumph", "Triumph")}${box("threat", "Threat")}${box("despair", "Despair")}</div>`;
  }

  /** The item as it will be created with the current picks. */
  preview() {
    const t = this.template;
    const data = weaponData(this.s.name || t.name, t);
    const qualities = applyFeatures(data, this.s.picks);
    return { data, qualities };
  }

  /** Step 2: spend Advantage and Triumph on the feature table. */
  spendHTML() {
    const r = this.s.results;
    const t = this.template;
    const rows = this.features.filter((f) => f.side === "positive").map((f) => {
      const owned = this.s.picks.filter((p) => p.feature.id === f.id).length;
      const buttons = f.costs.map((c, i) => {
        const why = blocked(f, c, this.s.picks, r);
        return `<button type="button" data-action="buy" data-feature="${esc(f.id)}" data-cost="${i}" ${why ? `disabled title="${esc(why)}"` : ""} aria-label="Buy ${esc(f.name)} for ${esc(costLabel(c))}">${esc(costLabel(c))}</button>`;
      }).join("");
      return `<li class="${owned ? "owned" : ""}"><div><b>${esc(f.name)}</b>${owned ? ` ×${owned}` : ""}${f.once ? ' <small>(once)</small>' : ""}<div class="hint">${esc(f.text)}</div></div><div class="swcraft-buy">${buttons}</div></li>`;
    }).join("");
    const picks = this.s.picks.map((p, i) => `<li>${esc(p.feature.name)} <small>(${esc(costLabel(p.cost))})</small> <a role="button" tabindex="0" data-action="unbuy" data-index="${i}" aria-label="Remove ${esc(p.feature.name)}"><i class="fas fa-xmark"></i></a></li>`).join("");
    const { data, qualities } = this.preview();
    const sys = data.system;
    const pending = (r.threat || 0) + (r.despair || 0);
    return `
      <section>${this.resultsHTML()}</section>
      <section>
        <h3>Chosen</h3>
        ${picks ? `<ul class="swcraft-picks">${picks}</ul>` : '<p class="hint">Nothing yet.</p>'}
        <dl class="swcraft-stats">
          <dt>Result</dt><dd>${esc(sys.skill.value)}, Damage ${sys.damage.value}, Crit ${sys.crit.value}, ${esc(sys.range.value)}, Encumbrance ${sys.encumbrance.value}, Hard points ${sys.hardpoints.value}</dd>
          <dt>Qualities</dt><dd>${qualities.map((q) => esc(`${q.name} ${q.rank}`)).join(", ") || "None"}</dd>
          <dt>Time</dt><dd>${craftHours(t, r.success)} hours</dd>
          <dt>Value</dt><dd>${salePrice(t, this.s.picks, r)} credits</dd>
        </dl>
        ${pending ? `<p class="hint">${r.threat || 0} Threat and ${r.despair || 0} Despair are saved on the item for the GM.</p>` : ""}
      </section>
      <section class="swcraft-features"><h3>Features</h3><ul>${rows}</ul></section>
      <footer><button type="button" data-action="create"><i class="fas fa-hammer"></i> Create ${esc(this.s.name || t.name)}</button></footer>`;
  }

  async create() {
    if (this.s.item) return;
    const t = this.template;
    const r = this.s.results;
    const { data, qualities } = this.preview();
    data.system.itemmodifier = qualities.map((q) => qualityEntry(q.name, q.rank));
    data.system.price.value = salePrice(t, this.s.picks, r);
    const hours = craftHours(t, r.success);
    const date = new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD in local time, not UTC
    const list = this.s.picks.map((p) => `<li>${esc(p.feature.name)} (${esc(costLabel(p.cost))})</li>`).join("");
    data.system.description = `<h3>Crafted by ${esc(this.actor.name)}</h3><p>Template: ${esc(t.name)}. Date: ${date}. Time: ${hours} hours.</p>${list ? `<ul>${list}</ul>` : ""}`;
    data.flags = { [ID]: {
      template: t.id, crafter: this.actor.uuid, date, hours,
      roll: { ...r }, features: this.s.picks.map((p) => ({ id: p.feature.id, cost: p.cost })),
      pendingFlaws: { threat: r.threat || 0, despair: r.despair || 0 },
    } };
    this.s.item = await createItem(this.actor, data);
    this.s.step = "done";
    await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor: this.actor }),
      content: `<div class="swcraft-chat"><h3>${esc(this.actor.name)} crafted ${esc(data.name)}</h3><p>${esc(t.name)}, ${hours} hours, value ${data.system.price.value} credits.</p>${list ? `<ul>${list}</ul>` : ""}${(r.threat || r.despair) ? `<p>Pending for the GM: ${r.threat || 0} Threat, ${r.despair || 0} Despair.</p>` : ""}</div>`,
    });
    this.render();
  }

  async postFailure() {
    await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor: this.actor }),
      content: `<div class="swcraft-chat"><h3>${esc(this.actor.name)} failed to craft ${esc(this.s.name || this.template.name)}</h3><p>The materials are lost.</p></div>`,
    });
  }

  failedHTML() {
    return `<section>${this.resultsHTML()}<p class="warn">The check failed. The craft ends and the materials are lost.</p></section>
      <footer><button type="button" data-action="again">Craft something else</button></footer>`;
  }

  doneHTML() {
    return `<section><p><b>${esc(this.s.item?.name)}</b> is in ${esc(this.actor.name)}'s inventory.</p></section>
      <footer><button type="button" data-action="again">Craft another</button><button type="button" data-action="close">Close</button></footer>`;
  }
}
