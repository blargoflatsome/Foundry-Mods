# Foundry-Mods

Foundry VTT modules for our Star Wars FFG table. One folder per module.

| Module | What it does |
| --- | --- |
| [swffg-table-fixes](swffg-table-fixes) | Initiative fixes, sortable and searchable sheet lists, and dice pool macros. Foundry v12, StarWarsFFG 1.906–1.910. |

## Install
Copy a module folder into your Foundry `Data/modules` directory, then enable it in the world's Manage Modules screen.

## swffg-table-fixes features

Each group can be switched on or off under **Configure Settings → Module Settings → SW FFG Table Fixes**. On any system version other than StarWarsFFG 1.9xx the module turns itself off and shows a warning.

### Initiative (setting: *Fix initiative pool*)
- Initiative from the combat tracker rolls the same full pool as a skill roll on the sheet: boosts, setbacks, removed setbacks, upgrades, Force dice and fixed results (success, advantage, triumph, despair, light, dark, failure, threat).
- Force dice added in the initiative dialog are added to the skill's own Force dice instead of replacing them.
- The initiative dialog shows a live preview of the dice pool as you pick a skill or add dice (single combatant only).

### Vehicle initiative (setting: *Vehicle initiative uses the configured crew role*, off by default)
- Vehicles roll initiative for the crew member in the system's configured initiative role, instead of always looking for "Pilot".

### Sortable item and talent lists (setting: *Sortable item and talent lists*)
- Every item list on actor sheets (weapons, armour, gear and the rest) gets a sort button: Manual (drag), A-Z or Z-A.
- Items can be dragged to reorder them on the same sheet. Dragging in an A-Z or Z-A list switches it to Manual, starting from the order you see.
- Talents sort by system default, A-Z, Z-A, Manual (drag) or by activation (Active (Out) → Maneuver → Incidental → Active → Passive, or the reverse).
- Talents from specialization trees can be dragged into a manual order too.
- Group toggle puts talents under Force Talents, Conflict Talents and Other Talents headings; the chosen sort applies inside each group.
- Live search box on the Talents list and on each item list. It filters by name or description without redrawing the sheet, and remembers your text while the sheet is open.
- Sort choices and manual order are saved on each actor.

### Dice pool macros (setting: *Dice pool macros*)
- The dice pool window has a **Macro** handle in its title bar. Drag it onto the macro bar to save the pool.
- On drop you name the macro (a suggested name is filled in). The name is shown on the macro bar slot instead of an image.
- Clicking the macro reopens the same dice pool, title and speaking character, ready to change or roll.
- The macro saves the dice as they were when dragged; it does not keep a weapon's attack details.
