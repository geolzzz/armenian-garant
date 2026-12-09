-- Step 15, stage 2 (rest): court practice, editorial answers and the RA-RF map in PostgreSQL.
-- Filled by scripts/db/import_side.py from public/data (and data/processed/practice for the texts
-- of decisions without legal positions). Each set is replaced whole in one transaction.

-- Decisions of the Court of Cassation and the Constitutional Court. The parties are not stored
-- and nothing here is indexed by a person's name (CLAUDE.md, rule 5).
CREATE TABLE decisions (
  id          text PRIMARY KEY CHECK (id ~ '^(cass|cc)-[0-9]{1,6}$'),
  court       text NOT NULL,
  chamber     text,
  date        date,
  summary     jsonb NOT NULL,  -- DecisionListItem (public/data/practice/index.json)
  doc         jsonb,           -- Decision without the parties; null when the text is not downloaded
  positions   jsonb            -- DecisionPositions, when legal positions were extracted
);

CREATE INDEX decisions_date ON decisions (date DESC NULLS LAST);

-- Norms a decision cites, by base act: an edition-independent key, so practice shows on the
-- current edition of any act in the base.
CREATE TABLE decision_norms (
  decision_id text NOT NULL REFERENCES decisions (id) ON DELETE CASCADE,
  base_id     integer NOT NULL,
  article     text NOT NULL,
  part        text,
  point       text,
  edition_id  integer,
  count       integer NOT NULL DEFAULT 1 CHECK (count > 0),
  tagged      boolean NOT NULL DEFAULT false
);

CREATE INDEX decision_norms_base ON decision_norms (base_id, article);
CREATE INDEX decision_norms_decision ON decision_norms (decision_id);

-- Acts named in practice (public/data/practice/acts.json), by the key the decisions use.
CREATE TABLE practice_acts (
  key   text PRIMARY KEY,
  data  jsonb NOT NULL
);

-- Editorial answers (steps 10-11): all questions, published answers only.
CREATE TABLE faq_questions (
  id    text PRIMARY KEY,
  ord   integer NOT NULL,
  data  jsonb NOT NULL
);

CREATE TABLE faq_answers (
  id    text PRIMARY KEY REFERENCES faq_questions (id) ON DELETE CASCADE,
  data  jsonb NOT NULL
);

-- "{arlis_id}:art{N}" -> published answers citing that article.
CREATE TABLE faq_norms (
  article    text NOT NULL,
  answer_id  text NOT NULL REFERENCES faq_answers (id) ON DELETE CASCADE,
  PRIMARY KEY (article, answer_id)
);

-- RA -> RF map (step 16) by "{base_id}:art{N}", and the Russian articles it points to.
-- The lawyer's decisions over the map stay in lib/compare/concordance_edits.json for now.
CREATE TABLE rf_concordance (
  key   text PRIMARY KEY,
  data  jsonb NOT NULL
);

CREATE TABLE rf_articles (
  key   text PRIMARY KEY,
  data  jsonb NOT NULL
);

-- Single documents of the site (the FAQ tree, ...), by name.
CREATE TABLE site_documents (
  key         text PRIMARY KEY,
  data        jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
