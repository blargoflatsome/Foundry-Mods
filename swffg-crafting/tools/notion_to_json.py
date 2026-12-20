"""Builds data/*.json from the Notion export (SW Crafting DBs). Run: python tools/notion_to_json.py "<export folder>"

Writes templates.json, one features-<table>.json per feature table, and catalogue.json (E&A Catalogue item name -> template).
Templates, costs and checks come from the Notion Templates table; base profiles come from the Crafting Guide, which the
Notion table doesn't carry (spec: the Crafting Guide is the source of truth). Phase 2 covers the single-roll crafts;
droids, lightsabers, vehicles and vehicle attachments (V1-V4) wait for Phase 4.
Feature rows that repeat at different prices (Lethal for 4 Advantage or 1 Triumph) merge into one feature with alternate costs.
Special Quality rows carry the quality's name; the module shows them only to crafters who know it (Phase 3).
Only benefits are kept: the GM doesn't apply flaws in this game (spec, Decisions).
"""
import csv, glob, json, math, os, re, sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data")

# Notion template Type -> (category, Foundry item type, feature table)
CATEGORY = {
    "Armor": ("armor", "armour", "armor"),
    "Brawl/Melee": ("melee", "weapon", "melee"),
    "Ranged": ("ranged", "weapon", "ranged"),
    "Ordinance": ("ordnance", "weapon", "ordnance"),
    "Gadget": ("gadget", "gear", "gadget"),
    "Cybernetic": ("cybernetic", "gear", "cybernetic"),
    "Attachment": ("attachment", "itemattachment", "general"),
    # Phase 4: multi-stage crafts. Item types that aren't Foundry item types are handled by the module (project kinds).
    "Lightsaber": ("lightsaber", "weapon", "lightsaber"),
    "Droid Chassis": ("chassis", "droid", "chassis"),
    "Droid Directives": ("directive", "directive", "directive"),
    "Vehicle Frames": ("frame", "component", "frame"),
    "Vehicle Engines": ("engine", "component", "engine"),
    "Vehicle Hulls": ("hull", "component", "hull"),
    "Vehicle Assembly": ("assembly", "vehicle", "assembly"),
    "Equipment-scale Vehicle": ("eqvehicle", "gear", "eqvehicle"),
}
# Notion Crafting Benefits Type -> feature table
FEATURE_TYPES = {
    "Armor": "armor", "Brawl & Melee Weapon": "melee", "Ranged Weapon": "ranged", "Ordnance (Ranged)": "ordnance",
    "Gadget": "gadget", "Cybernetic": "cybernetic", "General": "general",
    "Lightsaber": "lightsaber", "Droid Chassis": "chassis", "Droid Directive": "directive", "Vehicle Frame": "frame",
    "Vehicle Engine": "engine", "Vehicle Hull": "hull", "Vehicle Assembly": "assembly", "Equipment-scale Vehicle": "eqvehicle",
}
# No check in Notion (Holocron, Noncraftable, Unique) or a Phase 4 vehicle attachment.
# Light Corvette is in Notion but has no frame stats in the Crafting Guide.
SKIP = {"Holocron", "Noncraftable Item", "Unique Item", "Light Corvette"}
ACQUIRE_TEXT = ("Learn the special quality of the item you are crafting from. You can then add it to later crafts with "
                "the matching Special Quality feature. Special qualities can't be shared or sold.")
# Crafting Guide: price is the attachment's own, so these are crafted from a dragged attachment item.
NEEDS_ITEM = {"attachment", "code"}
# Feature rows that aren't bought with the roll's results: Learning Experience is a failed-hilt result (module rule),
# Reforged Hilt and the transfer row are talent purchases outside a craft.
NOT_SPENT = {"Learning Experience", "Reforged Hilt", "Transfer Reforged Integral Attachment"}

def w(skill, damage, crit, rng, enc, hp, qualities=(), special="", brawn=False):
    return {"skill": skill, "damage": damage, "crit": crit, "range": rng, "encumbrance": enc, "hardpoints": hp,
            "qualities": [list(q) for q in qualities], "special": special, "brawn": brawn}

def a(soak, defence, enc, hp):
    return {"soak": soak, "defence": defence, "encumbrance": enc, "hardpoints": hp}

def g(enc, effect):
    return {"encumbrance": enc, "effect": effect}

