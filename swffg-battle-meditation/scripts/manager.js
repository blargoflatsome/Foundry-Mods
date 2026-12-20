// The Battle Meditation Manager window: roll, pick upgrades and targets, Apply, End.
import { ID, MELD_LABEL, limits, lightCost, maxTargets, rangeLabel, orderedTargets, highestSkill, meldOptions } from "./rules.js";
import { activeState, runAsGM } from "./effects.js";

const { ApplicationV2 } = foundry.applications.api;
const esc = (s) => Handlebars.escapeExpression(String(s ?? ""));
const n = (v) => Number(v) || 0;

/** Summary list from [label, text] rows; both are escaped because the rows live in a flag the caster's owner can edit. */
const summaryHTML = (rows) => `<ul class="swbm-summary">${(rows ?? []).map(([k, v]) => `<li><b>${esc(k)}:</b> ${esc(v)}</li>`).join("")}</ul>`;

/**
 * Actors the user can target. An unlinked token on the viewed scene is listed as its own actor, so an effect
 * lands on that token and not on the base actor every unlinked token reads from.
 */
function targetPool() {
  const tokens = (canvas.scene?.tokens ?? []).filter((t) => !t.actorLink && t.actor?.visible);
  const replaced = new Set(tokens.map((t) => t.actorId));
  return game.actors.filter((a) => a.visible && !replaced.has(a.id)).concat(tokens.map((t) => t.actor));
}

/** Opens (or brings forward) the manager for an actor. */
export function openManager(actor) {
  if (!actor) return ui.notifications.warn("Select a token or open the sheet of a character with Battle Meditation.");
  if (!limits(actor).hasPower) return ui.notifications.warn(`${actor.name} has no Battle Meditation force power.`);
  const existing = foundry.applications.instances.get(`swbm-${actor.id}`);
  if (existing) return existing.render({ force: true });
  return new BattleMeditationManager(actor).render({ force: true });
}

