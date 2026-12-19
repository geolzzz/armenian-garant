"""Step 18: changes of the codes explained in plain words.

    NVIDIA_API_KEY=... LLM_MODEL=... python3 -m scripts.changes.classify \\
        [--since 2026-06-05] [--fetch] [--no-ai] [--workers 2] [--act 233594]

For every edition of the Labour, Tax and Civil Codes that took effect since --since (default: six
months before the data date) the edition is compared with the one before it, unit by unit (a part,
a part's lead-in or a point; scripts/changes/editions.py), and the changed units of one article
make one change. Each unit is classified:
  - technical: the texts are equal after normalising spaces, punctuation and quotes, or differ
    only in references to numbered articles, parts and points; a unit that moved to another
    number with the same text; decided by rules, no model;
  - new / repealed: the unit appears, or disappears or reads "lost force";
  - otherwise the model decides between technical and substantive.
A change whose units are all technical gets one line and no card. Any other change gets a card
in three languages (data/changes/explained/{edition}-art{N}.json):
  was -> became (the unit texts, verbatim from the editions: the interface highlights the
  difference), what changed (1-3 sentences), who it concerns with an importance for each
  profile, what to do, the date, the changing act and its transitional provisions (quotes
  checked against the changing act, fetched from arlis.am with --fetch).
Checks of a card: every number of the explanation is in the texts it was given; each language is
the right one; a reviewer model judges every statement against the old and new texts
(fix-review-01, A2). A card that fails twice keeps only was -> became (status "needs_fix").
Cards important ("high") for any profile go to the lawyer's queue; until reviewed the interface
marks them "Материал редакции · ИИ · не проверено".

Writes data/changes/explained/*.json and the public set public/data/explained/ (index.json with
the feed fields, {id}.json with the full card).
"""

from __future__ import annotations

import argparse
import difflib
import json
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from scripts.changes.editions import ACTS, articles, decode, edition_rows, units, valid_from
from scripts.common.lang import rule, wrong_fields
from scripts.faq.verify import normalize, quote_matches, repair_quote

REPO = Path(__file__).resolve().parents[2]
OUT = REPO / "data" / "changes" / "explained"
PUBLIC = REPO / "public" / "data" / "explained"
PROCESSED = REPO / "data" / "processed" / "acts"
CODES = {227661: "labour", 230455: "tax", 233594: "civil"}

PROFILES = ["employers", "employees", "sole_proprietors", "companies", "accountants",
            "foreigners", "landlords", "tenants", "individuals", "consumers", "banks"]
IMPORTANCE = ("high", "medium", "low")
MAX_UNIT = 2500
MAX_TRANSITIONAL = 4000
NUM = re.compile(r"\d+(?:[.,]\d+)*")

# --- rules -----------------------------------------------------------------------------------

PUNCT = re.compile(r"[\s\"'«»“”„`´’‘.,;:()\[\]\-–—՝՛՜՞։/]+")
REF = re.compile(
    r"\d+(?:\.\d+)*(?:\s*-?\s*(?:ին|րդ|ում|ի|ով|ից))?\s*"
    r"(?:հոդված|մաս|կետ|ենթակետ|գլուխ|բաժին|պարբերություն|նախադասություն)\w*", re.I)
LIST_MARK = re.compile(r"(?:(?<=\s)|^)(?:\d+(?:\.\d+)*|[ա-ֆ])\)")
# Editorial notes inside the text: "(21.06.18 ՀՕ-338-Ն օրենքն ուժի մեջ է մտնում …)"
NOTE = re.compile(r"\([^()]*(?:ՀՕ|ՀՀԿ|ՍԴՈ)-\d+[^()]*\)")
REPEALED = re.compile(r"ուժը\s+կորցր(?:ել|ած)", re.I)


LOOKALIKE = re.compile(r"u(?=[\u0531-\u0587])|(?<=[\u0531-\u0587])u|o(?=[\u0531-\u0587])|(?<=[\u0531-\u0587])o")


def fmt_key(s: str) -> str:
    """Spacing, punctuation, quotes and Latin look-alikes inside Armenian words (u for ս, o for օ)
    are not changes (as normalizeToken in lib/diff.ts)."""
    s = LOOKALIKE.sub(lambda m: "ս" if m.group(0) == "u" else "օ", s or "")
    return PUNCT.sub("", s.lower())