# Base profiles transcribed from the Crafting Guide's Item Qualities tables. Brawn weapons store the "+N" in damage.
PROFILES = {
    "Reinforced Clothing": a(1, 0, 1, 0), "Light Armor": a(2, 0, 2, 0), "Customizable Armor": a(1, 0, 4, 4),
    "Deflective Armor": a(1, 1, 2, 1), "Combat Armor": a(2, 0, 4, 3), "Segmented Armor": a(2, 1, 6, 4),
    "Augmentative Armor": a(2, 2, 6, 5),
    "Fist Weapon": w("Brawl", 1, 4, "Engaged", 1, 0, [("Disorient", 3)], brawn=True),
    "Blunt Weapon": w("Melee", 2, 5, "Engaged", 3, 1, [("Disorient", 2)], brawn=True),
    "Shield": w("Melee", 0, 5, "Engaged", 1, 4, [("Defensive", 1)], brawn=True),
    "Bladed Weapon": w("Melee", 1, 3, "Engaged", 2, 1, brawn=True),
    "Vibro-weapon": w("Melee", 1, 2, "Engaged", 2, 3, [("Pierce", 2), ("Vicious", 1)], brawn=True),
    "Powered Melee Weapon": w("Melee", 2, 3, "Engaged", 3, 5, [("Stun", 3)], brawn=True),
    "Simple Projectile Weapon": w("Ranged: Light", 4, 5, "Short", 3, 0, [("Limited Ammo", 1)]),
    "Solid Projectile Pistol": w("Ranged: Light", 4, 5, "Short", 1, 0),
    "Solid Projectile Rifle": w("Ranged: Heavy", 7, 5, "Medium", 5, 1, [("Cumbersome", 2)]),
    "Energy Pistol": w("Ranged: Light", 6, 3, "Medium", 1, 3),
    "Energy Rifle": w("Ranged: Heavy", 9, 3, "Long", 4, 4),
    "Heavy Energy Rifle": w("Gunnery", 10, 3, "Long", 6, 4, [("Cumbersome", 5)]),
    "Missile Launcher": w("Gunnery", 0, 0, "Extreme", 0, 0, special="Uses the ammo's profile."),
    "Missile": w("Gunnery", 20, 2, "Extreme", 7, 4, [("Blast", 10), ("Breach", 1), ("Cumbersome", 3), ("Guided", 3), ("Prepare", 1), ("Limited Ammo", 1)]),
    "Micro-rocket": w("Gunnery", 0, 0, "Short", 0, 0, special="No profile in the Crafting Guide; uses the launcher's ammo profile."),
    "Grenade": w("Ranged: Light", 8, 4, "Short", 1, 0, [("Blast", 6), ("Limited Ammo", 1)]),
    "Mine": w("Mechanics", 12, 3, "Engaged", 3, 0, [("Blast", 4), ("Limited Ammo", 1)]),
    # Bombs: range is the blast radius; extra charges add damage.
    "Baradium": w("Mechanics", 3, 0, "Long", 2, 0, special="Each additional charge: +1 damage."),
    "Detonite": w("Mechanics", 15, 0, "Short", 2, 0, special="Each additional charge: +10 damage."),
    "Flex-5 Detonite Tape": w("Mechanics", 5, 0, "Short", 1, 0, special="Each additional charge: +2 damage."),
    "Fuel-Air Bomb": w("Mechanics", 9, 0, "Medium", 3, 0, [("Concussive", 1), ("Knockdown", 1)], "Each additional charge: +10 damage."),
    "Plasma Charge": w("Mechanics", 6, 0, "Medium", 2, 0, [("Burn", 1)], "Each additional charge: +6 damage."),
    "Proton Grenade": w("Ranged: Light", 10, 0, "Short", 1, 0, special="Additional damage varies."),
    "Shaped Charge": w("Mechanics", 15, 0, "Engaged", 2, 0, [("Breach", 1), ("Vicious", 1)], "Each additional charge: +5 damage."),
    "Simple Tool": g(4, "Choose a General Skill. This tool allows the character to make checks with that skill. At the GM's discretion, it counts as the right tool for the job."),
    "Specialist Tool": g(8, "Choose a General Skill. Add automatic Success to checks with that skill."),
    "Precision Instrument": g(5, "Choose a General Skill. Remove 2 Setback from checks with that skill."),
    "Prosthetic Replacement": g(0, "Replaces the functionality of a lost limb or organ."),
    "Cybernetic Appendage": g(0, "Replaces an arm or leg and increases Brawn or Agility by 1 (only 1 arm and 1 leg can benefit)."),
    "Cybernetic Implant": g(0, "Choose one General Skill. The cybernetic provides one rank of that skill."),
}

