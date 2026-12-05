// Abbreviations and names of codes in three languages, keyed by the ARLIS base act id.
// Used by the query interpreter: «ГК 15», «ՔՕ 15», «CC art. 15» → article 15 of the Civil Code.
export interface CodeRef {
  base: number;
  abbr: string[];
  /** Name stems are matched on normalised words, so inflected forms work («гражданского кодекса»). */
  names: string[];
}

export const CODES: CodeRef[] = [
  {
    base: 102510,
    abbr: ["конст", "սահմ"],
    names: ["конституция", "սահմանադրություն", "constitution"],
  },
  {
    base: 29,
    abbr: ["гк", "քօ", "cc"],
    names: ["гражданский кодекс", "քաղաքացիական օրենսգիրք", "civil code"],
  },
  {
    base: 120057,
    abbr: ["гпк", "քդօ", "cpc"],
    names: [
      "гражданский процессуальный кодекс",
      "քաղաքացիական դատավարության օրենսգիրք",
      "civil procedure code",
    ],
  },
  {
    base: 51,
    abbr: ["тк", "աօ", "lc"],
    names: [
      "трудовой кодекс",
      "աշխատանքային օրենսգիրք",
      "labour code",
      "labor code",
    ],
  },
  {
    base: 109017,
    abbr: ["нк", "tc"],
    names: ["налоговый кодекс", "հարկային օրենսգիրք", "tax code"],
  },
  {
    base: 153080,
    abbr: ["ук", "քրօ", "crc"],
    names: ["уголовный кодекс", "քրեական օրենսգիրք", "criminal code"],
  },
  {
    base: 154763,
    abbr: ["упк", "քրդօ", "crpc"],
    names: [
      "уголовно-процессуальный кодекс",
      "քրեական դատավարության օրենսգիրք",
      "criminal procedure code",
    ],
  },
  {
    base: 87705,
    abbr: ["апк", "вдк", "վդօ", "apc"],
    names: [
      "административно-процессуальный кодекс",
      "վարչական դատավարության օրենսգիրք",
      "administrative procedure code",
    ],
  },
  {
    base: 20,
    abbr: ["коап", "кап", "кап ра", "վիվօ", "cao"],
    names: [
      "кодекс об административных правонарушениях",
      "վարչական իրավախախտումների վերաբերյալ օրենսգիրք",
      "code of administrative offences",
    ],
  },
  {
    base: 49,
    abbr: ["ск", "ըօ", "fc"],
    names: ["семейный кодекс", "ընտանեկան օրենսգիրք", "family code"],
  },
  {
    base: 39,
    abbr: ["зк", "ldc"],
    names: ["земельный кодекс", "հողային օրենսգիրք", "land code"],
  },
  {
    base: 41,
    abbr: ["вк", "ջօ", "wc"],
    names: ["водный кодекс", "ջրային օրենսգիրք", "water code"],
  },
  {
    base: 21354,
    abbr: ["лк", "անտօ"],
    names: ["лесной кодекс", "անտառային օրենսգիրք", "forest code"],
  },
  {
    base: 72865,
    abbr: ["кн"],
    names: ["кодекс о недрах", "ընդերքի մասին օրենսգիրք", "subsoil code"],
  },
  {
    base: 119531,
    abbr: ["судк", "դօ", "jc"],
    names: ["судебный кодекс", "դատական օրենսգիրք", "judicial code"],
  },
  {
    base: 105967,
    abbr: ["ик", "ընտրօ", "ec"],
    names: ["избирательный кодекс", "ընտրական օրենսգիրք", "electoral code"],
  },
  {
    base: 164938,
    abbr: ["уик", "քկօ"],
    names: [
      "уголовно-исполнительный кодекс",
      "քրեակատարողական օրենսգիրք",
      "penitentiary code",
    ],
  },
];
