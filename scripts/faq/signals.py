"""Step 10: collect signals of frequent legal questions about the law of Armenia.

Sources of signals (only the wording of questions and topics is kept, never article texts):
  1. Search-engine suggestions (Google's public suggest endpoint, no robots.txt there): seed
     phrases per topic in hy/ru/en, each suggestion is one signal of type "search_suggest".
  2. Titles of pages found by web search (law-firm topics, forums, relocation guides), kept by
     hand in faq/manual_signals.json (type "article_title" / "forum" / "gov_faq").
  3. Recent changes in our own base (public/data/changes.json): type "law_change".

    python3 -m scripts.faq.signals            # -> faq/raw_signals.json

All network goes through common.http.PoliteClient (1 request per second, cached in data/raw).
"""

from __future__ import annotations

import json
import re
import sys
from datetime import date, datetime, timezone
from pathlib import Path
from urllib.parse import urlencode

from scripts.common.http import PoliteClient

REPO = Path(__file__).resolve().parents[2]
FAQ = REPO / "faq"
SUGGEST = "https://suggestqueries.google.com/complete/search?"

# topic -> language -> seed phrases. A seed is what a person starts typing.
SEEDS: dict[str, dict[str, list[str]]] = {
    "labour": {
        "ru": ["увольнение в армении", "трудовой договор армения", "отпуск в армении", "трудовой кодекс армении",
               "зарплата в армении закон", "больничный в армении", "декретный отпуск армения", "сверхурочные армения",
               "испытательный срок армения", "выходное пособие армения", "дистанционная работа армения", "минимальная зарплата армения 2026"],
        "hy": ["աշխատանքային պայմանագիր", "աշխատանքից ազատում", "ամենամյա արձակուրդ", "աշխատանքային օրենսգիրք",
               "հիվանդության նպաստ", "մայրության արձակուրդ", "արտաժամյա աշխատանք", "աշխատավարձի ուշացում",
               "փորձաշրջան", "արձակման նպաստ", "հեռավար աշխատանք", "նվազագույն աշխատավարձ", "կարգապահական տույժ", "աշխատանքային գրքույկ"],
        "en": ["armenia labour code", "armenia employment contract", "armenia annual leave", "armenia termination of employment",
               "armenia maternity leave", "armenia minimum wage",
               "armenia probation period", "armenia severance pay", "armenia remote work law"],
    },
    "foreigners": {
        "ru": ["внж армения", "внж в армении", "гражданство армении", "работа в армении иностранцу",
               "регистрация иностранца армения", "сколько можно находиться в армении", "разрешение на работу армения",
               "соцкарта армения", "вид на жительство армения"],
        "hy": ["կացության քարտ", "կացության կարգավիճակ", "օտարերկրացու աշխատանքի թույլտվություն",
               "հհ քաղաքացիություն ստանալ", "սոցիալական քարտ"],
        "en": ["armenia residence permit", "armenia work permit", "armenia citizenship", "how long can i stay in armenia",
               "armenia residency", "armenia social card"],
    },
    "company": {
        "ru": ["открыть ооо в армении", "регистрация компании армения", "закрыть ооо армения", "открыть ип в армении",
               "закрыть ип в армении", "устав ооо армения", "директор ооо армения",
               "учредитель ооо армения", "доля в ооо армения продажа", "реальный бенефициар армения", "филиал иностранной компании армения"],
        "hy": ["ՍՊԸ գրանցում", "անհատ ձեռնարկատեր գրանցում", "ՍՊԸ լուծարում", "ԱՁ դադարեցում", "ՍՊԸ կանոնադրություն",
               "իրական շահառու", "բաժնեմաս", "մասնաճյուղ", "մասնակիցների ժողով", "ՍՊԸ տնօրեն"],
        "en": ["armenia company registration", "open llc in armenia", "armenia sole proprietor", "close company armenia",
               "armenia private entrepreneur",
               "armenia beneficial owner declaration", "armenia branch of foreign company"],
    },
    "tax": {
        "ru": ["налоги ип армения", "налог с оборота армения", "ндс армения", "подоходный налог армения",
               "налоговая декларация армения", "налоги ооо армения", "налог на имущество армения",
               "микропредпринимательство армения", "налоговый резидент армении", "возврат подоходного налога армения",
               "налог при продаже квартиры армения", "налог на доход от аренды армения", "соцплатеж армения", "пеня налог армения", "кассовый аппарат армения"],
        "hy": ["շրջանառության հարկ", "եկամտային հարկ", "ԱԱՀ", "միկրոձեռնարկատիրություն", "հարկային հայտարարագիր",
               "գույքահարկ", "եկամուտների հայտարարագիր", "եկամտային հարկի վերադարձ", "շահութահարկ",
               "սոցիալական վճար", "տույժ հարկ", "ՀԴՄ", "գույքի օտարում հարկ", "վարձակալության եկամուտ հարկ", "դրոշմանիշային վճար"],
        "en": ["armenia turnover tax", "armenia income tax", "armenia vat", "armenia tax resident", "armenia tax return",
               "armenia micro business tax", "armenia dividend tax",
               "armenia rental income tax", "armenia social payment", "armenia tax penalty"],
    },
    "property": {
        "ru": ["аренда квартиры армения", "договор аренды армения", "купить квартиру в армении", "недвижимость армения иностранец",
               "кадастр армения", "прописка армения", "выселение армения",
               "договор дарения квартиры армения", "приватизация армения", "ипотека армения возврат подоходного", "раздел квартиры армения"],
        "hy": ["վարձակալության պայմանագիր", "անշարժ գույքի գրանցում", "կադաստր", "բնակարանի առուվաճառք",
               "նվիրատվության պայմանագիր", "հաշվառում",
               "սեփականության իրավունքի գրանցում", "հիփոթեք", "համատեղ սեփականություն", "ապօրինի կառույց", "բազմաբնակարան շենքի կառավարում"],
        "en": ["armenia rent apartment contract", "buy property in armenia", "armenia property registration",
               "armenia lease agreement", "foreigners buy land armenia",
               "armenia mortgage law", "armenia condominium law"],
    },
    "family": {
        "ru": ["развод в армении", "алименты армения", "наследство армения", "брак в армении иностранцы",
               "завещание армения", "опека армения", "раздел имущества армения",
               "брачный договор армения", "усыновление армения", "лишение родительских прав армения", "доля в наследстве армения"],
        "hy": ["ամուսնալուծություն", "ալիմենտ", "ժառանգություն", "կտակ", "ամուսնության գրանցում", "խնամակալություն",
               "ժառանգության ընդունում",
               "ամուսնական պայմանագիր", "որդեգրում", "ծնողական իրավունքներից զրկում", "պարտադիր բաժին", "ժառանգության իրավունքի վկայագիր"],
        "en": ["divorce in armenia", "armenia inheritance law", "marriage in armenia foreigners", "armenia child support",
               "armenia will testament",
               "armenia prenuptial agreement", "armenia adoption"],
    },
    "consumer": {
        "ru": ["возврат товара армения", "права потребителей армения", "гарантия армения закон", "возврат денег армения",
               "вернуть товар армения", "обмен товара армения", "некачественный товар армения", "интернет магазин возврат армения", "защита прав потребителей армения жалоба"],
        "hy": ["սպառողների իրավունքների պաշտպանություն", "ապրանքի վերադարձ", "երաշխիքային ժամկետ",
               "սպառողի իրավունքներ", "որակազուրկ ապրանք", "ապրանքի փոխանակում", "առցանց գնում վերադարձ", "սպառողների շահերի պաշտպանություն"],
        "en": ["armenia consumer rights", "armenia return policy law", "armenia refund law",
               "armenia defective product", "armenia online purchase return", "armenia consumer complaint"],
    },
    "debt": {
        "ru": ["долги армения", "взыскание долга армения", "принудительное исполнение армения", "банкротство армения",
               "кредит армения не плачу", "исковая давность армения",
               "арест счета армения", "долг по кредиту армения", "коллекторы армения", "долг по расписке армения", "неустойка армения"],
        "hy": ["պարտքի բռնագանձում", "հարկադիր կատարում", "սնանկություն", "վարկ չվճարել", "հայցային վաղեմություն",
               "հարկադիր կատարման ծառայություն",
               "հաշվի արգելանք", "վարկի պարտք", "կոլեկտոր", "փոխառության պայմանագիր", "տուժանք", "պարտքի մարում"],
        "en": ["armenia debt collection", "armenia bankruptcy", "armenia statute of limitations", "armenia enforcement",
               "armenia loan default", "armenia bank account frozen", "armenia debt collectors"],
    },
    "traffic": {
        "ru": ["дтп армения", "осаго армения", "штрафы пдд армения", "права в армении", "растаможка авто армения",
               "лишение прав армения", "штраф за превышение скорости армения", "техосмотр армения"],
        "hy": ["ավտովթար", "ԱՊՊԱ", "տուգանք", "վարորդական վկայական", "ճանապարհային երթևեկություն",
               "վարորդական իրավունքից զրկում", "արագության գերազանցում տուգանք", "տեխզննում", "ճանապարհատրանսպորտային պատահար"],
        "en": ["armenia car accident", "armenia car insurance", "armenia traffic fines", "armenia driving license",
               "armenia speeding fine", "armenia drunk driving penalty"],
    },
    "data": {
        "ru": ["персональные данные армения", "закон о персональных данных армения", "видеонаблюдение армения",
               "согласие на обработку персональных данных армения", "утечка данных армения", "камеры видеонаблюдения закон армения"],
        "hy": ["անձնական տվյալների պաշտպանություն", "անձնական տվյալներ", "տեսահսկում",
               "անձնական տվյալների մշակման համաձայնություն", "անձնական տվյալների պաշտպանության գործակալություն", "տվյալների արտահոսք", "տեսախցիկներ օրենք"],
        "en": ["armenia personal data law", "armenia gdpr", "armenia data protection",
               "armenia personal data consent", "armenia data protection agency", "armenia cctv law"],
    },
    "court": {
        "ru": ["госпошлина армения суд", "иск в суд армения", "апелляция армения", "суд армения сроки",
               "адвокат армения", "административный суд армения",
               "как подать в суд армения", "срок обжалования армения", "мировое соглашение армения", "медиация армения", "нотариус армения доверенность"],
        "hy": ["պետական տուրք", "հայցադիմում", "վերաքննիչ բողոք", "վճռաբեկ բողոք", "դատարան դիմել", "վարչական դատարան",
               "դատական ծախսեր", "բողոքարկման ժամկետ", "հաշտության համաձայնություն", "հաշտարարություն", "լիազորագիր նոտար", "դատավարական ժամկետ"],
        "en": ["armenia court fee", "armenia lawsuit", "armenia appeal court", "armenia lawyer",
               "armenia power of attorney", "armenia mediation", "armenia small claims"],
    },
}

