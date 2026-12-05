"""Spheres of monitoring (step 14): what a user can follow. Titles are written by hand in three
languages; which acts and articles belong to a sphere is assigned by build_topics.py."""

SPHERES = [
    ("labour", "Աշխատանքային հարաբերություններ", "Трудовые отношения", "Labour relations"),
    ("tax", "Հարկեր և մաքսային կարգավորում", "Налоги и таможня", "Taxes and customs"),
    ("company", "Ընկերություններ և անհատ ձեռնարկատերեր", "Компании и ИП", "Companies and sole proprietors"),
    ("property", "Անշարժ գույք և վարձակալություն", "Недвижимость и аренда", "Real estate and lease"),
    ("contracts", "Պայմանագրեր և պարտավորություններ", "Договоры и обязательства", "Contracts and obligations"),
    ("banking", "Բանկեր, ֆինանսներ և ապահովագրություն", "Банки, финансы и страхование", "Banking, finance and insurance"),
    ("data", "Անձնական տվյալներ և տեղեկատվություն", "Персональные данные и информация", "Personal data and information"),
    ("foreigners", "Օտարերկրացիներ, միգրացիա և քաղաքացիություն", "Иностранцы, миграция и гражданство", "Foreigners, migration and citizenship"),
    ("court", "Դատարաններ, դատավարություն և հարկադիր կատարում", "Суды, процесс и исполнение решений", "Courts, procedure and enforcement"),
    ("family", "Ընտանիք և ժառանգություն", "Семья и наследство", "Family and inheritance"),
    ("consumer", "Սպառողների իրավունքներ և մրցակցություն", "Права потребителей и конкуренция", "Consumer rights and competition"),
    ("traffic", "Ճանապարհային երթևեկություն", "Дорожное движение", "Road traffic"),
    ("criminal", "Քրեական իրավունք և քրեական դատավարություն", "Уголовное право и процесс", "Criminal law and procedure"),
    ("public", "Պետական կառավարում, գնումներ և վարչական իրավախախտումներ", "Госуправление, закупки и административные правонарушения", "Public administration, procurement and administrative offences"),
]

IDS = [s[0] for s in SPHERES]
