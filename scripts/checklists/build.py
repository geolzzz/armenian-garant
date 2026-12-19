"""Step 17.2: contract checklists by the Civil and Labour codes of Armenia (data/checklists/).

For each contract type the model reads the articles of its chapter (and the general rules on the
form of transactions, conclusion of contracts and penalties) in the current Armenian edition and
drafts the checklist: essential terms, form requirements (written, notarial, state registration),
mandatory rules a contract cannot change, and protective terms for each side. Every item carries
the address of an RA norm and a verbatim quote, checked here like any citation (scripts/faq/
verify.py); an item whose citation fails is dropped, except a protective term marked as a practice
recommendation (not a requirement of law). A built checklist is a draft: the analysis uses it only
after a lawyer approves it (/admin/review, «Чек-листы»). Rebuilding keeps an approved checklist
unless --redo is given.

    NVIDIA_API_KEY=... LLM_MODEL=... python3 -m scripts.checklists.build [--only sale ...] [--redo]
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

from scripts import llm
from scripts.faq import verify
from scripts.faq.generate_answers import article_for_model

REPO = Path(__file__).resolve().parents[2]
OUT = REPO / "data" / "checklists"
GK, TK = 233594, 227661  # current editions (checked at start)

# General rules for any civil contract: form of transactions, conclusion, penalty
GENERAL = [(GK, "296", "305"), (GK, "448", "450"), (GK, "369", "372")]
# Key norms: each must give an item (the drafting model reads the whole range in parts and may
# leave out the very rules a reviewer looks for first: the subject, the penalty cap, ...)
GENERAL_KEY = [f"{GK}:art372:p1", f"{GK}:art372:p2"]

TYPES: dict[str, dict] = {
    "sale": {"title": {"hy": "Առուվաճառք", "ru": "Купля-продажа", "en": "Sale"},
             "roles": ["seller", "buyer"], "ranges": [(GK, "470", "504"), (GK, "561", "570.3")]},
    "supply": {"title": {"hy": "Մատակարարում", "ru": "Поставка", "en": "Supply"},
               "roles": ["supplier", "buyer"], "ranges": [(GK, "521", "541")],
               "key": [f"{GK}:art521:p1"]},
    "lease_realty": {"title": {"hy": "Անշարժ գույքի վարձակալություն (վարձույթ)", "ru": "Аренда (наём) недвижимости",
                               "en": "Lease of real estate"},
                     "roles": ["landlord", "tenant"], "ranges": [(GK, "606", "630"), (GK, "653", "676")],
                     "key": [f"{GK}:art606:p1", f"{GK}:art675:p2", f"{GK}:art675:p3"]},
    "work": {"title": {"hy": "Կապալ", "ru": "Подряд", "en": "Work contract"},
             "roles": ["contractor", "customer"], "ranges": [(GK, "700", "735")],
             "key": [f"{GK}:art700:p1", f"{GK}:art706:p1"]},
    "services": {"title": {"hy": "Ծառայությունների վճարովի մատուցում", "ru": "Возмездное оказание услуг",
                           "en": "Services"},
                 "roles": ["provider", "client"], "ranges": [(GK, "777", "781")],
                 "key": [f"{GK}:art777:p1"]},
    "loan": {"title": {"hy": "Փոխառություն", "ru": "Заём", "en": "Loan"},
             "roles": ["lender", "borrower"], "ranges": [(GK, "877", "886.1")],
             "key": [f"{GK}:art877:p1", f"{GK}:art879:p1", f"{GK}:art881:p1"]},
    "agency": {"title": {"hy": "Գործակալություն", "ru": "Агентский договор", "en": "Agency"},
               "roles": ["principal", "agent"], "ranges": [(GK, "806", "812"), (GK, "782", "790")]},
    "employment": {"title": {"hy": "Աշխատանքային պայմանագիր", "ru": "Трудовой договор", "en": "Employment contract"},
                   "roles": ["employer", "employee"],
                   "ranges": [(TK, "83", "108.2"), (TK, "109", "114"), (TK, "139", "146"), (TK, "158", "162")],
                   "general": False, "key": [f"{TK}:art146:p1"]},
}

ROLE_TITLES = {
    "seller": {"hy": "Վաճառող", "ru": "Продавец", "en": "Seller"},
    "buyer": {"hy": "Գնորդ", "ru": "Покупатель", "en": "Buyer"},
    "supplier": {"hy": "Մատակարար", "ru": "Поставщик", "en": "Supplier"},
    "landlord": {"hy": "Վարձատու", "ru": "Арендодатель (наймодатель)", "en": "Landlord"},
    "tenant": {"hy": "Վարձակալ", "ru": "Арендатор (наниматель)", "en": "Tenant"},
    "contractor": {"hy": "Կապալառու", "ru": "Подрядчик", "en": "Contractor"},
    "customer": {"hy": "Պատվիրատու", "ru": "Заказчик", "en": "Customer"},
    "provider": {"hy": "Կատարող", "ru": "Исполнитель", "en": "Service provider"},
    "client": {"hy": "Պատվիրատու", "ru": "Заказчик", "en": "Client"},
    "lender": {"hy": "Փոխատու", "ru": "Займодавец", "en": "Lender"},
    "borrower": {"hy": "Փոխառու", "ru": "Заёмщик", "en": "Borrower"},
    "principal": {"hy": "Պրինցիպալ", "ru": "Принципал", "en": "Principal"},
    "agent": {"hy": "Գործակալ", "ru": "Агент", "en": "Agent"},
    "employer": {"hy": "Գործատու", "ru": "Работодатель", "en": "Employer"},
    "employee": {"hy": "Աշխատող", "ru": "Работник", "en": "Employee"},
}

KINDS = ("essential", "form", "imperative", "protective")
MAX_ITEMS = 40

SYSTEM = """You draft a checklist for reviewing contracts of one type under the law of the Republic of Armenia, for lawyers. You get articles of the current Armenian codes; each line starts with the norm's address in brackets.