# ---- Phase 4 profiles, transcribed from the Crafting Guide's Item Qualities tables ----
def hilt(enc, hp, qualities=(), hands=1, crystal=0, attach=1):
    # Damage 0 and no crit until a kyber crystal goes in. crystal: damage change when the crystal is installed.
    p = w("Lightsaber", 0, 0, "Engaged", enc, hp, qualities)
    p.update(hands=hands, crystal=crystal, attachCost=attach)
    return p

def chassis(actor, sil, br, ag, int_, cun, wil, pr, soak, wounds, strain=0, melee=0, ranged=0):
    return {"actorType": actor, "silhouette": sil, "soak": soak, "wounds": wounds, "strain": strain,
            "defMelee": melee, "defRanged": ranged,
            "characteristics": {"Brawn": br, "Agility": ag, "Intellect": int_, "Cunning": cun, "Willpower": wil, "Presence": pr}}

def directive(skills=None, choose=None, talents=()):
    # skills: fixed ranks; choose: [count, ranks, skill type] ("all" count = every skill of that type).
    return {"skills": skills or {}, "choose": choose, "talents": [list(t) for t in talents]}

def frame(sil, htt, alt, sensor, crew, enc, passengers, hp, speed, weapons=()):
    return {"silhouette": sil, "hullTrauma": htt, "maxAltitude": alt, "sensor": sensor, "crew": crew,
            "encumbrance": enc, "passengers": passengers, "hardpoints": hp, "maxSpeed": speed, "weapons": list(weapons)}

def engine(hp, speed, defense, sst, mods):
    f, p, s_, a_ = defense
    return {"hardpoints": hp, "speed": speed, "defense": {"fore": f, "port": p, "starboard": s_, "aft": a_},
            "sstPerSil": sst, "mods": [list(m) for m in mods]}

def hull(hp, armour, handling, mods, enc=0, passengers=0):
    return {"hardpoints": hp, "armour": armour, "handling": handling, "encumbrance": enc, "passengers": passengers,
            "mods": [list(m) for m in mods]}

# Vehicle mod options: [label, count]. The module turns each into an attachment mod (Mods can install them later).
SPEED1, SPEED2, SST, AFT, FORE = "Increase Speed by 1 (to Max of 6)", "Increase Speed by 2 (to Max of 6)", "Increase System Strain by Silhouette", "Increase Aft Defense by 1", "Increase Fore Defense by 1"
ARMOR, HANDLING, ENC, PASS, PASS1, HTT, MASSIVE = "Increase Armor by 1", "Increase Handling by 1", "Increase Encumbrance Capacity by Silhouette", "Increase Passenger Capacity by Silhouette", "Increase Passenger Capacity by 1", "Increase Hull Trauma Threshold by Silhouette", "Special Rule (Massive +1)"