def ref_key(s: str) -> str:
    return fmt_key(LIST_MARK.sub(" ", REF.sub(" ", s or "")))


def is_repealed_text(s: str) -> bool:
    return bool(REPEALED.search(s or "")) and len(s) < 200


def rule_class(old: str | None, new: str | None) -> str | None:
    """'technical', 'new', 'repealed', or None (the model decides)."""
    if fmt_key(NOTE.sub(" ", old or "")) == fmt_key(NOTE.sub(" ", new or "")):
        return "technical"  # no text on either side but editorial notes (or nothing at all)
    if old is None or (not old.strip() and new):
        return "new"
    if new is None or is_repealed_text(new) and not is_repealed_text(old):
        return "repealed"
    if fmt_key(old) == fmt_key(new):
        return "technical"
    if ref_key(old) == ref_key(new):
        return "technical"
    if fmt_key(NOTE.sub(" ", old)) == fmt_key(NOTE.sub(" ", new)):
        return "technical"  # only an editorial note was added or changed
    return None


# --- collecting the changes ------------------------------------------------------------------


def changing_acts(act_id: int) -> dict[int, list[dict]]:
    """Edition id -> the changing acts it consolidates (from the act card's list)."""
    act = json.loads((ACTS / f"{act_id}.json").read_text("utf-8"))
    out: dict[int, list[dict]] = {}
    for e in act.get("editions") or []:
        if e.get("consolidated_id"):
            out.setdefault(e["consolidated_id"], []).append(
                {"id": e.get("changing_act_id"), "label": e.get("changing_act"), "date": e.get("date")})
    return out


def collect(act_id: int, since: str) -> list[dict]:
    act = json.loads((ACTS / f"{act_id}.json").read_text("utf-8"))
    rows = edition_rows(act_id)
    by_edition = changing_acts(act_id)
    changes = []
    for i, row in enumerate(rows):
        if i == 0 or valid_from(row) < since:
            continue
        prev = rows[i - 1]
        old, new = units(decode(act_id, prev["id"])), units(decode(act_id, row["id"]))
        changed = [k for k in old.keys() | new.keys()
                   if (old.get(k) or {}).get("text") != (new.get(k) or {}).get("text")]
        # a unit that moved to another number with the same text is a renumbering
        gone = {fmt_key(old[k]["text"]): k for k in changed if k not in new and old[k]["text"].strip()}
        moved = {}
        for k in changed:
            if k not in old and new[k]["text"].strip() and fmt_key(new[k]["text"]) in gone:
                moved[k] = gone.pop(fmt_key(new[k]["text"]))
        moved_from = set(moved.values())
        acts_ = by_edition.get(row["id"]) or (
            [{"id": row.get("changing_act_id"), "label": row.get("changing_act"), "date": row.get("date")}]
            if row.get("changing_act") else [])
        groups: dict[str, list[dict]] = {}
        for k in sorted(changed, key=sort_key):
            o, n = old.get(k), new.get(k)
            if k in moved_from:
                continue
            if k in moved:
                o = old[moved[k]]
                cls, src = "technical", moved[k]
            else:
                cls, src = rule_class(o and o["text"], n and n["text"]), k
            art = (n or o)["article"]
            groups.setdefault(art, []).append({
                "key": k,
                "change": "new" if o is None else "repealed" if n is None or cls == "repealed" else "amended",
                "rule": cls,
                "old": {"address": f"{prev['id']}:{src}", "text": o["text"]} if o else None,
                "new": {"address": f"{row['id']}:{k}", "text": n["text"]} if n else None,
                "title": (n or o)["title"],
            })
        for art, us in groups.items():
            changes.append({
                "id": f"{row['id']}-art{art}",
                "base_id": act["base_id"], "act_id": act_id, "code": CODES.get(act_id),
                "act_title": act["title"], "edition_id": row["id"], "old_edition_id": prev["id"],
                "date": valid_from(row), "changing_acts": acts_,
                "article": art, "article_title": us[0]["title"], "units": us,
            })
    return changes


def sort_key(k: str):
    return [float(x) if re.fullmatch(r"\d+(\.\d+)?", x) else 1e9 for x in re.findall(r"[\d.]+|[ա-ֆ]", k)]


# --- transitional provisions -----------------------------------------------------------------

