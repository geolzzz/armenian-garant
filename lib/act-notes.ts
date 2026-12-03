// Amendment notes of an Armenian article, read into facts for the status plaques:
// "(12-րդ հոդվածը փոփ. 25.12.06 ՀՕ-68-Ն, խմբ. 19.06.15 ՀՕ-74-Ն)" -> amended 2006, new wording 2015.
// Only the Armenian original is read: translations word their notes differently and describe
// older editions.

export type ChangeKind = "amended" | "wording" | "repealed";

export interface NoteChange {
  kind: ChangeKind;
  /** ISO date of the changing act. */
  date: string;
  /** Number of the changing act as written (ՀՕ-74-Ն). */
  act: string;
}

export interface NoteFacts {
  /** Every change named in the notes, oldest first. */
  changes: NoteChange[];
  /** Changes adopted but in force (or ending) later: "ուժի մեջ է մտնում 2027 թվականի հունվարի 1-ից". */
  future: { date: string; act: string | null; until: boolean }[];
  /** Constitutional Court decisions that found a provision unconstitutional (and not since fixed). */
  unconstitutional: { date: string; act: string }[];
}

const MONTHS: Record<string, string> = {
  հունվարի: "01",
  փետրվարի: "02",
  մարտի: "03",
  ապրիլի: "04",
  մայիսի: "05",
  հունիսի: "06",
  հուլիսի: "07",
  օգոստոսի: "08",
  սեպտեմբերի: "09",
  հոկտեմբերի: "10",
  նոյեմբերի: "11",
  դեկտեմբերի: "12",
};

// "16.12.16 ՀՕ-10-Ն", "03.03.15 ՍԴՈ-1192"
const PAIR = /(\d{2})\.(\d{2})\.(\d{2}|\d{4})\s+((?:ՀՕ|ՍԴՈ|ՀՀԿ)-\d+(?:-Ն)?)/g;
const OPS: [RegExp, ChangeKind][] = [
  [/ուժը\s+կորցրել/, "repealed"],
  [/խմբ\./, "wording"],
  [/(?:փոփ|լրաց)\./, "amended"],
];
const LONG_DATE =
  /(\d{4})\s+թվականի\s+(հունվարի|փետրվարի|մարտի|ապրիլի|մայիսի|հունիսի|հուլիսի|օգոստոսի|սեպտեմբերի|հոկտեմբերի|նոյեմբերի|դեկտեմբերի)\s+(\d{1,2})/;

function iso(dd: string, mm: string, yy: string): string {
  const y = yy.length === 4 ? yy : Number(yy) > 50 ? `19${yy}` : `20${yy}`;
  return `${y}-${mm}-${dd}`;
}

/** Facts of one article's notes. `today` (ISO) decides what is still in the future. */
export function readNotes(notes: string[], today: string): NoteFacts {
  const out: NoteFacts = { changes: [], future: [], unconstitutional: [] };
  for (const raw of notes) {
    // The Armenian one-dot leader (U+2024) often stands for the full stop.
    const note = raw.replace(/․/g, ".");

    if (/ՍԴՈ-\d+/.test(note) && /ճանաչ(?:վել|ված)/.test(note)) {
      if (/համապատասխանեցվել/.test(note)) continue; // fixed by a later law
      const m = [...note.matchAll(PAIR)].find((p) => p[4].startsWith("ՍԴՈ"));
      if (m)
        out.unconstitutional.push({ date: iso(m[1], m[2], m[3]), act: m[4] });
      continue;
    }

    const later = /ուժի\s+մեջ\s+(?:է|են)\s+մտնում/.test(note);
    const until = /գործում\s+է\s+մինչև/.test(note);
    if (later || until) {
      const d = note.match(LONG_DATE);
      if (d) {
        const date = `${d[1]}-${MONTHS[d[2]]}-${d[3].padStart(2, "0")}`;
        const act = [...note.matchAll(PAIR)][0]?.[4] ?? null;
        if (date > today) out.future.push({ date, act, until });
      }
      continue;
    }

    // Operations apply to the date-act pairs that follow them, until the next operation.
    let kind: ChangeKind | null = null;
    let at = 0;
    for (const m of note.matchAll(PAIR)) {
      const before = note.slice(at, m.index);
      let last = -1;
      for (const [rx, k] of OPS) {
        const g = new RegExp(rx.source, "g");
        for (const hit of before.matchAll(g))
          if (hit.index! > last) {
            last = hit.index!;
            kind = k;
          }
      }
      // "փոփ., խմբ. 17.12.25 …": the strongest operation of the group wins.
      if (/խմբ\./.test(before) && kind === "amended") kind = "wording";
      if (/ուժը\s+կորցրել/.test(before)) kind = "repealed";
      at = m.index! + m[0].length;
      if (kind && !m[4].startsWith("ՍԴՈ"))
        out.changes.push({ kind, date: iso(m[1], m[2], m[3]), act: m[4] });
    }
  }
  out.changes.sort((a, b) => a.date.localeCompare(b.date));
  return out;
}
