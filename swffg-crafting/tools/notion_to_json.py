"""Builds data/*.json from the Notion export (SW Crafting DBs). Run: python tools/notion_to_json.py "<export folder>"

Phase 1 converts the Energy Pistol template and the Ranged Weapon feature table only.
Feature rows that repeat at different prices (Lethal for 4 Advantage or 1 Triumph) merge into one feature with alternate costs.
"""
import csv, glob, json, os, re, sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data")
TEMPLATES = ["Energy Pistol"]
FEATURE_TYPES = {"Ranged Weapon": "ranged"}
RANGES = ["Engaged", "Short", "Medium", "Long", "Extreme"]

# Base weapon profile isn't in the Templates table; these come from the spec's Energy Pistol example.
PROFILES = {"Energy Pistol": {"skill": "Ranged: Light", "damage": 6, "crit": 3, "range": "Medium"}}
CATEGORY = {"Ranged": "ranged"}
ITEM_TYPE = {"Ranged": "weapon"}

def rows(folder, prefix):
    return list(csv.DictReader(open(glob.glob(os.path.join(folder, prefix + "*_all.csv"))[0], encoding="utf-8-sig")))

def num(v):
    m = re.search(r"-?\d+", v or "")
    return int(m.group()) if m else 0

def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")

def base_name(name):
    # strip the cost marker Notion appends (superscripts, circled digits, ⊖)
    return re.sub(r"\s*[^\sA-Za-z0-9()'&:-]+$", "", name).strip()

def apply_ops(name, desc):
    """Automation for a feature, read from its name and rules text. Anything not matched is note-only."""
    n = name.lower()
    stat = {
        "destructive": [{"op": "add", "path": "system.damage.value", "value": 1}],
        "lethal": [{"op": "add", "path": "system.crit.value", "value": -1, "min": 1}],
        "lightweight": [{"op": "add", "path": "system.encumbrance.value", "value": -1, "min": 1}],
        "heavy": [{"op": "add", "path": "system.encumbrance.value", "value": 1}],
        "customizable": [{"op": "add", "path": "system.hardpoints.value", "value": 1}],
        "integral attachment": [{"op": "add", "path": "system.hardpoints.value", "value": 1}],
        "increased range": [{"op": "range", "steps": 1, "max": "Extreme"}],
        "stun setting": [{"op": "quality", "name": "Stun Setting", "rank": 1, "add": 0}],
    }
    if n in stat:
        return stat[n]
    m = re.match(r"(.+) quality$", n)
    if m and name != "Limited Ammo Quality":
        q = name[: -len(" Quality")]
        first = re.search(r"gains the [\w -]+? (\d+) quality", desc)
        inc = re.search(r"by (\d+)", desc)
        cap = re.search(r"maximum of (\d+)", desc)
        op = {"op": "quality", "name": q, "rank": int(first.group(1)) if first else 1, "add": int(inc.group(1)) if inc else 0}
        if cap:
            op["max"] = int(cap.group(1))
        return [op]
    return []

def features(folder, notion_type):
    merged = {}
    for r in rows(folder, "Crafting Benefits"):
        if r["Type"] != notion_type:
            continue
        cost = {k: num(r[col]) for k, col in [("advantage", "Advantage Cost"), ("triumph", "Triumph Cost"), ("threat", "Threat Cost"), ("despair", "Despair Cost"), ("light", "Light Pip Cost")] if num(r[col])}
        if not cost:
            continue  # zero-cost rows are second purchases from talents (Mechu-Deru), not table rows
        name = base_name(r["Benefit Name"])
        desc = r["Description"].strip()
        f = merged.setdefault(name, {
            "id": slug(name), "name": name,
            "side": "negative" if r["Benefit/Drawback"] == "Drawback" else "positive",
            "costs": [], "once": "only once" in desc or "only on" in desc,
            "apply": apply_ops(name, desc), "text": desc,
        })
        if cost not in f["costs"]:
            f["costs"].append(cost)
    for f in merged.values():
        f["costs"].sort(key=lambda c: (c.get("triumph", 0) + c.get("despair", 0), sum(c.values())))
    return sorted(merged.values(), key=lambda f: (f["side"] != "positive", f["name"]))

def templates(folder):
    out = []
    for r in rows(folder, "Templates"):
        name = r["Template Name"]
        if name not in TEMPLATES:
            continue
        out.append({
            "id": slug(name), "name": name, "category": CATEGORY[r["Type"]],
            "parts": num(r["Base Parts"]), "rarity": num(r["Base Rarity"]),
            "skills": [r["Primary"]] + ([r["Secondary"]] if r["Secondary"] not in ("", "—") else []),
            "difficulty": num(r["Check Difficulty Base"]), "hours": num(r["Base Hours"]),
            "itemType": ITEM_TYPE[r["Type"]], "featureTable": "ranged",
            "profile": {**PROFILES[name], "encumbrance": num(r["Enc"]), "hardpoints": num(r["Hard Point Base"])},
        })
    return out

if __name__ == "__main__":
    folder = sys.argv[1]
    os.makedirs(ROOT, exist_ok=True)
    json.dump(templates(folder), open(os.path.join(ROOT, "templates.json"), "w", encoding="utf-8"), indent=2, ensure_ascii=False)
    for notion_type, table in FEATURE_TYPES.items():
        data = features(folder, notion_type)
        json.dump(data, open(os.path.join(ROOT, f"features-{table}.json"), "w", encoding="utf-8"), indent=2, ensure_ascii=False)
        print(table, len(data), "features")