TRANS = re.compile(r"անցումային|եզրափակիչ|ուժի\s+մեջ\s+(?:է|են)\s+մտնում|ուժի\s+մեջ\s+մտնել", re.I)
SIGNATURE = re.compile(r"\s*Հանրապետության\s+նախագահ.*$", re.S)


def load_changing_act(cid: int | None, client=None) -> dict | None:
    if not cid:
        return None
    p = PROCESSED / f"{cid}.json"
    if p.exists():
        return json.loads(p.read_text("utf-8"))
    if client is None:
        return None
    sys.path.insert(0, str(REPO / "scripts"))
    from arlis.fetch_updates import BASE, fetch_and_store
    return fetch_and_store(client, f"{BASE}/hy/acts/{cid}")


def changing_article_texts(act: dict) -> dict[str, str]:
    """'art13' -> the article's text. Articles of an amending law have no titles: the parser puts
    the first sentence in the title field, so title and parts are joined; the signature block
    after the last article is cut off."""
    out = {}
    for a in articles(act.get("structure") or []):
        bits = [a.get("title") or ""] + [p.get("text") or "" for p in a.get("parts") or []]
        bits += [pt.get("text") or "" for p in a.get("parts") or [] for pt in p.get("points") or []]
        text = SIGNATURE.sub("", " ".join(b.strip() for b in bits if b.strip())).strip()
        out[f"art{a['number']}"] = text
    return out


def transitional(change: dict, client=None) -> list[dict]:
    """Articles of the changing acts on entry into force and transition: [{address, text, act}]."""
    out = []
    for ca in change["changing_acts"]:
        act = load_changing_act(ca.get("id"), client)
        if not act:
            continue
        for key, text in changing_article_texts(act).items():
            # a provision on entry into force or transition, not an amendment of the code itself
            if TRANS.search(text) and not re.match(r"\s*(?:\d{4}\s+թվականի.*)?Օրենսգրք", text):
                out.append({"address": f"{act['arlis_id']}:{key}", "text": text[:2500], "act": ca.get("label")})
    total, kept = 0, []
    for t in out:
        if total + len(t["text"]) > MAX_TRANSITIONAL:
            break
        kept.append(t)
        total += len(t["text"])
    return kept


# --- the model -------------------------------------------------------------------------------

SYSTEM = """You explain changes of Armenian codes to lawyers, accountants and businesses, in plain words.

You get one article of a code, the changing act and its date, and the changed units of the article: for each unit [U1], [U2]… the old text and the new text (verbatim from the consolidated editions; "—" when the unit did not exist or was removed). You may also get the transitional and final provisions of the changing act, each with its address.

Reply with JSON only:
{
 "units": [{"u": "U1", "class": "technical|substantive", "why": "short, English"}],
 "technical_line": {"hy": "...", "ru": "...", "en": "..."},
 "what_changed": {"hy": "...", "ru": "...", "en": "..."},
 "who": [{"profile": "<id>", "importance": "high|medium|low"}],
 "by_profile": {"<id>": {"hy": "...", "ru": "...", "en": "..."}},
 "actions": [{"hy": "...", "ru": "...", "en": "..."}],
 "transitional": [{"address": "<address as given>", "quote": "<verbatim words of that provision>"}]
}

Classes:
- "technical": numbering, references to renumbered articles, editorial wording, a renamed body or term with the same meaning; nothing changes for anyone.
- "substantive": rights, duties, terms, deadlines, amounts, rates, conditions, procedures or liability change; also a unit that appears or is removed with real content.
If every unit is technical: "technical_line" is one short sentence per language saying what kind of editorial change it is; leave "what_changed", "who", "by_profile", "actions", "transitional" empty.
Otherwise:
- "what_changed": 1-3 sentences: what it was, what it is now. Plain words, no introductions, no "the article was amended".
- "who": the profiles concerned, from this list only: employers, employees, sole_proprietors, companies, accountants, foreigners, landlords, tenants, individuals, consumers, banks. Importance for each: "high" when they must act or their money, rights or liability change noticeably; "medium" when it matters in some cases; "low" when it barely touches them. 1-4 profiles.
- "by_profile": for the 1-3 most concerned profiles, one sentence each on what it means for them (an accountant: reporting, payments, deadlines; an employer: contracts and staff documents; and so on).
- "actions": 0-3 practical steps ("review lease contracts", "change the report from …") only when the texts give a reason; no generic advice.
- "transitional": only when provisions are given and one of them sets a date, a transition period or a rule for existing contracts or cases relevant to this article; the quote is copied word for word from that provision (8-40 words).
Rules:
- Say only what the texts show. Every number, amount, rate, date and term you write must be in the texts given. "N-ապատիկ" is N times the base amount.
- Do not name article numbers other than this article's. Never write that nothing changed in a unit you call substantive.
- """