TOPIC_WORDS = {
    "labour": r"увол|трудов|отпуск|зарплат|больнич|декрет|сверхуроч|работодат|աշխատ|արձակուրդ|նպաստ|labou?r|employ|leave|wage|salary|dismiss|terminat",
    "foreigners": r"внж|граждан|иностран|регистрац|виз|соцкарт|жительств|разрешени|կացության|քաղաքացի|օտարերկր|սոցիալական քարտ|residen|permit|citizenship|visa|social card|stay",
    "company": r"ооо|ип\b|компан|устав|директор|ՍՊԸ|ԱՁ|ձեռնարկատեր|կանոնադր|llc|company|entrepreneur|business|sole",
    "tax": r"налог|ндс|деклар|резидент|микро|հարկ|ԱԱՀ|հայտարարագ|tax|vat|dividend",
    "property": r"аренд|квартир|недвижим|кадастр|прописк|высел|земл|վարձակալ|գույք|կադաստր|բնակարան|նվիրատվ|հաշվառ|rent|lease|property|land|apartment",
    "family": r"развод|алимент|наследств|брак|завещ|опек|раздел|ամուսն|ալիմենտ|ժառանգ|կտակ|խնամակալ|divorce|inherit|marri|child|will|testament",
    "consumer": r"возврат|потребит|гаранти|сպառող|վերադարձ|երաշխ|consumer|refund|return|warranty",
    "debt": r"долг|взыскан|исполнен|банкрот|кредит|давност|պարտք|բռնագանձ|հարկադիր|սնանկ|վարկ|վաղեմ|debt|bankrupt|limitation|enforce|loan",
    "traffic": r"дтп|осаго|штраф|прав|авто|ավտո|ԱՊՊԱ|տուգանք|վարորդ|երթևեկ|accident|insurance|fine|driv|car",
    "data": r"персональн|видеонаблюд|անձնական|տեսահսկ|personal|gdpr|data",
    "court": r"пошлин|иск|апелляц|суд|адвокат|տուրք|հայց|բողոք|դատար|court|lawsuit|appeal|lawyer|fee",
}

