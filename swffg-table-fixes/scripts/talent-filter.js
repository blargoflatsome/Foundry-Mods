import { GROUPS, autoTags, matches } from "./talent-tags.js";

const ID = "swffg-table-fixes";
const filterValue = new Map(); // actor id -> filter, survives re-renders while the sheet is open

/** Registers the talent filter dropdown and the GM tag overrides. */
export function registerTalentFilter() {
  // talent name -> { skills, groups, any }; replaces the auto tags for that talent on every sheet
  game.settings.register(ID, "talentTags", {
    scope: "world", config: false, type: Object, default: {},
    onChange: () => Object.values(ui.windows).forEach((w) => { if (w instanceof ActorSheet) w.render(false); }),
  });
  Hooks.on("renderActorSheet", (sheet, html) => {
    const root = html[0] ?? html;
    const th = root.querySelector("li.talents-header");
    if (th && sheet.actor) addFilter(sheet, root, th);
  });
}

// characteristic per skill key, for "Agility-based" text
function skillMap(actor) {
  const out = {};
  for (const [k, s] of Object.entries(actor.system?.skills ?? {})) out[k] = s?.characteristic ?? "";
  return out;
}

// name -> { description, attributes } from owned talent items and learned specialization talents
function talentData(actor) {
  const out = new Map();
  for (const it of actor.items) {
    if (it.type === "talent") out.set(it.name, { description: it.system?.description, attributes: it.system?.attributes });
  }
  for (const spec of actor.items.filter((i) => i.type === "specialization")) {
    for (const t of Object.values(spec.system?.talents ?? {})) {
      if (t?.islearned && t.name && !out.has(t.name)) out.set(t.name, { description: t.description, attributes: t.attributes });
    }
  }
  return out;
}

function tagsFor(name, data, skills) {
  const override = game.settings.get(ID, "talentTags")?.[name];
  if (override) return override;
  return autoTags(data?.description, data?.attributes, skills);
}

const rowName = (r) => r.querySelector(".item-name")?.textContent.trim() ?? "";

function skillLabel(actor, key) {
  const label = actor.system?.skills?.[key]?.label;
  // the system labels "Knowledge: Lore" as just "Lore"; keep the family so the list reads clearly
  if (!label || key.includes(":")) return key;
  return game.i18n.localize(label);
}

function addFilter(sheet, root, th) {
  const actor = sheet.actor;
  const skills = skillMap(actor);
  const data = talentData(actor);
  const list = th.parentElement;
  const rows = [...list.querySelectorAll("li.specialization-talent-item")];

  const li = document.createElement("li");
  li.className = "swtf-filter-row flexrow";
  const label = document.createElement("label");
  label.textContent = "Affects";
  const select = document.createElement("select");
  select.className = "swtf-filter";
  select.setAttribute("aria-label", "Show talents that affect");
  select.add(new Option("All talents", ""));
  const groups = document.createElement("optgroup");
  groups.label = "Actions";
  for (const [id, g] of Object.entries(GROUPS)) groups.append(new Option(g.label, id));
  select.append(groups);
  const skillGroup = document.createElement("optgroup");
  skillGroup.label = "Skills";
  Object.keys(skills).map((k) => [k, skillLabel(actor, k)]).sort((a, b) => a[1].localeCompare(b[1]))
    .forEach(([k, l]) => skillGroup.append(new Option(l, k)));
  select.append(skillGroup);
  select.value = filterValue.get(actor.id) ?? "";
  label.append(select);
  li.append(label);
  th.before(li);

  const empty = document.createElement("li");
  empty.className = "swtf-filter-empty";
  empty.textContent = "No talents affect this.";
  list.querySelector(".items-list")?.append(empty);

  const apply = () => {
    const f = select.value;
    let shown = 0;
    rows.forEach((r) => {
      const ok = matches(tagsFor(rowName(r), data.get(rowName(r)), skills), f);
      r.classList.toggle("swtf-hide-filter", !ok);
      if (ok) shown++;
    });
    empty.style.display = f && !shown ? "" : "none";
    refreshGroupHeads(list);
  };
  for (const t of ["click", "mousedown", "keydown"]) select.addEventListener(t, (ev) => ev.stopPropagation());
  select.addEventListener("change", () => { filterValue.set(actor.id, select.value); apply(); });
  apply();

  if (game.user.isGM) rows.forEach((r) => addTagButton(r, rowName(r), data.get(rowName(r)), skills, actor));
}