CLAIM_SYSTEM = """You check plain-language explanations of a change of an Armenian code. Each item is one statement from the explanation; the material is the old and the new text of the changed units (and, if given, transitional provisions).

For every item decide whether the material supports the statement:
- "yes": the old and new texts show what the statement says (in other words is fine);
- "partial": part of it (an amount, a term, a condition, who it applies to) is not in the material;
- "no": the material says something different, or the statement describes the change wrongly (e.g. swaps old and new).
A practical step ("review the contracts", "update the report") is "yes" when it follows from the change.
Reply with JSON only: {"items": [{"id": "c0", "verdict": "yes|partial|no", "why": "short, English"}]}"""


def material(change: dict, trans: list[dict]) -> str:
    lines = [f"Code: {change['act_title']}", f"Article {change['article']}: {change['article_title']}",
             f"Edition in force from {change['date']}; changing act(s): "
             + (", ".join(a["label"] or "?" for a in change["changing_acts"]) or "unknown"), ""]
    for i, u in enumerate(change["units"], 1):
        o = (u["old"] or {}).get("text") or "—"
        n = (u["new"] or {}).get("text") or "—"
        lines += [f"[U{i}] {u['key'].replace(':', ' ')}", f"OLD: {o[:MAX_UNIT]}", f"NEW: {n[:MAX_UNIT]}", ""]
    if trans:
        lines.append("Transitional and final provisions of the changing act:")
        for t in trans:
            lines.append(f"<{t['address']}> {t['text']}")
    return "\n".join(lines)


GROUPED = re.compile(r"\d{1,3}(?:[ \u00a0,]\d{3})+(?![\d])|\d+(?:[.,]\d+)?")
DMY = re.compile(r"\b(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})\b")


def _nums(s: str) -> set[str]:
    """Numbers with thousands separators joined ("1 000 000", "1,000,000" -> "1000000") and
    decimal commas as points."""
    out = set()
    for m in GROUPED.findall(s):
        if re.fullmatch(r"\d{1,3}(?:[ \u00a0,]\d{3})+", m):
            out.add(re.sub(r"[ \u00a0,]", "", m))
        else:
            out.add(m.replace(",", "."))
    return out


HY_DIGITS = {"մեկ": 1, "երկու": 2, "երեք": 3, "չորս": 4, "հինգ": 5, "վեց": 6, "յոթ": 7, "ութ": 8,
             "ինը": 9, "տասը": 10, "տասնհինգ": 15, "քսան": 20, "երեսուն": 30, "քառասուն": 40,
             "հիսուն": 50, "վաթսուն": 60, "իննսուն": 90, "հարյուր": 100}
HY_SCALE = re.compile(r"(\d+(?:[.,]\d+)?)\s*(հազար|միլիոն|միլիարդ)")
HY_SCALES = {"հազար": 1_000, "միլիոն": 1_000_000, "միլիարդ": 1_000_000_000}


def _have(text: str) -> set[str]:
    """Numbers of the source texts, also as the Armenian texts write them: "349․1" (Armenian
    full stop), "1 միլիոն", "հինգ տարի", and the day and year of dates in act labels (28.02.24)."""
    text = text.replace("\u2024", ".").replace("\u0589", ".")
    have = _nums(text)
    for n, scale in HY_SCALE.findall(text):
        have.add(str(int(round(float(n.replace(",", ".")) * HY_SCALES[scale]))))
    low = text.lower()
    for w, v in HY_DIGITS.items():
        if re.search(rf"(?<![\w]){w}(?![\w])", low):
            have.add(str(v))
    for d, _m, y in DMY.findall(text):
        have |= {str(int(d)), str(int(_m)), y, y if len(y) == 4 else f"20{y}"}
    return have


