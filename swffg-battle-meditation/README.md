# SW FFG Battle Meditation Manager

Features of this module. Install and the module list: [repo README](../README.md).

Needs a GM logged in when a player applies or ends it: changes to other actors and the Destiny pool are made by the GM's client. On any system version other than StarWarsFFG 1.9xx the module turns itself off and shows a warning.

## Opening the manager
- A group icon on the Battle Meditation row of the Force Powers list.
- A group icon in the token controls (uses the selected token, else your character).
- The **Battle Meditation Manager** macro in the Macro Directory (created on first load); drag it to the hotbar.

## Roll
- **Roll Battle Meditation** rolls your uncommitted Force dice through the system roller and posts it to chat. With **Control: Orders** ticked it adds an Easy Leadership check to the same pool and shows whether it succeeded.
- Light and dark pips fill in from the roll and can be corrected by hand.
- **Dark pips to spend** sets how many dark pips you use; the rest of the cost comes from light pips. Rolled dark pips you don't spend have no effect.

## Upgrades and targets
- Only upgrades learned on your Battle Meditation item are offered: Magnitude and Range (up to the ranks learned), Strength, Duration, Control: Planetary Scale, Mastery. Battle Meld appears if you have the "Battle Meld (Advanced)" power.
- Pip cost: 1 to activate, 1 per Magnitude and Range rank used, 2 for Strength. Apply stays greyed out with the shortfall shown until the pips cover it.
- Under the upgrades, a short list shows pips to spend (light and dark), range, targets and successes per check.
- Sections run in order: Roll, Upgrades, Targets, Share (the Mastery highest rank comes from the targets picked).
- Target list: player characters first, each followed by other actors the same player owns, then everyone else. Rivals, nemeses and minions are hidden until you tick the toggle. You can include yourself. Unlinked tokens on the scene you're viewing are listed one by one, so only that token is affected.
- Target limit: Presence, plus Presence per Magnitude rank used. You don't count towards it.

## Apply
- Each target adds 1 automatic success to every check, initiative included (2 with Strength). It sits in one Active Effect called "Battle Meditation" on each target.
- **Mastery**: pick a skill; the shared rank starts at the highest rank among the targets and can be changed. Targets below their natural rank are raised to it; a rank another caster is sharing doesn't count as natural. The skill on their sheet gets a dashed outline and a **BM** badge (hover for the natural rank). Buying a rank with XP while shared costs from the natural rank.
- **Battle Meld**: pick a Force talent from a searchable list (type part of a talent or a person's name). It lists Force talents from you and every ticked target, specialization-tree talents included, with the highest rank and who has it, and updates as you tick targets. Spends a light side Destiny point (flips it to dark). Targets that lack it, or have a lower rank, get a copy named "Talent (Battle Meld)" at the highest rank. Two casters sharing the same talent share one copy at the higher rank.
- **Duration** commits 3 Force dice on your sheet. **Planetary Scale** makes you suffer 4 strain.
- Spending dark pips shows a warning and is only reported in chat: each target's Willpower is 1 lower until the end of the encounter (doesn't stack with other Battle Meditations), and with Mastery a target must pass an Easy Discipline check to refuse orders. Mastery still shares the skill but the chat card marks it.
- Spending dark pips also adds a report-only line for your own dark side cost as a light side user: flip a Destiny point light to dark, suffer strain and gain Conflict equal to the dark pips spent. Nothing is applied to your sheet.
- Players whose characters are targeted see a blue glow pulse around the edges of their screen for about 2.5 seconds, then it clears. A GM only sees it when their assigned character is a target. Gentler with the system's reduce-motion setting.
- A chat card lists pips rolled and spent, upgrades, range, targets, successes, shared skill and talent, Destiny, strain and committed dice.

## Two casters at once
- Several characters can run Battle Meditation at the same time, on the same targets.
- Successes don't stack: the target gets the most any one Battle Meditation gives (+2 if either used Strength).
- Mastery: the target uses the highest shared rank.
- Ending one leaves the other's successes, rank and Battle Meld copy in place.

## End
- The manager shows the active summary and an **End** button. End removes every Battle Meditation effect and Battle Meld copy you made and uncommits the Force dice. Strain suffered stays.