/** Hides a group heading when every row under it is hidden by search or filter. */
export function refreshGroupHeads(scope) {
  scope.querySelectorAll("li.swtf-group-head").forEach((h) => {
    let n = h.nextElementSibling, any = false;
    while (n && !n.classList.contains("swtf-group-head") && n.classList.contains("item")) {
      if (!n.classList.contains("swtf-hide-search") && !n.classList.contains("swtf-hide-filter")) any = true;
      n = n.nextElementSibling;
    }
    h.style.display = any ? "" : "none";
  });
}

function addTagButton(row, name, data, skills, actor) {
  const controls = row.querySelector(".item-controls");
  if (!controls) return;
  const a = document.createElement("a");
  a.className = "item-control swtf-tag";
  const overridden = !!game.settings.get(ID, "talentTags")?.[name];
  a.title = overridden ? "Filter tags (set by GM)" : "Filter tags (automatic)";
  a.setAttribute("aria-label", a.title);
  a.innerHTML = `<i class="fas ${overridden ? "fa-tag" : "fa-tags"}"></i>`;
  if (overridden) a.style.opacity = 1;
  a.addEventListener("click", (ev) => { ev.preventDefault(); ev.stopPropagation(); editTags(name, data, skills, actor); });
  controls.prepend(a);
}

const escape = (s) => Handlebars.escapeExpression(String(s));
const checkbox = (name, value, label, on) =>
  `<label class="swtf-tag-opt"><input type="checkbox" name="${name}" value="${escape(value)}" ${on ? "checked" : ""}> ${escape(label)}</label>`;

// GM picks the tags by hand; Reset goes back to the automatic tags
function editTags(name, data, skills, actor) {
  const all = game.settings.get(ID, "talentTags") ?? {};
  const cur = all[name] ?? autoTags(data?.description, data?.attributes, skills);
  const groupBoxes = Object.entries(GROUPS).map(([id, g]) => checkbox("group", id, g.label, cur.groups.includes(id))).join("");
  const skillBoxes = Object.keys(skills).map((k) => [k, skillLabel(actor, k)]).sort((a, b) => a[1].localeCompare(b[1]))
    .map(([k, l]) => checkbox("skill", k, l, cur.skills.includes(k))).join("");
  const content = `<form class="swtf-tag-form">
    <p>${all[name] ? "Set by GM." : "Automatic tags from the talent's text and modifiers."} Saving applies to this talent on every sheet.</p>
    <fieldset><legend>Actions</legend>${groupBoxes}${checkbox("any", "any", "Any check", cur.any)}</fieldset>
    <fieldset><legend>Skills</legend><div class="swtf-tag-skills">${skillBoxes}</div></fieldset>
  </form>`;
  const save = async (value) => {
    const next = foundry.utils.deepClone(game.settings.get(ID, "talentTags") ?? {});
    if (value) next[name] = value; else delete next[name];
    await game.settings.set(ID, "talentTags", next);
  };
  new Dialog({
    title: `Filter tags: ${name}`,
    content,
    buttons: {
      save: {
        icon: '<i class="fas fa-check"></i>', label: "Save",
        callback: (html) => {
          const form = (html[0] ?? html).querySelector("form");
          const picked = (n) => [...form.querySelectorAll(`input[name="${n}"]:checked`)].map((i) => i.value);
          return save({ groups: picked("group"), skills: picked("skill"), any: picked("any").length > 0 });
        },
      },
      reset: { icon: '<i class="fas fa-rotate-left"></i>', label: "Reset to automatic", callback: () => save(null) },
      cancel: { label: "Cancel" },
    },
    default: "save",
  }, { width: 460, classes: ["dialog", "swtf-tag-dialog"] }).render(true);
}