def numbers_ok(card: dict, text: str) -> list[str]:
    """Numbers of the explanation that are not in the texts. A date written as 28.02.2024 counts
    when its day and year are in the texts (Armenian texts write months as words)."""
    have = _have(text)
    have |= {str(int(x)) for x in have if re.fullmatch(r"\d+", x)}
    bad = []
    for lang in ("hy", "ru", "en"):
        s = " ".join([(card.get("what_changed") or {}).get(lang) or ""]
                     + [(v or {}).get(lang) or "" for v in (card.get("by_profile") or {}).values()]
                     + [(a or {}).get(lang) or "" for a in card.get("actions") or []])
        for d, _m, y in DMY.findall(s):
            year = y if len(y) == 4 else f"20{y}"
            if str(int(d)) not in have or (year not in have and y not in have):
                bad.append(f"{d}.{_m}.{y}")
        s = DMY.sub(" ", s)
        for n in _nums(s):
            if n not in have and (not re.fullmatch(r"\d+", n) or str(int(n)) not in have):
                bad.append(n)
    return sorted(set(bad))


def clean(card: dict, change: dict, trans: list[dict]) -> tuple[dict, list[str]]:
    """Normalise the model's card and list what is wrong with it."""
    problems = []
    n_units = len(change["units"])
    classes = {}
    for x in card.get("units") or []:
        m = re.fullmatch(r"U(\d+)", str(x.get("u", "")))
        if m and 1 <= int(m.group(1)) <= n_units and x.get("class") in ("technical", "substantive"):
            classes[int(m.group(1)) - 1] = x["class"]
    if len(classes) < sum(1 for u in change["units"] if u["rule"] is None):
        problems.append("units not classified")
    who = []
    for w in card.get("who") or []:
        if w.get("profile") in PROFILES and w.get("importance") in IMPORTANCE and w["profile"] not in [x["profile"] for x in who]:
            who.append({"profile": w["profile"], "importance": w["importance"]})
    by_profile = {k: v for k, v in (card.get("by_profile") or {}).items() if k in PROFILES and isinstance(v, dict)}
    actions = [a for a in card.get("actions") or [] if isinstance(a, dict)][:3]
    tr = []
    by_addr = {t["address"]: t for t in trans}
    for t in card.get("transitional") or []:
        src = by_addr.get(str(t.get("address") or "").strip().strip("<>[]").strip())
        q = (t.get("quote") or "").strip()
        if not src or not q:
            continue
        if not quote_matches(q, src["text"]):
            q = repair_quote(q, src["text"]) or ""
        if q:
            tr.append({"address": src["address"], "quote": q, "act": src.get("act")})
        else:
            problems.append(f"transitional quote not verbatim: {t.get('address')}")
    out = {"classes": classes, "technical_line": card.get("technical_line") or {},
           "what_changed": card.get("what_changed") or {}, "who": who, "by_profile": by_profile,
           "actions": actions, "transitional": tr}
    substantive = any(c == "substantive" for c in classes.values()) or any(
        u["rule"] in ("new", "repealed") for u in change["units"])
    if substantive:
        if not all((out["what_changed"].get(l) or "").strip() for l in ("hy", "ru", "en")):
            problems.append("what_changed missing")
        if not who:
            problems.append("who missing")
        bad = numbers_ok(out, material(change, trans))
        if bad:
            problems.append(f"numbers not in the texts: {bad}")
        wrong = wrong_fields(out, ["what_changed", "actions"]) + wrong_fields(
            {"b": list(by_profile.values())}, ["b"])
        if wrong:
            problems.append(f"wrong language: {wrong}")
    elif not all((out["technical_line"].get(l) or "").strip() for l in ("hy", "ru", "en")):
        problems.append("technical_line missing")
    return out, problems


def sentences(text: str) -> list[str]:
    return [s.strip() for s in re.split(r"(?<=[.!?])\s+", text or "") if len(s.strip()) > 12]


def judge(card: dict, change: dict, trans: list[dict]) -> tuple[str | None, list[dict]]:
    """'yes' when every statement is supported, 'no' when one is contradicted, else 'partial';
    None when the reviewer did not answer."""
    from scripts.llm import chat_json
    claims = sentences(card["what_changed"].get("ru", ""))
    claims += [v.get("ru", "") for v in card["by_profile"].values() if v.get("ru")]
    claims += [a.get("ru", "") for a in card["actions"] if a.get("ru")]
    if not claims:
        return "yes", []
    user = material(change, trans) + "\n\nItems:\n" + "\n".join(f'<item id="c{i}">{c}</item>' for i, c in enumerate(claims))
    res = chat_json(CLAIM_SYSTEM, user, max_tokens=3000)
    items = {x.get("id"): x for x in (res or {}).get("items") or []}
    if not res or any(f"c{i}" not in items for i in range(len(claims))):
        return None, []
    judged = [{"claim": c, "verdict": items[f"c{i}"].get("verdict"), "why": items[f"c{i}"].get("why", "")}
              for i, c in enumerate(claims)]
    verdicts = {j["verdict"] for j in judged}
    return ("no" if "no" in verdicts else "partial" if "partial" in verdicts else "yes"), judged