NOISE = re.compile(
    r"отзыв|фото|видео|youtube|скачать|pdf|онлайн бесплатно|weather|reddit|translate|перевод|песн|фильм|"
    r"պատկեր|նկար|երգ|tiktok|instagram|telegram|vk\b|olx|list\.am",
    re.I,
)


def suggestions(client: PoliteClient, q: str, lang: str) -> tuple[str, list[str]]:
    url = SUGGEST + urlencode({"client": "firefox", "hl": lang, "gl": "am", "q": q})
    r = client.get(url)
    try:
        data = json.loads(r.content.decode("utf-8", "replace"))
        return url, [s for s in data[1] if isinstance(s, str)]
    except Exception:
        return url, []


def collect_suggest(client: PoliteClient) -> list[dict]:
    out: list[dict] = []
    today = date.today().isoformat()
    for topic, by_lang in SEEDS.items():
        rx = re.compile(TOPIC_WORDS[topic], re.I)
        for lang, seeds in by_lang.items():
            for seed in seeds:
                # the seed itself and the seed followed by question words
                tails = {"ru": ["", " как", " можно ли", " сколько"], "hy": ["", " ինչպես", " որքան"],
                         "en": ["", " how", " can"]}[lang]
                for tail in tails:
                    url, items = suggestions(client, seed + tail, lang)
                    for s in items:
                        if s.strip().lower() == (seed + tail).strip().lower() or NOISE.search(s):
                            continue
                        if not rx.search(s):
                            continue
                        out.append({"question": s, "lang": lang, "topic_hint": topic, "source": url,
                                    "date": today, "type": "search_suggest", "seed": seed + tail})
    return out


