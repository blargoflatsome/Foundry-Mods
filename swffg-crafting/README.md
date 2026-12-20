# SW FFG Crafting

Features of this module. Install and the module list: [repo README](../README.md).

> **Work in progress.** This module is still being built and tested. Expect missing features and changes between versions; don't rely on it in the live game yet.

All 5 phases are built. Armor, brawl and melee weapons, ranged weapons, bombs, gadgets, cybernetics, attachments, programs, lightsabers, droids, vehicles, equipment-scale vehicles and vehicle attachments can be crafted, and Mods can be installed. On any system version other than StarWarsFFG 1.9xx the module turns itself off and shows a warning.

## Craft button
- A hammer button in the token controls on the left toolbar, beside Battle Meditation, opens the Craft window.
- It crafts for the selected token. With none selected it uses your assigned character, or your only character.
- A book button beside it opens the Crafting log.
- The Craft window also has Projects and Mods buttons.

## Crafting
- Pick a template (grouped by category), name the item and choose the skill. A preview shows the check, materials, time, rarity and base profile from the Crafting Guide.
- Or drag a weapon, armor, gear or attachment item into the Craft window to craft that item (the GM can turn this off for players). It keeps its name, image, description and stats; the template sets the check, time and materials. The E&A Catalogue suggests the template (otherwise attachments go by hard points, and weapons and armor by the closest profile). Only the GM can change a suggested template.
- Attachments and programs are always crafted from a dragged item. An attachment's check and hours equal its hard points, and its materials cost its price. A program is a Computers check at half its rarity (rounded up), takes 2 hours plus 2 per rarity, and its materials cost half its price.
- If the GM turned on Deduct credits automatically, the material cost comes off your credits when you roll, so a failure loses them. Otherwise materials are settled with the GM at the table.
- Roll construction check builds the pool from your characteristic, skill ranks and the sheet's skill modifiers, then opens the usual dice window. Add any talent dice the sheet doesn't apply, then roll. The roll posts to chat as normal.
- On a failure the craft ends and the materials are lost.
- On a success, spend Advantage and Triumph on the template's features (attachments use the General table). A Triumph can also pay for an Advantage cost, once your Advantage runs out. If you rolled Force dice, use + under the results to turn each light pip into an Advantage (− turns it back while that Advantage is unspent); dark pips stay as they are. Features are listed cheapest first by Advantage cost. Each shows how often it can be taken (Once, Up to 3, Repeatable); limits written in the feature's text, like Accurate's "to a maximum of 3", count what the item already has. Remove a pick with its × in Chosen features or the − beside the feature, any time before you create the item. The window previews the finished item as you go.
- Each extra success cuts 2 hours from the craft time, to 1 hour at least.
- Efficient Construction gives back half the material cost and Reduce to Essentials 25 credits each, onto your credits when the GM deducts them.
- Create adds the item to your inventory with its stats and qualities changed by your features. Duplicate adds a second copy. Ammo (grenades and other Limited Ammo 1 weapons) and gear stack: if you already carry one with the same name and stats, its quantity goes up instead of adding a new row. Weapons, armour, attachments and hilts are always their own row. Its value is the material cost plus 5% per Advantage and 10% per Triumph spent (either way).
- The item's description lists who made it, when, the craft time and every feature. Leftover Threat and Despair are ignored: there are no flaws.
- A summary card posts to chat.

## Schematics and special qualities
- Buying a Schematic feature saves a schematic for that template on your character. Each one lowers its difficulty by 1 next time, to Simple at least. The Craft window shows the lowered check.
- Special Quality features (Glop, Mercy, Nomad Greatcoat and so on) only show once your character knows that quality, on templates that use that quality's feature table. Ordnance qualities (Glop, Mercy) also show on Ranged templates, so a grenade can take Glop; lightsaber hilts and melee weapons never get them. Learn one with Acquire Special Quality (1 Triumph) while crafting from an item that has it, or ask the GM.
- The Schematics button in the Craft window lists what your character knows. The GM can add or remove schematics and qualities there, or give a schematic to another character (to share or sell it). Special qualities can't be given.