TECH_LINE = {
    "hy": "Խմբագրական փոփոխություն. համարակալում կամ ձևակերպում, բովանդակությունը չի փոխվել։",
    "ru": "Техническая правка: нумерация или оформление, суть нормы не изменилась.",
    "en": "Technical edit: numbering or wording; the substance of the norm is the same.",
}


def explain(change: dict, client=None, use_ai: bool = True) -> dict:
    from scripts.llm import MODEL, chat_json
    units_ = change["units"]
    card = {**change, "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")}
    for u in units_:
        u["class"] = u["rule"] if u["rule"] in ("technical", "new", "repealed") else None
    if all(u["rule"] == "technical" for u in units_):
        card.update({"class": "technical", "decided_by": "rules", "technical_line": TECH_LINE})
        return card
    if not use_ai:
        for u in units_:
            u["class"] = u["class"] or "substantive"
        card.update({"class": "substantive", "decided_by": "rules", "status": "needs_fix", "problems": ["no model"]})
        return card
    trans = transitional(change, client)
    system = SYSTEM + rule()
    problems: list[str] = []
    out = None
    for attempt in range(2):
        user = material(change, trans)
        if problems:
            user += "\n\nYour previous answer was rejected: " + "; ".join(problems) + ". " + rule(strict=True)
        raw = chat_json(system, user, max_tokens=8000)
        if not raw:
            problems = ["no JSON"]
            continue
        out, problems = clean(raw, change, trans)
        if problems:
            continue
        sub = any(c == "substantive" for c in out["classes"].values()) or any(
            u["rule"] in ("new", "repealed") for u in units_)
        if not sub:
            break
        verdict, judged = judge(out, change, trans)
        out["claims"] = {"verdict": verdict, "items": judged}
        if verdict == "no":
            problems = ["a reviewer found statements the texts do not support: "
                        + "; ".join(f"«{j['claim']}» ({j['why']})" for j in judged if j["verdict"] == "no")]
            continue
        break
    for i, u in enumerate(units_):
        if u["class"] is None:
            u["class"] = (out or {}).get("classes", {}).get(i, "substantive")
    kinds = {u["class"] for u in units_}
    cls = ("technical" if kinds == {"technical"} else "new" if kinds == {"new"}
           else "repealed" if kinds == {"repealed"} else "substantive")
    card.update({"class": cls, "decided_by": "model", "model": MODEL})
    if cls == "technical":
        line = (out or {}).get("technical_line") or {}
        card["technical_line"] = line if all(line.get(l) for l in ("hy", "ru", "en")) else TECH_LINE
        return card
    if problems or not out:
        card.update({"status": "needs_fix", "problems": problems})
        return card
    who = out["who"]
    card.update({k: out[k] for k in ("what_changed", "who", "by_profile", "actions", "transitional")})
    card["claims"] = out.get("claims")
    card["status"] = "auto_verified" if (out.get("claims") or {}).get("verdict") == "yes" else "partial"
    card["review"] = {"queue": any(w["importance"] == "high" for w in who), "status": "unreviewed"}
    card["transitional_given"] = len(trans)
    return card


# --- public set ------------------------------------------------------------------------------