PROFILES.update({
    "Standard Lightsaber Hilt": hilt(1, 5),
    "Precision Lightsaber Hilt": hilt(1, 3, [("Accurate", 1)], crystal=-1),
    "Defensive Lightsaber Hilt": hilt(1, 3, [("Defensive", 1)], crystal=-1),
    "Double-bladed Lightsaber Hilt": hilt(2, 4, [("Linked", 1), ("Unwieldy", 3)], hands=2, attach=2),
    "Pole Lightsaber Hilt": hilt(2, 4, [("Cumbersome", 3), ("Defensive", 1)], hands=2),
    "Monotask Chassis [minion]": chassis("minion", 0, 1, 1, 1, 1, 1, 1, 2, 3),
    "Labor Chassis [minion]": chassis("minion", 1, 3, 1, 2, 1, 1, 1, 4, 7),
    "Combat Chassis [minion]": chassis("minion", 1, 2, 2, 1, 1, 1, 1, 4, 4),
    "Specialist Chassis [rival]": chassis("rival", 1, 1, 1, 2, 2, 2, 2, 3, 11),
    "Advanced Combat Chassis [nemesis]": chassis("nemesis", 1, 4, 3, 3, 3, 1, 1, 7, 19, 10, 0, 1),
    "Labor Directives": directive(choose=[1, 2, "General"]),
    "Combat Directives": directive(choose=[3, 1, "Combat"], talents=[("Bodyguard", 1)]),
    "Translation Directives": directive({"Charm": 1}, [3, 1, "Knowledge"], [("Convincing Demeanor", 1), ("Kill with Kindness", 1)]),
    "Repair Directives": directive({"Computers": 1, "Mechanics": 2}, talents=[("Gearhead", 1), ("Solid Repairs", 1)]),
    "Navigation Directives (Space)": directive({"Astrogation": 2, "Computers": 1, "Piloting: Space": 1}, talents=[("Galaxy Mapper", 1), ("Technical Aptitude", 1)]),
    "Navigation Directives (Planetary)": directive({"Survival": 2, "Computers": 1, "Piloting: Planetary": 1}, talents=[("Planet Mapper", 1), ("Technical Aptitude", 1)]),
    "Healing Directives": directive({"Knowledge: Xenology": 1, "Medicine": 2}, talents=[("Bacta Specialist", 1), ("Surgeon", 1)]),
    "Slicing Directives": directive({"Computers": 2, "Skulduggery": 1}, talents=[("Bypass Security", 1), ("Codebreaker", 1), ("Defensive Slicing", 1)]),
    "Command and Control Directives": directive({"Computers": 2}, ["all", 2, "Knowledge"], [("Know-It-All", 1), ("Thorough Assessment", 1)]),
    "Elimination Directives": directive({"Cool": 2, "Knowledge: Xenology": 1, "Mechanics": 1, "Stealth": 2}, [3, 4, "Combat"], [("Adversary", 2), ("Lethal Blows", 3)]),
    "Speederbike": frame(2, 3, "15 m", "Close", "1 pilot", 1, 0, 6, 5),
    "Landspeeder": frame(2, 6, "20 m", "Close", "1 pilot", 5, 2, 8, 5),
    "Airspeeder": frame(2, 5, "100 km", "Close", "1 pilot", 5, 2, 8, 5),
    "Walker": frame(3, 15, "", "Close", "1 pilot", 2, 0, 9, 6),
    "Starfighter": frame(3, 8, "", "Close", "1 pilot", 2, 0, 7, 6),
    # Custom frame with stock weapons (Crafting Guide); encumbrance 27 is less 5 per passenger.
    "Corellian Cargo Shuttle": frame(3, 10, "", "Close", "1 pilot, 1 crew", 27, 5, 11, 5, ["Twin Light Laser Cannon", "Light Laser Cannon"]),
    "Freighter": frame(4, 35, "", "Close", "1 pilot", 100, 4, 10, 4),
    "Shuttle": frame(4, 25, "", "Short", "1 pilot", 50, 10, 10, 4),
    "Corvette": frame(5, 45, "", "Medium", "100 crew", 500, 200, 12, 3),
    "Frigate": frame(6, 80, "", "Long", "500 crew", 1000, 250, 15, 3),
    "Heavy Cruiser": frame(7, 95, "", "Long", "2,000 crew", 5000, 200, 16, 3),
    "Destroyer": frame(8, 125, "", "Long", "30,000 crew", 10000, 5000, 17, 2),
    "Space Station": frame(8, 150, "", "Long", "60,000+ crew", 100000, 40000, 50, 0),
    "Single Ion Coil": engine(2, 1, (0, 0, 0, 0), 3, [(SPEED1, 3), (SST, 3)]),
    "Electron Baffled Engine": engine(4, 2, (0, 0, 0, 2), 5, [(SPEED2, 2), (SST, 2), (AFT, 2)]),
    "Ion Turbine Engine": engine(3, 1, (1, 0, 0, 0), 10, [(SPEED1, 1), (SST, 5), (FORE, 2)]),
    "Fusial Thrust Engine": engine(3, 3, (1, 0, 0, 0), 4, [(SPEED1, 2), (AFT, 2)]),
    "High-performance Repulsor Cluster": engine(4, 4, (1, 1, 1, 1), 5, [(SPEED1, 1)]),
    "Ion Drive Array": engine(4, 4, (0, 0, 0, 0), 2, [(SPEED1, 2), (SST, 1), (FORE, 1), (AFT, 1)]),
    "Sleek Carapace": hull(2, 0, 2, [(ARMOR, 1), (AFT, 1), (HANDLING, 1)]),
    "Expanded-Capacity Holds": hull(4, 1, -2, [(ARMOR, 2), (ENC, 10), (PASS, 8)], enc=25, passengers=25),
    "Lightly Armored Hull": hull(3, 1, -1, [(ARMOR, 2), (ENC, 1), (PASS1, 2), (HANDLING, 1)]),
    "Deflective Plating": hull(4, 2, -2, [(ARMOR, 2), (FORE, 1), (HTT, 1)]),
    "Combat Plating": hull(5, 3, -3, [(ARMOR, 3), (MASSIVE, 1), (AFT, 1), (HTT, 2)]),
    "Equipment-scale Vehicle": g(0, "A jetpack, foot speeder, rocket or jump boots, or a repulsor pack. Drag the item it copies to keep its stats."),
})
# Assembly by frame silhouette (Crafting Guide: Assembling Vehicles and Starships): [min, max, team].
ASSEMBLY = {
    "Assembly of a Silhouette 0-1 Vehicle": (0, 1, ""), "Assembly of a Silhouette 2 Vehicle": (2, 2, ""),
    "Assembly of a Silhouette 3 Vehicle": (3, 3, ""), "Assembly of a Silhouette 4 Vehicle": (4, 4, "a team of 5 or more"),
    "Assembly of a Silhouette 5-6 Vehicle": (5, 6, "a team of 100 or more"), "Assembly of a Silhouette 7-9 Vehicle": (7, 9, "a team of 5,000 or more"),
}

