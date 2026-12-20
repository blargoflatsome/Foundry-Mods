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
}
# Notion Crafting Benefits Type -> feature table
FEATURE_TYPES = {
    "Armor": "armor", "Brawl & Melee Weapon": "melee", "Ranged Weapon": "ranged", "Ordnance (Ranged)": "ordnance",
    "Gadget": "gadget", "Cybernetic": "cybernetic", "General": "general",
}
# No check in Notion (Holocron, Noncraftable, Unique) or a Phase 4 vehicle attachment.
SKIP = {"Holocron", "Noncraftable Item", "Unique Item", "Attachment V1", "Attachment V2", "Attachment V3", "Attachment V4"}
ACQUIRE_TEXT = ("Learn the special quality of the item you are crafting from. You can then add it to later crafts with "
                "the matching Special Quality feature. Special qualities can't be shared or sold.")
# Crafting Guide: price is the attachment's own, so these are crafted from a dragged attachment item.
NEEDS_ITEM = {"attachment", "code"}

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

def base_name(name):
    # strip the maker's-mark tag and the cost marker Notion appends (superscripts, circled digits, ⊖)
    name = re.sub(r"\s*\(MM\)\s*$", "", name)
    return re.sub(r"\s*[^\sA-Za-z0-9()'&:-]+$", "", name).strip()

QUALITY_NAMES = {"Deflection": "Deflection", "Deflective": "Deflection"}

def apply_ops(name, desc):
    """Automation for a feature, read from its name and rules text. Anything not matched is note-only."""
    n = name.lower()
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

def feature(name, desc, side="positive"):
    f = {"id": slug(name), "name": name, "side": side, "costs": [],
         "once": bool(re.search(r"only (be selected |be purchased )?once|selected only once|only on", desc)),
         "apply": apply_ops(name, desc), "text": desc}
    cap = re.search(r"maximum of (\d+) additional", desc)
    if cap:
        f["max"] = int(cap.group(1))
    return f

def features(folder, notion_type):
    merged = {}
    for r in rows(folder, "Crafting Benefits"):
        if r["Type"] != notion_type or r["Benefit/Drawback"] != "Benefit":
            continue
        cost = {k: num(r[col]) for k, col in [("advantage", "Advantage Cost"), ("triumph", "Triumph Cost"), ("light", "Light Pip Cost")] if num(r[col])}
        if not cost:
            continue  # zero-cost rows are second purchases from talents (Mechu-Deru), not table rows
        name = base_name(r["Benefit Name"])
        desc = re.sub(r"\s{2,}", " ", r["Description"]).strip()
        if name == "Acquire Special Quality":
            desc = desc or ACQUIRE_TEXT
        f = merged.setdefault(name, feature(name, desc))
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
        else:
            t["profile"] = PROFILES[name]
        out.append(t)
    # Code Crafting: check, time and cost come from the program's rarity and price (Crafting Guide).
    out.append({"id": "program", "name": "Program", "category": "code", "parts": 0, "rarity": 0, "skills": ["Computers"],
                "difficulty": 0, "hours": 0, "itemType": "gear", "featureTable": "code", "needsItem": True, "formula": "code"})
    order = ["armor", "melee", "ranged", "ordnance", "gadget", "cybernetic", "attachment", "code"]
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