def publish() -> None:
    cards = [json.loads(p.read_text("utf-8")) for p in sorted(OUT.glob("*.json"))]
    PUBLIC.mkdir(parents=True, exist_ok=True)
    for old in PUBLIC.glob("*.json"):
        old.unlink()
    index = []
    for c in cards:
        shown = c["class"] == "technical" or c.get("status") in ("auto_verified", "partial")
        row = {k: c.get(k) for k in ("id", "base_id", "act_id", "code", "act_title", "edition_id",
                                      "old_edition_id", "date", "changing_acts", "article",
                                      "article_title", "class", "status", "who", "technical_line")}
        row["summary"] = {l: first_sentence((c.get("what_changed") or {}).get(l, "")) for l in ("hy", "ru", "en")} \
            if c.get("what_changed") else None
        row["units"] = len(c["units"])
        row["explained"] = shown and c["class"] != "technical"
        index.append(row)
        pub = {k: v for k, v in c.items() if k not in ("problems", "review", "rule")}
        pub["explained"] = row["explained"]
        pub["queue"] = bool((c.get("review") or {}).get("queue"))
        pub["units"] = [{k: u.get(k) for k in ("key", "change", "class", "old", "new")} for u in c["units"]]
        if not row["explained"]:
            for k in ("what_changed", "by_profile", "actions", "transitional", "claims"):
                pub.pop(k, None)
        (PUBLIC / f"{c['id']}.json").write_text(json.dumps(pub, ensure_ascii=False, separators=(",", ":")), "utf-8")
    index.sort(key=lambda r: (r["date"], r["id"]), reverse=True)
    (PUBLIC / "index.json").write_text(json.dumps(index, ensure_ascii=False, separators=(",", ":")), "utf-8")
    counts = {}
    for r in index:
        counts[r["class"]] = counts.get(r["class"], 0) + 1
    print(f"public: {len(index)} changes {counts}, explained {sum(r['explained'] for r in index)}")


def first_sentence(s: str) -> str:
    m = re.match(r"(.+?[.!?։])(\s|$)", s or "")
    return (m.group(1) if m else s or "").strip()


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--since")
    ap.add_argument("--act", type=int, nargs="*", default=list(CODES))
    ap.add_argument("--fetch", action="store_true", help="fetch changing acts from arlis.am")
    ap.add_argument("--no-ai", action="store_true")
    ap.add_argument("--workers", type=int, default=2)
    ap.add_argument("--publish-only", action="store_true")
    ap.add_argument("--redo", action="store_true", help="explain again changes already done")
    ap.add_argument("--redo-failed", action="store_true", help="explain again changes whose card needs a fix")
    ap.add_argument("--redo-explained", action="store_true", help="explain again every change that is not technical")
    args = ap.parse_args()
    if args.publish_only:
        publish()
        return
    if args.since:
        since = args.since
    else:
        data_date = max(json.loads((ACTS / f"{a}.json").read_text("utf-8"))["fetched_at"][:10] for a in args.act)
        since = (date.fromisoformat(data_date) - timedelta(days=183)).isoformat()
    changes = [c for a in args.act for c in collect(a, since)]
    print(f"since {since}: {len(changes)} changes, {sum(len(c['units']) for c in changes)} units", flush=True)
    client = None
    if args.fetch:
        sys.path.insert(0, str(REPO / "scripts"))
        from common.http import PoliteClient
        client = PoliteClient()
        ids = {a["id"] for c in changes for a in c["changing_acts"] if a.get("id")}
        for cid in sorted(ids):
            act = load_changing_act(cid, client)
            print(f"  changing act {cid}: {'ok' if act else 'not found'}", flush=True)
        client = None  # all fetched (or not available): the workers only read the cache
    OUT.mkdir(parents=True, exist_ok=True)
    def technical(c):
        p = OUT / f"{c['id']}.json"
        return p.exists() and json.loads(p.read_text("utf-8")).get("class") == "technical"

    def failed(c):
        p = OUT / f"{c['id']}.json"
        return p.exists() and json.loads(p.read_text("utf-8")).get("status") == "needs_fix"

    todo = [c for c in changes if args.redo or not (OUT / f"{c['id']}.json").exists()
            or (args.redo_failed and failed(c)) or (args.redo_explained and not technical(c))]

    def run(c):
        try:
            card = explain(c, client, use_ai=not args.no_ai)
        except Exception as err:  # noqa: BLE001 (one failure must not stop the run)
            print(f"  {c['id']}: failed: {err}", flush=True)
            return
        (OUT / f"{c['id']}.json").write_text(json.dumps(card, ensure_ascii=False, indent=1), "utf-8")
        print(f"  {c['id']}: {card['class']} {card.get('status', '')} {card.get('problems', '')}", flush=True)

    with ThreadPoolExecutor(args.workers) as pool:
        list(pool.map(run, todo))
    publish()


if __name__ == "__main__":
    main()
