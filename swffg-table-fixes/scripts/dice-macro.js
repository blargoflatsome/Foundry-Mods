// Drag a dice pool from the roll dialog to the hotbar; the macro reopens the same pool.
const ID = "swffg-table-fixes";
const DRAG_TYPE = "swtf-dicepool";
const KEYS = ["proficiency", "ability", "challenge", "difficulty", "boost", "setback", "remsetback", "force",
  "advantage", "success", "threat", "failure", "light", "dark", "triumph", "despair"];

let DicePoolFFG;

export function registerDiceMacro() {
  Hooks.once("ready", async () => {
    ({ DicePoolFFG } = await import("/systems/starwarsffg/modules/dice/pool.js"));
    game.modules.get(ID).api = { ...game.modules.get(ID).api, openDicePool };
  });
  Hooks.on("renderRollBuilderFFG", addDragHandle);
  Hooks.on("renderHotbar", labelHotbar);
  // registered before the system's own hotbarDrop (it waits for ready), so returning false stops it
  Hooks.on("hotbarDrop", (bar, data, slot) => {
    if (data?.type !== DRAG_TYPE) return;
    createPoolMacro(data, slot);
    return false;
  });
}

function addDragHandle(app, html) {
  const root = html[0] ?? html;
  const header = root.closest?.(".app")?.querySelector(".window-header") ?? app.element?.[0]?.querySelector(".window-header");
  if (!header || header.querySelector(".swtf-pool-macro")) return;
  const a = document.createElement("a");
  a.className = "swtf-pool-macro";
  a.draggable = true;
  a.title = "Drag to the macro bar to save this dice pool";
  a.innerHTML = `<i class="fas fa-dice-d20"></i> Macro`;
  // keep the window-drag handler on the header from swallowing the native drag
  for (const t of ["pointerdown", "mousedown"]) a.addEventListener(t, (ev) => ev.stopPropagation());
  a.addEventListener("click", (ev) => { ev.preventDefault(); ui.notifications.info("Drag this onto the macro bar to save the dice pool."); });
  a.addEventListener("dragstart", (ev) => {
    ev.stopPropagation();
    ev.dataTransfer.setData("text/plain", JSON.stringify(snapshot(app)));
  });
  const first = header.querySelector(".header-button");
  if (first) first.before(a); else header.appendChild(a);
}

function snapshot(app) {
  const pool = {};
  for (const k of KEYS) if (app.dicePool?.[k]) pool[k] = app.dicePool[k];
  const actor = app.roll?.data?.actor;
  const token = app.roll?.data?.token;
  return {
    type: DRAG_TYPE,
    pool,
    description: app.description || "",
    skillName: app.roll?.skillName || "",
    flavor: app.roll?.flavor || "",
    sound: app.roll?.sound || "",
    actorId: actor?._id ?? actor?.id ?? null,
    tokenId: token?._id ?? token?.id ?? null,
    tokenName: token?.name ?? null,
  };
}

async function createPoolMacro(data, slot) {
  const { type, ...saved } = data;
  const actor = saved.actorId && game.actors.get(saved.actorId);
  const title = saved.description || game.i18n.localize("SWFFG.RollingDefaultTitle");
  const suggested = actor && !title.includes(actor.name) ? `${actor.name}: ${title}` : title;
  const name = await askName(suggested);
  if (!name) return; // cancelled
  const macro = await Macro.create({
    name,
    type: "script",
    img: "icons/svg/d20-grey.svg",
    command: `game.modules.get("${ID}")?.api?.openDicePool(${JSON.stringify(saved)});`,
    flags: { [ID]: { dicePool: true } },
  });
  if (macro) await game.user.assignHotbarMacro(macro, slot);
}

async function askName(suggested) {
  const esc = foundry.utils.escapeHTML ?? ((s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`));
  try {
    return await Dialog.prompt({
      title: "Name this dice pool macro",
      content: `<p>The name is shown on the macro bar.</p><input type="text" name="swtf-name" value="${esc(suggested)}" style="width:100%" autofocus>`,
      label: "Save Macro",
      rejectClose: true,
      callback: (html) => (html[0] ?? html).querySelector("input[name=swtf-name]").value.trim() || suggested,
      render: (html) => { const i = (html[0] ?? html).querySelector("input"); i.focus(); i.select(); },
    });
  } catch { return null; }
}

// Show the macro's name on the hotbar slot instead of its image
function labelHotbar(app, html) {
  const root = html[0] ?? html;
  root.querySelectorAll("li.macro[data-macro-id]").forEach((li) => {
    const macro = game.macros.get(li.dataset.macroId);
    if (!macro?.getFlag(ID, "dicePool")) return;
    li.classList.add("swtf-pool-slot");
    const label = document.createElement("span");
    label.className = "swtf-pool-label";
    label.textContent = macro.name;
    li.appendChild(label);
  });
}

export function openDicePool(saved = {}) {
  if (!DicePoolFFG) return ui.notifications.warn("SW FFG Table Fixes is not ready yet.");
  const actor = saved.actorId ? game.actors.get(saved.actorId) : null;
  // the roll dialog reads actor._id / token for the chat speaker and actor document for one-time effects
  const data = actor
    ? { actor: { _id: actor.id, name: actor.name }, document: actor, token: saved.tokenId ? { _id: saved.tokenId, name: saved.tokenName } : undefined }
    : { data: game.user.system };
  const pool = new DicePoolFFG(saved.pool ?? {});
  return new game.ffg.RollBuilderFFG(data, pool, saved.description, saved.skillName, undefined, saved.flavor || undefined, saved.sound || undefined).render(true);
}