# Code Crafting has no Notion table; this is the Crafting Guide's feature table (benefits only).
CODE_FEATURES = [
    ("Good Time Management", [{"advantage": 1}, {"triumph": 1}], "Reduce the amount of time to write the program by 1 hour, to a minimum of 1. (You may select this option more than once.)"),
    ("Lessons Learned", [{"advantage": 1}, {"triumph": 1}], "Your character adds a Boost die to the next check made to write a program."),
    ("Efficient Programming", [{"advantage": 2}, {"triumph": 1}], "Your character learns a few shortcuts and halves the material costs of writing the next similar program type (ice, icebreaker, etc)."),
    ("Resilient Code", [{"advantage": 2}, {"triumph": 1}], "If the program is limited to a single use (i.e. Faerie, Shiv, or Crowbar), the program can be used an additional time before it is destroyed."),
    ("Keyboard Shortcuts", [{"advantage": 3}, {"triumph": 1}], "Reduce the difficulty of future checks to write the same program by 1 (to a minimum of Simple)."),
    ("Simple Automations", [{"advantage": 3}, {"triumph": 1}], "The program can be triggered by spending 3 Advantage."),
    ("Vicious Code", [{"triumph": 1}], "Increase any Strain, Wounds, or damage steps inflicted by this program by 1."),
    ("Quick Access", [{"triumph": 1}], "The first time this program is activated per encounter, it may be done as an Incidental."),
    ("Black ICE", [{"triumph": 2}], "If an ICE program was made with this check, it is not visible to intruders until they attempt to access the sub-system it protects. Additionally, increase its Program Strength by 2."),
    ("ICE Pick", [{"triumph": 2}], "If an Icebreaker was made with this check, increase the Override Strength by 2."),
    ("Peak Programming", [{"triumph": 2}], "Increase the ability of the check made when using this program once."),
]

def rows(folder, prefix):
    return list(csv.DictReader(open(glob.glob(os.path.join(folder, prefix + "*_all.csv"))[0], encoding="utf-8-sig")))

def num(v):
    m = re.search(r"-?\d+", v or "")
    return int(m.group()) if m else 0

def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")

# Notion marks up/down variants with arrows, spaced inconsistently; give them words so their ids differ.
ARROWS = {("", "⮝"): "Larger", ("", "⮟"): "Smaller", ("C", "⮝"): "More Crew", ("C", "⮟"): "Fewer Crew",
          ("P", "⮝"): "More Passengers", ("P", "⮟"): "Fewer Passengers"}

def base_name(name):
    # strip the maker's-mark tag and the cost marker Notion appends (superscripts, circled digits, ⊖)
    name = re.sub(r"\s*\(MM\)\s*$", "", name)
    name = re.sub(r"\(\s*([CP]?)\s*([⮝⮟])\s*\)", lambda m: "(" + ARROWS[(m.group(1), m.group(2))] + ")", name)
    name = re.sub(r"Integrated improvement", "Integrated Improvement", name)
    return re.sub(r"\s*[^\sA-Za-z0-9()'&:-]+$", "", name).strip()

QUALITY_NAMES = {"Deflection": "Deflection", "Deflective": "Deflection"}

