# SW FFG Table Fixes

Features of this module. Install and the module list: [repo README](../README.md).

Each group can be switched on or off under **Configure Settings → Module Settings → SW FFG Table Fixes**. On any system version other than StarWarsFFG 1.9xx the module turns itself off and shows a warning.

## Initiative (setting: *Fix initiative pool*)
- Initiative from the combat tracker rolls the same full pool as a skill roll on the sheet: boosts, setbacks, removed setbacks, upgrades, Force dice and fixed results (success, advantage, triumph, despair, light, dark, failure, threat).
- Force dice added in the initiative dialog are added to the skill's own Force dice instead of replacing them.
- The initiative dialog shows a live preview of the dice pool as you pick a skill or add dice (single combatant only).
- When an initiative roll has Force pips, its chat card lets the player (or GM) spend them: − / + for Light and Dark pips. Each pip spent adds 1 Success and the combat tracker reorders right away. Pips can be taken back.
- Spending Dark pips shows a reminder of the cost for light side users (Destiny point, strain, Conflict). It is not applied for you.

## Vehicle initiative (setting: *Vehicle initiative uses the configured crew role*, off by default)
- Vehicles roll initiative for the crew member in the system's configured initiative role, instead of always looking for "Pilot".

## Sortable item and talent lists (setting: *Sortable item and talent lists*)
- Every item list on actor sheets (weapons, armour, gear and the rest) gets a sort button: Manual (drag), A-Z or Z-A.
- Items can be dragged to reorder them on the same sheet. Dragging in an A-Z or Z-A list switches it to Manual, starting from the order you see.
- Talents sort by system default, A-Z, Z-A, Manual (drag) or by activation (Active (Out) → Maneuver → Incidental → Active → Passive, or the reverse).
- Talents from specialization trees can be dragged into a manual order too.
- Group toggle puts talents under Force Talents, Conflict Talents and Other Talents headings; the chosen sort applies inside each group.
- Live search box on the Talents list and on each item list. It filters by name or description without redrawing the sheet, and remembers your text while the sheet is open.
- Sort choices and manual order are saved on each actor.

- The Weapons list header stays at the top while you scroll through a long weapons list.

## Ammo list (setting: *Ammo list*)
- Single-use weapons (special includes Limited Ammo 1, such as grenades and micro-rockets) move out of Weapons into their own Ammo list below it, with a Quantity counter (− and +). They still roll and edit like any weapon, and the Ammo header stays in view while you scroll.
- Ammo has its own sort button, search box and drag order, separate from Weapons.
- At 0 the row is greyed and struck through but stays on the sheet, so you can add more when you craft them.

## Carried toggle (setting: *Carried toggle*)
- Weapons, Armour, Gear and Ammo rows get a Carried column (suitcase icon). Click it to leave an item behind; its name greys out.
- Items not carried don't count toward encumbrance (needs the system's derived soak/encumbrance setting on).
- Equipping an item marks it carried; leaving an item behind unequips it.
- The layers icon on each of those headers groups every list into Carried / Not Carried, keeping the chosen sort inside each group. One setting per actor.

## Gear inside gear (setting: *Gear inside gear*, needs *Sortable item and talent lists*)
- Drag a weapon, armour, gear or ammo row onto the middle of another to put it inside, like a file into a folder: rations into a backpack, or an optics suite into a brain implant. It shows indented under its container with an arrow.
- Drop on the top or bottom edge of a row to place the item before or after it instead. Dropping beside a loose item takes it out of its container, and so does the arrow button on the row.
- Containers can go inside containers. A weapon inside gear still rolls, equips and edits as usual, and its numbers carry their own labels.
- Contents still count toward encumbrance. Marking a container not carried leaves everything inside it behind and unequips it; equipping something in there takes it out.
- Dragging a container to another character moves its contents too. Deleting a container leaves its contents loose on the sheet.
- Searching for something inside a container also shows the container.

## Temporary characteristic boosts (setting: *Temporary characteristic boosts*)
- Each characteristic on character, rival and nemesis sheets gets a Temp − / + control, for talents and Force powers that raise a characteristic for a while.
- The boost is added on top of the characteristic, so every roll uses it (skill rolls, initiative, dice pool previews). The number you typed is never changed.
- While boosted, the box is outlined and shows "Natural N" under it, so you know what to drop back to. Lower Temp to 0 to end the boost.
- A Brawn boost also raises Soak (Soak is Brawn + armour). Wound and Strain thresholds do not change.
- All boosts sit in one Active Effect called "Temporary boosts" on the actor, which can also be disabled or deleted from the Effects list.

## Roll flavor text
- Flavor text added in the dice roll window shows as a larger, bold, dark red heading on the chat card.

## Talent filter (setting: *Talent filter*)
- A dropdown above the Talents list shows only talents that affect Melee Combat, Ranged Combat, Social Actions, Crafting Actions, or one chosen skill. It works together with the search box.
- Talents are tagged automatically from their modifiers and description text: skill names, "combat check", "ranged" or "melee", "social", crafting words (construct, modify, attachment, repair), "Agility-based" and the like, and "any check".
- Melee Combat covers Brawl, Melee and Lightsaber. Ranged Combat covers Ranged (Light), Ranged (Heavy) and Gunnery. Social Actions covers Charm, Coercion, Deception, Leadership and Negotiation, plus Cool or Discipline when they resist a social check. Crafting Actions covers Mechanics, Computers, Medicine and Survival, the skills the Crafting Module uses.
- Picking a skill also shows talents tagged for a group that includes it, or for any check.
- The GM gets a tag icon on each talent row to set its tags by hand or reset them to automatic. A GM's tags apply to that talent on every sheet.

## Dice pool macros (setting: *Dice pool macros*)
- The dice pool window has a **Macro** handle in its title bar. Drag it onto the macro bar to save the pool.
- On drop you name the macro (a suggested name is filled in). The name is shown on the macro bar slot instead of an image.
- Clicking the macro reopens the same dice pool, title and speaking character, ready to change or roll.
- The macro saves the dice as they were when dragged; it does not keep a weapon's attack details.
