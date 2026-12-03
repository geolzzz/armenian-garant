"""Relevance check for the search: 30 typical queries, the expected norm must be in the top 3.

Run against a started server:  python3 scripts/search_bench.py [http://localhost:3000]
"""
import json, sys, urllib.parse, urllib.request

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3000").rstrip("/")
# (query, expected: "actId#art-N" substring in top-3 hit/interp hrefs, or act id)
CASES = [
 ("ГК 15","233594#art-15"),("ст 131 ч 2 ГПК","#art-131-p2"),("ЗР-239 ст. 610 аренда","#art-610"),
 ("ՀՕ-124-Ն","227661"),("Քաղաքացիական օրենսգրքի 15-րդ հոդված","233594#art-15"),("CC art. 15","233594#art-15"),
 ("ТК 113","227661#art-113"),("статья 15 закона о банкротстве","#art-15"),
 ("срок исковой давности","art-332"),("расторжение трудового договора по инициативе работника","art-112"),
 ("массовые увольнения","art-116"),("ежегодный отпуск","отпуск"),("неустойка","art-369"),
 ("договор дарения","дарени"),("наследование по завещанию","завещани"),("право собственности","собственност"),
 ("возмещение вреда","вред"),("ООО уставный капитал","капитал"),("НДС ставка","ставк"),
 ("աշխատանքային պայմանագրի լուծում","art-109"),("հայցային վաղեմություն","art-332"),("ժառանգություն","ժառանգ"),
 ("վարձակալության պայմանագիր","վարձակալ"),("limitation period","art-332"),("employment contract termination","termination"),
 ("исковая давность трудовые споры","art-30"),("«общий срок исковой давности»","art-332"),
 ("сверхурочная работа","сверхурочн"),("алименты на детей","230461"),("обжалование административного акта","обжал"),
]
ok=0
for q,exp in CASES:
    d=json.load(urllib.request.urlopen(BASE+"/api/search?q="+urllib.parse.quote(q)))
    cands=[]
    it=d.get("interpretation") or {}
    if it.get("href"): cands.append(it["href"])
    cands += [f"/acts/{a['arlis_id']}" for a in d["acts"][:3]]
    hits=[h for g in d["groups"] for h in g["hits"]]
    hits.sort(key=lambda h:-h["score"])
    for h in hits[:3]:
        cands.append(f"/acts/{h['actId']}#{h['anchor']} "+"".join(s["t"] for s in h["title"]).lower())
    good=any(exp.lower() in c.lower() for c in cands)
    ok+=good
    print("OK " if good else "-- ", q, "|", cands[0][:90] if cands else "∅")
print(f"{ok}/{len(CASES)}")