# Topics with few signals: the seed followed by a letter brings up the real queries that start
# that way (the usual way of reading suggestions in depth).
EXPAND = {
    "consumer": {"ru": ["возврат товара", "права потребителя"], "hy": ["ապրանքի վերադարձ", "սպառողի"], "en": ["consumer rights armenia"]},
    "data": {"ru": ["персональные данные"], "hy": ["անձնական տվյալներ"], "en": ["personal data armenia"]},
    "debt": {"ru": ["долг армения", "исполнительное производство армения"], "hy": ["պարտք", "հարկադիր կատարում"], "en": ["debt armenia"]},
    "court": {"ru": ["суд армения", "госпошлина армения"], "hy": ["դատարան", "պետական տուրք"], "en": ["court armenia"]},
    "company": {"ru": ["ооо армения", "ип армения"], "hy": ["ՍՊԸ", "անհատ ձեռնարկատեր"], "en": ["llc armenia"]},
    "labour": {"ru": ["трудовой договор армения"], "hy": ["աշխատանքային պայմանագիր", "աշխատողի"], "en": ["employment armenia"]},
    "family": {"ru": ["алименты армения", "наследство армения"], "hy": ["ալիմենտ", "ժառանգություն"], "en": []},
}
ARMENIA = re.compile(r"армени|ереван|armenia|yerevan|\bрa\b|\bra\b", re.I)
COMPANY_NAME = re.compile(r"^[\w\-]+ (սպը|ՍՊԸ|llc armenia|ооо армения)$", re.I)
LETTERS = {"ru": "абвдзиккмнопрстучш", "hy": "աբգդեզիլխկհմնշոպսվտր", "en": "abcdefhilmnoprstw"}


def collect_expand(client: PoliteClient) -> list[dict]:
    out: list[dict] = []
    today = date.today().isoformat()
    for topic, by_lang in EXPAND.items():
        rx = re.compile(TOPIC_WORDS[topic], re.I)
        for lang, seeds in by_lang.items():
            for seed in seeds:
                for letter in dict.fromkeys(LETTERS[lang]):
                    q = f"{seed} {letter}"
                    url, items = suggestions(client, q, lang)
                    for s in items:
                        if NOISE.search(s) or not rx.search(s) or COMPANY_NAME.match(s.strip()):
                            continue
                        # Russian and English queries are about Armenia only when they say so
                        if lang != "hy" and not ARMENIA.search(s):
                            continue
                        out.append({"question": s, "lang": lang, "topic_hint": topic, "source": url,
                                    "date": today, "type": "search_suggest", "seed": q})
    return out


def collect_changes() -> list[dict]:
    """Signals from recent amendments in our base: one per important changed act."""
    path = REPO / "public" / "data" / "changes.json"
    if not path.exists():
        return []
    data = json.loads(path.read_text("utf-8"))
    items = data if isinstance(data, list) else data.get("items", [])
    out = []
    cutoff = f"{date.today().year - 1}-{date.today():%m-%d}"
    for it in items:
        d = it.get("date") or ""
        if d < cutoff:
            continue
        out.append({"question": it.get("title") or it.get("act_title") or "", "lang": "hy",
                    "topic_hint": None, "source": f"https://www.arlis.am/hy/acts/{it.get('act_id') or it.get('arlis_id')}",
                    "date": d, "type": "law_change", "act_id": it.get("act_id") or it.get("arlis_id")})
    return out


def main() -> int:
    client = PoliteClient()
    signals = collect_suggest(client)
    manual = FAQ / "manual_signals.json"
    if manual.exists():
        signals += json.loads(manual.read_text("utf-8"))
    signals += collect_expand(client)
    signals += collect_changes()
    # one signal per (question, source)
    seen, uniq = set(), []
    for s in signals:
        k = (s["question"].strip().lower(), s["source"])
        if s["question"].strip() and k not in seen:
            seen.add(k)
            uniq.append(s)
    FAQ.mkdir(exist_ok=True)
    (FAQ / "raw_signals.json").write_text(
        json.dumps({"generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                    "signals": uniq}, ensure_ascii=False, indent=1), "utf-8")
    by = {}
    for s in uniq:
        by[s["type"]] = by.get(s["type"], 0) + 1
    print(f"{len(uniq)} signals: {by} ({client.network_requests} network requests)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