Reply with JSON only:
{"items": [{"kind": "essential|form|imperative|protective", "side": null or "<role id>", "text": {"hy": "...", "ru": "...", "en": "..."}, "address": "<address from the material>", "quote": "<verbatim words of that norm, 5-30 words>", "practice": false}]}

- essential: a term without which the contract is not concluded (the law names it essential, or it is the subject of the contract).
- form: written form, notarial certification, state registration, and the consequence of not following it.
- imperative: a rule the parties cannot change by contract (the norm says so, or its wording leaves no choice); say what a contract term contrary to it would mean.
- protective: a term that protects one side ("side": the role id) — penalty, acceptance procedure, jurisdiction and governing law, force majeure, termination procedure, liability limits. If no norm requires it, set "practice": true and leave "address" and "quote" empty.
- "text": one sentence per language, what to check in the contract, plain and specific. Armenian in Armenian script, Russian in Cyrillic, English in English.
- "address" and "quote" only from the material given: the quote is copied word for word from the line with that address. Never invent a norm or a quote.
- The material comes in parts; give 0 to 12 items grounded in this part, the most important first; no two items on the same point. Protective practice items only in part 1."""


def num(n: str) -> tuple[int, int]:
    p = n.split(".")
    return int(p[0]), int(p[1]) if len(p) > 1 and p[1].isdigit() else 0


def articles(act: dict, lo: str, hi: str) -> list[dict]:
    out = []

    def walk(nodes):
        for n in nodes or []:
            if n.get("kind") == "article":
                if num(lo) <= num(n["number"]) <= num(hi) and n.get("status") != "repealed":
                    out.append(n)
            else:
                walk(n.get("children"))
    walk(act.get("structure"))
    return out


def material(conf: dict) -> list[str]:
    """Articles for the model, in batches of about 14 000 characters."""
    ranges = conf["ranges"] + (GENERAL if conf.get("general", True) else [])
    texts = []
    for act_id, lo, hi in ranges:
        act = verify.load_act(act_id)
        texts += [article_for_model(act, a) for a in articles(act, lo, hi)]
    batches, cur = [], ""
    for t in texts:
        if cur and len(cur) + len(t) > 14_000:
            batches.append(cur)
            cur = ""
        cur += t + "\n\n"
    return batches + ([cur] if cur else [])


def scripts_ok(text: dict) -> bool:
    hy, ru, en = (text.get(k) or "" for k in ("hy", "ru", "en"))
    return (bool(re.search(r"[Ա-֏]", hy)) and bool(re.search(r"[А-Яа-яЁё]", ru))
            and bool(re.search(r"[A-Za-z]", en)) and not re.search(r"[Ա-֏А-Яа-яЁё]", en))


def check_item(it: dict, roles: list[str]) -> tuple[dict | None, str | None]:
    """The item as kept, or the reason it is dropped."""
    if not isinstance(it, dict) or it.get("kind") not in KINDS:
        return None, "kind"
    text = it.get("text") if isinstance(it.get("text"), dict) else {}
    if not scripts_ok(text):
        return None, "language"
    side = it.get("side") if it.get("side") in roles else None
    out = {"kind": it["kind"], "side": side, "text": {k: text[k].strip() for k in ("hy", "ru", "en")},
           "address": None, "quote": None, "practice": False}
    # the material marks units as "[233594:art662:p1]": the model often copies the brackets
    address = str(it.get("address") or "").strip().strip("[]").strip()
    quote = str(it.get("quote") or "").strip()
    if address and quote:
        why = verify.check(address, quote)
        if why == "quote":
            a = verify.parse_address(address)
            act = verify.load_act(a[0]) if a else None
            text_ = verify.norm_text(act, a[1], a[2], a[3]) if act and a[1] else None
            fixed = verify.repair_quote(quote, text_) if text_ else None
            if fixed:
                quote, why = fixed, None
        if why is None:
            out.update(address=address, quote=quote)
            return out, None
        if it["kind"] != "protective":
            return None, f"citation: {why}"
    elif it["kind"] != "protective":
        return None, "no citation"
    # a protective term without a confirmed norm stays only as a practice recommendation
    out["practice"] = True
    return out, None


KEY_SYSTEM = SYSTEM.split("\n- The material comes in parts")[0] + """
- The material is a list of key norms: give exactly one item for each, grounded in that norm (its address and a quote from it), in the order given."""


def key_items(conf: dict) -> tuple[list[dict], list[dict]]:
    keys = conf.get("key", []) + (GENERAL_KEY if conf.get("general", True) else [])
    lines = []
    for address in keys:
        a = verify.parse_address(address)
        act = verify.load_act(a[0]) if a else None
        text = verify.norm_text(act, a[1], a[2], a[3]) if act and a[1] else None
        if text:
            lines.append(f"[{address}] {text}")
    if not lines:
        return [], []
    user = (f"Contract type: {conf['title']['en']} ({conf['title']['ru']}). Role ids: {', '.join(conf['roles'])}.\n"
            "Key norms:\n\n" + "\n\n".join(lines))
    kept, dropped = [], []
    for attempt in range(2):
        res = llm.chat_json(KEY_SYSTEM, user, max_tokens=8000) or {}
        dropped = []
        for it in res.get("items") or []:
            k, why = check_item(it, conf["roles"])
            if k:
                k["key"] = True
                kept.append(k)
            else:
                dropped.append({"reason": why, "item": it})
        failed = [str(d["item"].get("address") or "").strip("[] ") for d in dropped if str(d["reason"]).startswith("citation")]
        retry = [l for l in lines if any(l.startswith(f"[{a}]") for a in failed)]
        if attempt or not retry:
            break
        # the quote was not word for word: once more, for those norms only
        user = (f"Contract type: {conf['title']['en']} ({conf['title']['ru']}). Role ids: {', '.join(conf['roles'])}.\n"
                "Your quotes from these norms were not copied word for word. Copy the quote character for character "
                "from the norm's text, without shortening or retyping it.\nKey norms:\n\n" + "\n\n".join(retry))
    return kept, dropped


def build(key: str, conf: dict) -> dict:
    items, dropped = key_items(conf)
    roles = conf["roles"]
    for i, batch in enumerate(material(conf)):
        user = (f"Contract type: {conf['title']['en']} ({conf['title']['ru']}). Role ids: {', '.join(roles)}.\n"
                f"Material, part {i + 1}:\n\n{batch}")
        res = llm.chat_json(SYSTEM, user, max_tokens=12000) or {}
        for it in res.get("items") or []:
            kept, why = check_item(it, roles)
            if kept:
                items.append(kept)
            else:
                dropped.append({"reason": why, "item": it})
    # one item per norm and kind; practice recommendations once per text
    seen, unique = set(), []
    for it in items:
        k = (it["kind"], it["address"] or it["text"]["en"].lower()[:60], it["side"])
        if k not in seen:
            seen.add(k)
            unique.append(it)
    order = {k: i for i, k in enumerate(KINDS)}
    unique.sort(key=lambda x: (order[x["kind"]], x["practice"]))
    # key items are kept within the limit
    unique = [x for x in unique if x.get("key")] + [x for x in unique if not x.get("key")]
    unique = unique[:MAX_ITEMS]
    unique.sort(key=lambda x: (order[x["kind"]], x["practice"]))
    for it in unique:
        it.pop("key", None)
    for n, it in enumerate(unique, 1):
        it["id"] = f"{key}-{n}"
    return {
        "type": key,
        "title": conf["title"],
        "roles": [{"id": r, "title": ROLE_TITLES[r]} for r in roles],
        "acts": sorted({a for a, _, _ in conf["ranges"]}),
        "items": unique,
        "dropped": len(dropped),
        "dropped_reasons": sorted({d["reason"] for d in dropped}),
        "status": "draft",
        "reviewed_by": None,
        "reviewed_at": None,
        "review_comment": None,
        "generated_by": llm.MODEL,
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    }


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--only", nargs="*")
    ap.add_argument("--redo", action="store_true", help="rebuild approved checklists too")
    ap.add_argument("--workers", type=int, default=2)
    args = ap.parse_args()
    for act_id in (GK, TK):
        act = verify.load_act(act_id)
        if not act or act.get("status") != "active" or (act.get("edition_valid") or {}).get("to"):
            print(f"{act_id} is not the edition in force: update GK/TK", file=sys.stderr)
            return 1
    OUT.mkdir(parents=True, exist_ok=True)
    jobs = []
    for key, conf in TYPES.items():
        if args.only and key not in args.only:
            continue
        path = OUT / f"{key}.json"
        if path.exists() and not args.redo and json.loads(path.read_text("utf-8")).get("status") == "approved":
            print(f"{key}: approved, kept", file=sys.stderr)
            continue
        jobs.append((key, conf))
    with ThreadPoolExecutor(args.workers) as ex:
        for (key, _), cl in zip(jobs, ex.map(lambda j: build(*j), jobs)):
            (OUT / f"{key}.json").write_text(json.dumps(cl, ensure_ascii=False, indent=1) + "\n", "utf-8")
            kinds = {k: sum(1 for i in cl["items"] if i["kind"] == k) for k in KINDS}
            print(f"{key}: {len(cl['items'])} items {kinds}, practice {sum(i['practice'] for i in cl['items'])}, "
                  f"dropped {cl['dropped']} {cl['dropped_reasons']}", file=sys.stderr, flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
