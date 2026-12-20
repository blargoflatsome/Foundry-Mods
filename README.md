# Foundry-Mods

Foundry VTT modules for our Star Wars FFG table. One folder per module.

| Module | What it does |
| --- | --- |
| [swffg-table-fixes](swffg-table-fixes) | Initiative fixes, sortable and searchable sheet lists, a talent filter, and dice pool macros. Foundry v12, StarWarsFFG 1.906–1.910. |
| [swffg-battle-meditation](swffg-battle-meditation) | Battle Meditation Manager: rolls the power, applies shared successes, Mastery skill and Battle Meld talent to targets, and ends it all with one button. Foundry v12, StarWarsFFG 1.906–1.910. |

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

- The Weapons list header stays at the top while you scroll through a long weapons list.

### Ammo list (setting: *Ammo list*)
- Single-use weapons (special includes Limited Ammo 1, such as grenades and micro-rockets) move out of Weapons into their own Ammo list below it, with a Quantity counter (− and +). They still roll and edit like any weapon, and the Ammo header stays in view while you scroll.
- Ammo has its own sort button, search box and drag order, separate from Weapons.
- At 0 the row is greyed and struck through but stays on the sheet, so you can add more when you craft them.

### Carried toggle (setting: *Carried toggle*)
- Weapons, Armour, Gear and Ammo rows get a Carried column (suitcase icon). Click it to leave an item behind; its name greys out.
- Items not carried don't count toward encumbrance (needs the system's derived soak/encumbrance setting on).
- Equipping an item marks it carried; leaving an item behind unequips it.
- The layers icon on each of those headers groups every list into Carried / Not Carried, keeping the chosen sort inside each group. One setting per actor.

### Temporary characteristic boosts (setting: *Temporary characteristic boosts*)
- Each characteristic on character, rival and nemesis sheets gets a Temp − / + control, for talents and Force powers that raise a characteristic for a while.
- The boost is added on top of the characteristic, so every roll uses it (skill rolls, initiative, dice pool previews). The number you typed is never changed.
- While boosted, the box is outlined and shows "Natural N" under it, so you know what to drop back to. Lower Temp to 0 to end the boost.
- A Brawn boost also raises Soak (Soak is Brawn + armour). Wound and Strain thresholds do not change.
- All boosts sit in one Active Effect called "Temporary boosts" on the actor, which can also be disabled or deleted from the Effects list.

### Roll flavor text
- Flavor text added in the dice roll window shows as a larger, bold, dark red heading on the chat card.

### Talent filter (setting: *Talent filter*)
- A dropdown above the Talents list shows only talents that affect Melee Combat, Ranged Combat, Social Actions, Crafting Actions, or one chosen skill. It works together with the search box.
- Talents are tagged automatically from their modifiers and description text: skill names, "combat check", "ranged" or "melee", "social", crafting words (construct, modify, attachment, repair), "Agility-based" and the like, and "any check".
- Melee Combat covers Brawl, Melee and Lightsaber. Ranged Combat covers Ranged (Light), Ranged (Heavy) and Gunnery. Social Actions covers Charm, Coercion, Deception, Leadership and Negotiation, plus Cool or Discipline when they resist a social check. Crafting Actions covers Mechanics, Computers, Medicine and Survival, the skills the Crafting Module uses.
- Picking a skill also shows talents tagged for a group that includes it, or for any check.
- The GM gets a tag icon on each talent row to set its tags by hand or reset them to automatic. A GM's tags apply to that talent on every sheet.

### Dice pool macros (setting: *Dice pool macros*)
- The dice pool window has a **Macro** handle in its title bar. Drag it onto the macro bar to save the pool.
- On drop you name the macro (a suggested name is filled in). The name is shown on the macro bar slot instead of an image.
- Clicking the macro reopens the same dice pool, title and speaking character, ready to change or roll.
- The macro saves the dice as they were when dragged; it does not keep a weapon's attack details.

## swffg-battle-meditation features

Needs a GM logged in when a player applies or ends it: changes to other actors and the Destiny pool are made by the GM's client. On any system version other than StarWarsFFG 1.9xx the module turns itself off and shows a warning.

### Opening the manager
- A group icon on the Battle Meditation row of the Force Powers list.
- A group icon in the token controls (uses the selected token, else your character).
- The **Battle Meditation Manager** macro in the Macro Directory (created on first load); drag it to the hotbar.

### Roll
- **Roll Battle Meditation** rolls your uncommitted Force dice through the system roller and posts it to chat. With **Control: Orders** ticked it adds an Easy Leadership check to the same pool and shows whether it succeeded.
- Light and dark pips fill in from the roll and can be corrected by hand.
- **Dark pips to spend** sets how many dark pips you use; the rest of the cost comes from light pips. Rolled dark pips you don't spend have no effect.

### Upgrades and targets
- Only upgrades learned on your Battle Meditation item are offered: Magnitude and Range (up to the ranks learned), Strength, Duration, Control: Planetary Scale, Mastery. Battle Meld appears if you have the "Battle Meld (Advanced)" power.
- Pip cost: 1 to activate, 1 per Magnitude and Range rank used, 2 for Strength. Apply stays greyed out with the shortfall shown until the pips cover it.
- Under the upgrades, a short list shows pips to spend (light and dark), range, targets and successes per check.
- Sections run in order: Roll, Upgrades, Targets, Share (the Mastery highest rank comes from the targets picked).
- Target list: player characters first, each followed by other actors the same player owns, then everyone else. Rivals, nemeses and minions are hidden until you tick the toggle. You can include yourself.
- Target limit: Presence, plus Presence per Magnitude rank used. You don't count towards it.

### Apply
- Each target adds 1 automatic success to every check, initiative included (2 with Strength). It sits in one Active Effect called "Battle Meditation" on each target.
- **Mastery**: pick a skill; the shared rank starts at the highest rank among the targets and can be changed. Targets below it are raised to it. The skill on their sheet gets a dashed outline and a **BM** badge (hover for the natural rank). Buying a rank with XP while shared costs from the natural rank.
- **Battle Meld**: pick a Force talent from a searchable list (type part of a talent or a person's name). It lists Force talents from you and every ticked target, specialization-tree talents included, with the highest rank and who has it, and updates as you tick targets. Spends a light side Destiny point (flips it to dark). Targets that lack it, or have a lower rank, get a copy named "Talent (Battle Meld)" at the highest rank.
- **Duration** commits 3 Force dice on your sheet. **Planetary Scale** makes you suffer 4 strain.
- Spending dark pips shows a warning and is only reported in chat: each target's Willpower is 1 lower until the end of the encounter, and with Mastery a target must pass an Easy Discipline check to refuse orders. Mastery still shares the skill but the chat card marks it.
- Spending dark pips also adds a report-only line for your own dark side cost as a light side user: flip a Destiny point light to dark, suffer strain and gain Conflict equal to the dark pips spent. Nothing is applied to your sheet.
- A chat card lists pips rolled and spent, upgrades, range, targets, successes, shared skill and talent, Destiny, strain and committed dice.

### End
- The manager shows the active summary and an **End** button. End removes every Battle Meditation effect and Battle Meld copy you made and uncommits the Force dice. Strain suffered stays.