C = "flags.swffg-crafting.component.stats."  # vehicle components keep their stats in item flags until Assembly
D = "flags.swffg-crafting.droid.stats."      # droid chassis stats before the actor is made

def cadd(key, value, **kw):
    return dict({"op": "add", "path": C + key, "value": value}, **kw)

def dadd(key, value, **kw):
    return dict({"op": "add", "path": D + key, "value": value}, **kw)

DEFENSE_ALL = [cadd(f"defense.{z}", 1) for z in ("fore", "port", "starboard", "aft")]
# Per-table automation for Phase 4 names (some names, such as Extra Hard Point, mean different things per table).
TABLE_OPS = {
    "lightsaber": {
        "crossguard": [{"op": "quality", "name": "Defensive", "rank": 1, "add": 1}],
        "energy bleed": [{"op": "quality", "name": "Stun", "rank": 2, "add": 2}],
        "counterweight": [{"op": "add", "path": "system.encumbrance.value", "value": 2}, {"op": "swapQuality", "from": "Unwieldy", "to": "Cumbersome", "add": 1}],
        "delicate balance": [{"op": "swapQuality", "from": "Cumbersome", "to": "Unwieldy", "add": 0}],
        "personalized inlay": [{"op": "flag", "key": "inlay", "value": -1}],
        "personalized design": [{"op": "flag", "key": "personalized", "value": 1}],
    },
    "chassis": {
        "reinforced chassis": [dadd("wounds", 1)],
        "deflective carapace": [dadd("defMelee", 1, max=2)],
        "narrow profile": [dadd("defRanged", 1, max=2)],
        "armor plating": [dadd("soak", 1)],
        "unusual size (larger)": [dadd("silhouette", 1)],
        "unusual size (smaller)": [dadd("silhouette", -1, min=0)],
        "unobtrusive": [{"op": "talent", "name": "Indistinguishable", "rank": 1}],
        "doppelganger": [{"op": "duplicate"}],
        "chassis schematic": [{"op": "schematic"}],
    },
    "directive": {
        "broad utility": [{"op": "skill", "choose": "General", "rank": 1, "new": True}],
        "defensive programming": [{"op": "skill", "choose": "Combat", "rank": 1, "new": True}],
        "adaptive programming": [{"op": "skill", "choose": "droid", "add": 1}],
        "personalized training": [{"op": "talent", "choose": "crafter"}],
        "positive quirk": [{"op": "quirk"}],
        "random positive quirk": [{"op": "quirk"}],
        "program pattern": [{"op": "schematic"}],
    },
    "frame": {
        "larger scope": [cadd("silhouette", 1)],
        "elegant design": [cadd("silhouette", -1, min=0)],
        "extra hard point": [cadd("hardpoints", 1)],
        "reinforced construction": [cadd("hullTrauma", 1)],
        "too big to hurt": [cadd("massive", 1)],
        "integrated improvement (more passengers)": [{"op": "scale", "path": C + "passengers", "factor": 1.5}],
        "integrated improvement (fewer passengers)": [{"op": "scale", "path": C + "passengers", "factor": 0.5}],
        "modifiable": [cadd("modifiable", 1)],
    },
    "engine": {
        "enhanced output": [cadd("speed", 1, max=6)],
        "fine-tuned circuits": [cadd("sstBonus", 1)],
        "enhanced power to deflectors": DEFENSE_ALL,
    },
    "hull": {
        "extra hard point": [cadd("hardpoints", 1)],
        "integrated system": [cadd("hardpoints", 1)],
        "layered plating": [cadd("armour", 1)],
        "maneuvering fins": [cadd("handling", 1, max=3)],
        "cargo pods": [cadd("cargoPods", 1)],
        "too tough to hurt": [cadd("massive", 1)],
    },
    "assembly": {
        "under budget": [{"op": "refund", "percent": 25}],
        "ahead of schedule": [{"op": "hoursPct", "value": -25}],
        "assembly plans": [{"op": "schematic"}],
    },
    # Equipment-scale vehicles are gear: only encumbrance is an item stat; the rest is written on the item.
    "eqvehicle": {"extra hard point": [], "enhanced output": [], "fine-tuned circuits": [], "reinforced construction": []},
}