## Multi-stage projects
- The Projects window lists your lightsabers, droids, vehicle components and vehicles, with what each still needs.
- **Lightsabers.** Craft the hilt (Lightsaber template), then drop a lightsaber crystal attachment on the hilt in the Projects window. The crystal sets the base damage; the hilt's features change it. The lightsaber is then complete.
- A failed hilt with a Triumph refunds the materials and adds a boost die to your next hilt. A Despair whispers the GM a Critical Injury (+20).
- **Droids.** Crafting a droid chassis creates a minion droid actor, owned by the crafter's players. Then use Program directive to add directives (each one after the first is upgraded once more). Directives set group skills, talents and quirks; a quirk is typed in. Talents the world doesn't have are listed for the GM to add.
- Memory backup in the Projects window rolls a Computers check at the droid's most complex directive and records the backup date.
- **Vehicles.** Craft a frame, an engine and a hull (the hull's silhouette defaults to a frame you own, and its features scale with silhouette). Then Assemble picks the three parts and rolls the assembly check for that silhouette, or the team does it (the team box skips the roll). Assembly creates a vehicle actor with the combined stats, the built-in attachments and the parts listed; the parts are used up. A failed assembly keeps the parts.
- Equipment-scale vehicles (speeder bikes and the like) are single-stage crafts.
- Vehicle attachments are crafted from a dragged ship attachment: check equal to its hard points, 8 hours per hard point.
- Every stage is logged with its project; finishing a project writes a summary entry.

## Mods
- The Mods window lists every attachment on your weapons, armor and gear, and on the vehicles you own, with its Mods.
- Try mod rolls the Mods check: Average, +1 per earlier attempt on that attachment, to Formidable; past that each step is an upgrade. 100 credits and 2 hours (1000 and 4 for vehicles). Your own lightsaber is 2 easier, a Personalized Inlay crystal and a Modifiable vehicle 1 easier each, to Easy at least.
- On a success the next mod becomes active. Vehicle mods change the vehicle's stats directly, because the system doesn't apply ship attachment mods.
- Failed results apply.

## Home rules
- A crafter with **Master Demolitionist** makes every weapon with Blast act at short range (medium if it already acts at short).
- A crafter with **Master Grenadier** makes every weapon with Blast cost 1 Advantage less to activate (to 1 at least).
- The rule is written on the item's Blast quality and description, and shown on the chat card and in the log.

## Crafting log
- Every craft, success or failure, is logged: date and game day, character, player, item (with a link), template, skill, difficulty and schematics used, dice pool, roll results, features, material cost, credits taken and given back, value, hours, outcome and anything learned.
- The Crafting Log journal has one page per character, readable without the module. By default players see only their own characters' pages; the GM can let everyone see all of them.
- The Crafting log window sorts by any column and filters by character, category, project and date. Export CSV saves what's shown.
- If no GM is connected, your log entry waits and is written as soon as a GM joins. The log window shows it as waiting.

## Settings
- Deduct credits automatically (off), Players can craft from existing items (on), Log visibility for players (own crafts only), Advance world time by craft time (off).
- The GM's Open template editor and Create macros buttons are under the module's settings.

## Template editor (GM)
- Open it from the module settings or the Templates button in the Craft window.
- Change any template: name, category, feature table, skills, difficulty, hours, materials, rarity and base profile. Edited templates show Edited; Reset puts one back as the module ships it.
- New starts a template from the first template of the chosen category; Copy as new starts from the one you're viewing. Weapons, armor and gear have fields for their profile; droids, directives and vehicle parts use a JSON box.
- Hide takes a template out of the Craft window without deleting it; Show brings it back. Templates you made can be deleted.
- Export saves your changes as a file; Import loads one into another world (same-named templates are replaced).
- Changes are saved in the world and show in open Craft windows at once.

## Macros
- Create macros (GM, in module settings) makes Craft, Crafting log, Crafting projects and Crafting mods macros in a Crafting macro folder. Players can drag them to their hotbar. Running it again updates them instead of making copies.