class BattleMeditationManager extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    classes: ["swbm"],
    window: { title: "Battle Meditation", icon: "fas fa-people-group", resizable: true },
    position: { width: 540, height: 700 },
  };

  constructor(actor) {
    super({ id: `swbm-${actor.id}` });
    this.actor = actor;
    this.sel = {
      orders: false, light: 0, dark: 0, darkUsed: 0, rolled: false, ordersOk: null,
      magnitude: 0, range: 0, strength: false, duration: false, planetary: false,
      targets: new Set([actor.uuid]), showAdv: false, skill: "", skillRank: null, talent: "",
    };
    this._hook = Hooks.on("updateActor", (a) => { if (a.id === actor.id) this.render(); });
  }

  get title() { return `Battle Meditation: ${this.actor.name}`; }

  async close(options) {
    Hooks.off("updateActor", this._hook);
    return super.close(options);
  }

  /** Selected target actors (the user included when ticked). */
  targetActors() {
    return [...this.sel.targets].map((u) => fromUuidSync(u)).filter(Boolean);
  }

  /** Everything Apply needs, plus why it can't run yet. */
  plan() {
    const lim = limits(this.actor);
    const s = this.sel;
    const targets = this.targetActors();
    const others = targets.filter((a) => a.uuid !== this.actor.uuid).length;
    const cost = lightCost(s);
    const cap = maxTargets(lim.presence, s.magnitude);
    const skillRank = s.skill ? (s.skillRank ?? highestSkill(targets, s.skill)) : 0;
    const meld = s.talent ? meldOptions([this.actor, ...targets]).find((t) => t.name === s.talent) : null;
    // Dark pips only count when the user chooses to spend them; the rest of the cost comes from light pips
    const darkUsed = Math.min(n(s.darkUsed), n(s.dark), cost);
    const lightUsed = cost - darkUsed;
    const problems = [];
    if (lightUsed > s.light) problems.push(`Needs ${cost} pips: ${lightUsed} light + ${darkUsed} dark, but only ${s.light} light rolled (short ${lightUsed - s.light}).`);
    if (others > cap) problems.push(`Too many targets: ${others} besides ${this.actor.name}, limit ${cap} (Presence ${lim.presence} × ${1 + n(s.magnitude)}).`);
    if (!targets.length) problems.push("Pick at least one target.");
    if (meld && n(game.settings.get("starwarsffg", "dPoolLight")) < 1) problems.push("Battle Meld needs a light side Destiny point; none left.");
    return { lim, targets, others, cost, darkUsed, lightUsed, cap, skillRank, meld, problems, successes: s.strength ? 2 : 1 };
  }

  async _renderHTML() {
    const actor = this.actor;
    const active = activeState(actor);
    if (active) return this.activeHTML(active);
    const s = this.sel;
    // Unticking the only target who had the picked talent drops it, rather than Apply silently skipping Battle Meld
    if (s.talent && !meldOptions([actor, ...this.targetActors()]).some((t) => t.name === s.talent)) s.talent = "";
    const p = this.plan();
    const { lim } = p;
    const fp = actor.system.stats?.forcePool ?? {};
    const free = Math.max(0, n(fp.max) - n(fp.value));

    const num = (name, max, label) => `<label>${label}
      <input type="number" name="${name}" min="0" max="${max}" value="${n(s[name])}" ${max ? "" : "disabled"}> <span class="hint">of ${max}</span></label>`;
    const box = (name, on, label, hint = "") => on ? `<label class="check"><input type="checkbox" name="${name}" ${s[name] ? "checked" : ""}> ${label}${hint ? ` <span class="hint">${hint}</span>` : ""}</label>` : "";

    const all = orderedTargets(targetPool(), s.showAdv);
    const rows = all.map((a) => `
      <li><label class="check"><input type="checkbox" name="target" value="${a.uuid}" ${s.targets.has(a.uuid) ? "checked" : ""}>
        <img src="${esc(a.img)}" alt=""> ${esc(a.token?.name ?? a.name)} <span class="hint">${esc(a.type)}${a.isToken ? ", token" : ""}${a.uuid === actor.uuid ? ", user" : ""}</span></label></li>`).join("");

    const skillKeys = Object.keys(actor.system.skills ?? {}).sort((a, b) => a.localeCompare(b));
    const skillOpts = skillKeys.map((k) => `<option value="${esc(k)}" ${s.skill === k ? "selected" : ""}>${esc(game.i18n.localize(actor.system.skills[k].label ?? k))}</option>`).join("");
    const meldList = meldOptions([actor, ...p.targets]);
    const filter = (s.talentFilter ?? "").trim().toLowerCase();
    const meldRow = (t) => {
      const who = t.holders.map((h) => `${h.name}${t.ranked ? ` ${h.rank}` : ""}`).join(", ");
      const hay = `${t.name} ${t.holders.map((h) => h.name).join(" ")}`.toLowerCase();
      return `<li data-search="${esc(hay)}" ${filter && !hay.includes(filter) ? "hidden" : ""}><label>
        <input type="radio" name="talent" value="${esc(t.name)}" ${s.talent === t.name ? "checked" : ""}>
        <span class="t-name">${esc(t.name)}</span><span class="t-rank">${t.ranked ? `rank ${t.rank}` : "—"}</span><span class="t-who">${esc(who)}</span></label></li>`;
    };
    const meldPicker = `
      <input type="search" class="swbm-filter" placeholder="Type to filter by talent or name" value="${esc(s.talentFilter ?? "")}" aria-label="Filter talents">
      <div class="t-head"><span></span><span class="t-name">Talent</span><span class="t-rank">Highest</span><span class="t-who">Who has it</span></div>
      <ul class="swbm-talents">
        <li><label><input type="radio" name="talent" value="" ${s.talent ? "" : "checked"}><span class="t-name">None</span><span class="t-rank"></span><span class="t-who"></span></label></li>
        ${meldList.map(meldRow).join("")}
        <li class="t-empty hint" hidden>No talent matches.</li>
      </ul>
      ${meldList.length ? "" : `<p class="hint">No Force talents on ${esc(actor.name)} or the ticked targets.</p>`}`;
    const darkNote = p.darkUsed ? `<p class="warn">Spending dark pips: each target's Willpower is 1 lower (minimum 1) until the end of the encounter; it stacks with other Battle Meditations that spent dark pips.${lim.mastery ? " With Mastery, a target must pass an Easy Discipline check to refuse your orders." : ""} ${esc(actor.name)} (light side user): flip 1 Destiny point light → dark, suffer ${p.darkUsed} strain, gain ${p.darkUsed} Conflict. Not applied to sheets; listed in the chat card.</p>` : "";

    return `
      <section class="swbm-roll">
        <h3>1. Roll</h3>
        <p>Force dice available: <b>${free}</b> of ${n(fp.max)}${n(fp.value) ? ` (${n(fp.value)} committed)` : ""}.</p>
        ${box("orders", lim.orders, "Control: Orders", "adds an Easy Leadership check")}
        <button type="button" data-action="roll"><i class="fas fa-dice-d20"></i> Roll Battle Meditation</button>
        <div class="pips">
          <label>Light pips <input type="number" name="light" min="0" value="${n(s.light)}"></label>
          <label>Dark pips <input type="number" name="dark" min="0" value="${n(s.dark)}"></label>
          <label>Dark pips to spend <input type="number" name="darkUsed" min="0" max="${Math.min(n(s.dark), p.cost)}" value="${p.darkUsed}" ${s.dark ? "" : "disabled"}></label>
          ${s.ordersOk === null ? "" : `<span>Orders: <b>${s.ordersOk ? "succeeded" : "failed"}</b></span>`}
        </div>
      </section>
      <section>
        <h3>2. Upgrades</h3>
        <div class="grid">
          ${num("magnitude", lim.magnitude, "Magnitude")}
          ${num("range", lim.range, "Range")}
        </div>
        ${box("strength", lim.strength, "Strength", "2 pips: +1 more success")}
        ${box("duration", lim.duration, "Duration", "commit 3 Force dice until End")}
        ${box("planetary", lim.planetary, "Control: Planetary Scale", "suffer 4 strain")}
        <dl class="swbm-stats">
          <dt>Pips to spend</dt><dd>${p.cost} (${p.lightUsed} light of ${n(s.light)}, ${p.darkUsed} dark of ${n(s.dark)})</dd>
          <dt>Range</dt><dd>${esc(rangeLabel(s.range, s.planetary))}</dd>
          <dt>Targets</dt><dd>${p.others} of ${p.cap} besides ${esc(actor.name)}</dd>
          <dt>Per check</dt><dd>+${p.successes} automatic success${p.successes > 1 ? "es" : ""}</dd>
        </dl>
        ${darkNote}
      </section>
      <section class="swbm-targets">
        <h3>3. Targets</h3>
        <label class="check"><input type="checkbox" name="showAdv" ${s.showAdv ? "checked" : ""}> Show rivals, nemeses and minions</label>
        <ul>${rows}</ul>
      </section>
      ${lim.mastery || lim.meld ? `<section class="swbm-share"><h3>4. Share</h3>
        ${lim.mastery ? `<div class="swbm-sub">
          <h4>Mastery: share a skill</h4>
          <div class="swbm-form">
            <label for="swbm-skill-${actor.id}">Skill</label>
            <select id="swbm-skill-${actor.id}" name="skill"><option value="">None</option>${skillOpts}</select>
            ${s.skill ? `<label for="swbm-rank-${actor.id}">Shared rank</label>
            <div><input id="swbm-rank-${actor.id}" type="number" name="skillRank" min="0" max="6" value="${p.skillRank}">
              <span class="hint">highest among targets: ${highestSkill(p.targets, s.skill)}</span></div>` : ""}
          </div>
          <p class="hint">Targets below the shared rank are raised to it until End.</p>
          ${s.skill && p.darkUsed ? `<p class="warn">Mastery's text only shares a skill when no dark pips are spent. It will still be shared and marked in the chat card.</p>` : ""}
        </div>` : ""}
        ${lim.meld ? `<div class="swbm-sub">
          <h4>${MELD_LABEL}: share a Force talent</h4>
          <div class="swbm-form">
            <label>Talent</label>
            <div>${meldPicker}</div>
            ${p.meld ? `<label>Shared rank</label><div>${p.meld.ranked ? `<b>${p.meld.rank}</b> <span class="hint">highest among ${esc(actor.name)} and targets</span>` : `<span class="hint">unranked</span>`}</div>` : ""}
          </div>
          <p class="hint">Lists Force talents of ${esc(actor.name)} and every ticked target. Costs a Destiny point (light → dark).</p>
        </div>` : ""}
      </section>` : ""}
      <footer>
        ${p.problems.map((t) => `<p class="warn">${esc(t)}</p>`).join("")}
        <button type="button" data-action="apply" ${p.problems.length ? "disabled" : ""}><i class="fas fa-check"></i> Apply</button>
      </footer>`;
  }

  activeHTML(active) {
    return `
      <section>
        <h3>Battle Meditation is active</h3>
        <div class="summary">${summaryHTML(active.summaryRows)}</div>
      </section>
      <footer><button type="button" data-action="end"><i class="fas fa-stop"></i> End Battle Meditation</button></footer>`;
  }

  _replaceHTML(result, content) {
    content.innerHTML = result;
  }

  /** .window-content survives re-renders, so its change listener is added once, not on every render. */
  _onFirstRender() {
    this.element.querySelector(".window-content").addEventListener("change", (ev) => { if (!ev.target.classList.contains("swbm-filter")) this.onChange(ev.target); });
  }

  _onRender() {
    const root = this.element;
    root.querySelector('[data-action="roll"]')?.addEventListener("click", () => this.roll());
    root.querySelector('[data-action="apply"]')?.addEventListener("click", () => this.apply());
    root.querySelector('[data-action="end"]')?.addEventListener("click", () => this.end());
    root.querySelector(".swbm-filter")?.addEventListener("input", (ev) => this.filterTalents(ev.target.value));
    this.filterTalents(this.sel.talentFilter ?? "");
    const list = root.querySelector(".swbm-talents");
    const picked = list?.querySelector("input:checked")?.closest("li");
    if (picked) {
      const top = picked.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop;
      if (top + picked.offsetHeight > list.clientHeight) list.scrollTop = top - (list.clientHeight - picked.offsetHeight) / 2;
    }
  }

  /** Hides talent rows that don't match the filter text (talent name or holder name); no re-render, so typing keeps focus. */
  filterTalents(text) {
    this.sel.talentFilter = text;
    const list = this.element.querySelector(".swbm-talents");
    if (!list) return;
    const q = text.trim().toLowerCase();
    let shown = 0;
    for (const li of list.querySelectorAll("li[data-search]")) {
      li.hidden = !!q && !li.dataset.search.includes(q);
      if (!li.hidden) shown++;
    }
    const empty = list.querySelector(".t-empty");
    if (empty) empty.hidden = !q || shown > 0;
  }

  onChange(el) {
    const s = this.sel;
    if (el.name === "target") el.checked ? s.targets.add(el.value) : s.targets.delete(el.value);
    else if (el.type === "checkbox") s[el.name] = el.checked;
    else if (el.type === "number") s[el.name] = Math.max(0, Math.min(n(el.value), el.max ? n(el.max) : Infinity));
    else s[el.name] = el.value;
    if (el.name === "skill" || el.name === "target") s.skillRank = null; // re-fill with the new highest
    this.render();
  }

  /** Force dice through the system roller, with an Easy Leadership check when Orders is ticked. */
  async roll() {
    const { DicePoolFFG, RollFFG } = await import("/systems/starwarsffg/modules/dice-pool-ffg.js");
    const actor = this.actor;
    const fp = actor.system.stats?.forcePool ?? {};
    const force = Math.max(0, n(fp.max) - n(fp.value));
    const orders = this.sel.orders && limits(actor).orders;
    let pool = new DicePoolFFG({ force });
    if (orders) {
      const sk = actor.system.skills.Leadership ?? {};
      const ch = n(actor.system.characteristics?.[sk.characteristic ?? "Presence"]?.value);
      pool = new DicePoolFFG({
        ability: Math.max(ch, n(sk.rank)), boost: n(sk.boost), setback: n(sk.setback), force,
        advantage: n(sk.advantage), success: n(sk.success), failure: n(sk.failure), threat: n(sk.threat),
        triumph: n(sk.triumph), despair: n(sk.despair), upgrades: n(sk.upgrades), remsetback: n(sk.remsetback), difficulty: 1,
      });
      pool.upgrade(Math.min(ch, n(sk.rank)) + pool.upgrades);
    }
    const roll = await new RollFFG(pool.renderDiceExpression(), actor.getRollData(), {
      success: pool.success, advantage: pool.advantage, failure: pool.failure, threat: pool.threat, triumph: pool.triumph, despair: pool.despair,
    }).roll();
    await roll.toMessage({ speaker: ChatMessage.getSpeaker({ actor }), flavor: `Battle Meditation${orders ? " with Control: Orders (Easy Leadership)" : ""}` });
    Object.assign(this.sel, { light: n(roll.ffg.light), dark: n(roll.ffg.dark), darkUsed: 0, rolled: true, ordersOk: orders ? roll.ffg.success > 0 : null });
    this.render();
  }

  async apply() {
    const p = this.plan();
    if (p.problems.length) return ui.notifications.warn(p.problems[0]);
    const s = this.sel;
    const lim = p.lim;
    const skill = s.skill ? { key: s.skill, rank: p.skillRank } : null;
    const talent = p.meld ? { name: p.meld.name, ranked: p.meld.ranked, rank: p.meld.rank, source: p.meld.source } : null;
    const upgrades = [
      s.magnitude && `Magnitude ×${s.magnitude}`, s.range && `Range ×${s.range}`, s.strength && "Strength",
      s.duration && "Duration", s.planetary && "Control: Planetary Scale", s.ordersOk !== null && `Control: Orders (${s.ordersOk ? "succeeded" : "failed"})`,
      skill && "Mastery", talent && MELD_LABEL,
    ].filter(Boolean);
    const skillLabel = skill ? game.i18n.localize(this.actor.system.skills[skill.key]?.label ?? skill.key) : "";
    // plain [label, text] rows: stored in a flag and escaped when shown, never stored as HTML
    const summaryRows = [
      ["Pips rolled", `${s.light} light, ${s.dark} dark`],
      ["Pips spent", `${p.lightUsed} light, ${p.darkUsed} dark`],
      ["Upgrades", upgrades.length ? upgrades.join(", ") : "none"],
      ["Range", rangeLabel(s.range, s.planetary)],
      ["Targets", p.targets.map((a) => a.token?.name ?? a.name).join(", ")],
      ["Successes", `+${p.successes} automatic on every check`],
      skill && ["Shared skill", `${skillLabel} rank ${skill.rank}${p.darkUsed ? " (dark pips spent, outside Mastery's rule)" : ""}`],
      talent && ["Shared talent", `${talent.name}${talent.ranked ? ` rank ${talent.rank}` : ""}`],
      ["Destiny", talent ? "1 light point flipped to dark" : "none"],
      ["Strain", s.planetary ? "4 suffered" : "none"],
      ["Force dice committed", s.duration ? "3" : "none"],
      p.darkUsed && [`Dark side cost for ${this.actor.name} (report only, not applied)`, `using ${p.darkUsed} dark pip${p.darkUsed === 1 ? "" : "s"} as a light side user: flip 1 light side Destiny point to dark, suffer ${p.darkUsed} strain, gain ${p.darkUsed} Conflict`],
      p.darkUsed && ["Dark pips spent", `each target's Willpower is 1 lower (minimum 1) until the end of the encounter, stacking with other Battle Meditations${skill || lim.mastery ? "; a target must pass an Easy Discipline check to refuse your orders" : ""}`],
    ].filter(Boolean);
    const summary = summaryHTML(summaryRows);
    try {
      await runAsGM("apply", {
        casterUuid: this.actor.uuid, targets: p.targets.map((a) => a.uuid), successes: p.successes, skill, talent,
        commit: s.duration && lim.duration, strain: s.planetary && lim.planetary, destiny: !!talent, summaryRows,
      });
    } catch (err) {
      return ui.notifications.error(err.message);
    }
    await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor: this.actor }), content: `<div class="swbm-chat"><h3>Battle Meditation</h3>${summary}</div>` });
    this.render();
  }

  async end() {
    let res;
    try {
      res = await runAsGM("end", { casterUuid: this.actor.uuid });
    } catch (err) {
      return ui.notifications.error(err.message);
    }
    await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor: this.actor }),
      content: `<div class="swbm-chat"><h3>Battle Meditation ended</h3><p>Effects removed from ${res.cleared} actor${res.cleared === 1 ? "" : "s"}.${res.committed ? ` ${res.committed} Force dice uncommitted.` : ""}</p></div>`,
    });
    this.sel.light = 0; this.sel.dark = 0; this.sel.darkUsed = 0; this.sel.ordersOk = null;
    this.render();
  }
}