def apply_ops(name, desc, table=""):
    """Automation for a feature, read from its name and rules text. Anything not matched is note-only."""
    n = name.lower()
    if n in TABLE_OPS.get(table, {}):
        return TABLE_OPS[table][n]
    m = re.match(r"(superior hardware|archival functions) \((.+)\)$", n)
    if m and table == "chassis":
        return [dadd("characteristics." + name[name.index("(") + 1:-1], 1, max=6)]
    if m and table == "directive":
        return [{"op": "skill", "skill": "Knowledge: " + name[name.index("(") + 1:-1], "rank": 1, "new": True}]
    stat = {
        "destructive": [{"op": "add", "stat": "damage", "value": 1}],
        "two-handed": [{"op": "add", "stat": "damage", "value": 1}, {"op": "add", "path": "system.encumbrance.value", "value": 2}],
        "lethal": [{"op": "add", "path": "system.crit.value", "value": -1, "min": 1}],
        "lightweight": [{"op": "add", "path": "system.encumbrance.value", "value": -1, "min": 1}],
        "customizable": [{"op": "add", "path": "system.hardpoints.value", "value": 1}],
        "extra hard point": [{"op": "add", "path": "system.hardpoints.value", "value": 1}],
        "integral attachment": [{"op": "add", "path": "system.hardpoints.value", "value": 1}],
        "extra soak": [{"op": "add", "path": "system.soak.value", "value": 1}],
        "extra melee defense": [{"op": "attr", "mod": "Defence-Melee", "modtype": "Stat", "value": 1}],
        "extra ranged defense": [{"op": "attr", "mod": "Defence-Ranged", "modtype": "Stat", "value": 1}],
        "increased range": [{"op": "range", "steps": 1, "max": "Extreme"}],
        "stun setting": [{"op": "quality", "name": "Stun Setting", "rank": 1, "add": 0}],
        "good time management": [{"op": "hours", "value": -1}],
        "duplicate": [{"op": "duplicate"}],
        "schematic": [{"op": "schematic"}],
        "efficient construction": [{"op": "refund", "percent": 50}],
        "reduce to essentials": [{"op": "refund", "credits": 25}],
        "acquire special quality": [{"op": "learn"}],
    }
    if n in stat:
        return stat[n]
    m = re.match(r"(.+) quality$", n)
    if m and name != "Limited Ammo Quality" and not n.startswith("special quality"):
        q = name[: -len(" Quality")]
        q = QUALITY_NAMES.get(q, q)
        first = re.search(r"gains the [\w -]+? (\d+) quality", desc)
        inc = re.search(r"by (\d+)", desc)
        cap = re.search(r"maximum of (\d+)", desc)
        op = {"op": "quality", "name": q, "rank": int(first.group(1)) if first else 1, "add": int(inc.group(1)) if inc else 0}
        if cap:
            op["max"] = int(cap.group(1))
        return [op]
    return []

def feature(name, desc, side="positive", table=""):
    f = {"id": slug(name), "name": name, "side": side, "costs": [],
         "once": bool(re.search(r"only (be selected |be purchased |be chosen )?once|selected only once|only on|once per item", desc)),
         "apply": apply_ops(name, desc, table), "text": desc}
    if table == "directive" and name == "Adaptive Programming":
        f["notMinion"] = True  # Crafting Guide: can't be applied to minion droids
    if table == "hull" and name == "Layered Plating":
        f["maxSilhouette"] = True  # up to the vehicle's silhouette
    if table == "directive" and "quirk" in name.lower():
        f["once"] = True
    if name.startswith(("Unusual Size", "Integrated Improvement")):
        f["group"] = slug(name.split(" (")[0])  # one choice of the variants (Crafting Guide: selected only once)
    cap = re.search(r"maximum of (\d+) additional", desc)
    if cap:
        f["max"] = int(cap.group(1))
    dice = re.search(r"maximum of (■+)", desc)
    if dice:
        f["max"] = len(dice.group(1))  # one die per purchase (Unobtrusive, Compact)
    return f

def features(folder, notion_type):
    merged = {}
    table = FEATURE_TYPES[notion_type]
    for r in rows(folder, "Crafting Benefits"):
        if r["Type"] != notion_type or r["Benefit/Drawback"] != "Benefit":
            continue
        if base_name(r["Benefit Name"]) in NOT_SPENT:
            continue
        cost = {k: num(r[col]) for k, col in [("advantage", "Advantage Cost"), ("triumph", "Triumph Cost"), ("light", "Light Pip Cost")] if num(r[col])}
        if not cost:
            continue  # zero-cost rows are second purchases from talents (Mechu-Deru), not table rows
        name = base_name(r["Benefit Name"])
        desc = re.sub(r"\s{2,}", " ", r["Description"]).strip()
        if name == "Acquire Special Quality":
            desc = desc or ACQUIRE_TEXT
        f = merged.setdefault(name, feature(name, desc, table=table))
        if name == "Acquire Special Quality":
            f["once"] = True
        sq = re.match(r"Special Quality \((.+)\)$", name)
        if sq:
            # Shown only to crafters who know the quality (spec: Phase 3 decisions, special qualities).
            f.update(once=True, special=sq.group(1), apply=[{"op": "special", "name": sq.group(1)}])
        if cost not in f["costs"]:
            f["costs"].append(cost)
    return finish(merged.values())

def finish(fs):
    for f in fs:
        f["costs"].sort(key=lambda c: (c.get("triumph", 0), sum(c.values())))
    return sorted(fs, key=lambda f: f["name"])

def code_features():
    out = []
    for name, costs, desc in CODE_FEATURES:
        f = feature(name, desc)
        f["costs"] = costs
        out.append(f)
    return finish(out)

def templates(folder):
    out = []
    for r in rows(folder, "Templates"):
        name = r["Template Name"].strip()
        if r["Type"] not in CATEGORY or name in SKIP:
            continue
        category, item_type, table = CATEGORY[r["Type"]]
        t = {
            "id": slug(name), "name": name, "category": category,
            "parts": num(r["Base Parts"]), "rarity": num(r["Base Rarity"]),
            "skills": [r["Primary"].strip()] + ([r["Secondary"].strip()] if re.match(r"\w", r["Secondary"] or "") else []),
            "difficulty": num(r["Check Difficulty Base"]), "hours": num(r["Base Hours"]),
            "itemType": item_type, "featureTable": table,
        }
        if category in NEEDS_ITEM:
            t["needsItem"] = True
            t["hardpoints"] = t["difficulty"]  # equipment attachments: difficulty and hours = hard points required
            if re.match(r"Attachment V\d", name):
                # Vehicle attachments (V1-V4): difficulty = hard points, 8 hours per hard point, materials = price.
                t.update(itemType="shipattachment", formula="vattach")
        elif category == "assembly":
            lo, hi, team = ASSEMBLY[name]
            t["profile"] = {"silMin": lo, "silMax": hi, "team": team}
        else:
            t["profile"] = PROFILES[name]
        if category == "hull":
            t["perSilhouette"] = True  # price and time are per silhouette of the vehicle
        if category == "directive":
            t["minHours"] = t["difficulty"]  # Crafting Guide: at least as many hours as the base difficulty
        out.append(t)
    # Code Crafting: check, time and cost come from the program's rarity and price (Crafting Guide).
    out.append({"id": "program", "name": "Program", "category": "code", "parts": 0, "rarity": 0, "skills": ["Computers"],
                "difficulty": 0, "hours": 0, "itemType": "gear", "featureTable": "code", "needsItem": True, "formula": "code"})
    order = ["armor", "melee", "ranged", "ordnance", "gadget", "cybernetic", "attachment", "code", "lightsaber",
             "chassis", "directive", "frame", "engine", "hull", "assembly", "eqvehicle"]
    return sorted(out, key=lambda t: (order.index(t["category"]), t["difficulty"], t["name"]))

def catalogue(folder, ids):
    """E&A Catalogue item name (lower case) -> template id, or null for items the catalogue marks Noncraftable."""
    out = {}
    for r in rows(folder, "E&A Catalogue"):
        tname = re.sub(r"\s*\(https?://[^)]*\)", "", r["Template"]).strip()
        item = r["Source Item"].strip().lower()
        if not item or not tname:
            continue
        if tname == "Noncraftable Item":
            out[item] = None
        elif slug(tname) in ids:
            out[item] = slug(tname)
    return dict(sorted(out.items()))

def dump(name, data):
    json.dump(data, open(os.path.join(ROOT, name), "w", encoding="utf-8"), indent=2, ensure_ascii=False)
    print(name, len(data))

if __name__ == "__main__":
    folder = sys.argv[1]
    os.makedirs(ROOT, exist_ok=True)
    ts = templates(folder)
    dump("templates.json", ts)
    for notion_type, table in FEATURE_TYPES.items():
        dump(f"features-{table}.json", features(folder, notion_type))
    dump("features-code.json", code_features())
    dump("catalogue.json", catalogue(folder, {t["id"] for t in ts}))
