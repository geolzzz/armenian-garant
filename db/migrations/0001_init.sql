-- Step 15, stage 1: the acts of ARLIS in PostgreSQL (docs/backend-plan.md, section 1).
-- One row per ARLIS document (each consolidated edition and each translation is a document).
-- The full act is kept as jsonb, so lib/data/pg-source.ts returns it unchanged; the columns
-- next to it are what lists, filters and lookups need.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE acts (
  arlis_id        integer PRIMARY KEY CHECK (arlis_id > 0),
  base_id         integer,
  original_id     integer NOT NULL,
  lang            text NOT NULL CHECK (lang IN ('hy', 'ru', 'en')),
  number          text NOT NULL DEFAULT '',
  type            text,
  title           text NOT NULL DEFAULT '',
  status          text,
  organ           text,
  adopted         date,
  signed          date,
  in_force        date,
  lost_force      date,
  -- year used by the list filter: adopted, else signed, else in force
  year            smallint,
  edition_from    date,
  edition_to      date,
  doc_kind        text,
  data_source     text NOT NULL,
  source_url      text,
  fetched_at      timestamptz,
  summary         jsonb NOT NULL,   -- ActSummary, as lib/data/file-source.ts toSummary builds it
  doc             jsonb NOT NULL,   -- the Act as in data/processed/acts/{arlis_id}.json
  content_hash    text NOT NULL,    -- sha256 of the source file: an unchanged file is skipped
  imported_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX acts_base_id ON acts (base_id);
CREATE INDEX acts_original_id ON acts (original_id);
CREATE INDEX acts_list ON acts (lang, type, status);
CREATE INDEX acts_year ON acts (lang, year);
CREATE INDEX acts_edition_from ON acts (lang, edition_from DESC NULLS LAST);
CREATE INDEX acts_number_trgm ON acts USING gin (lower(number) gin_trgm_ops);
CREATE INDEX acts_title_trgm ON acts USING gin (lower(title) gin_trgm_ops);

-- Articles, parts, points and subpoints, one row each, in document order.
-- address is the norm address used everywhere ({arlis_id}:art{N}:p{N}:pt{N});
-- A subpoint has no address of its own (address is null; article, part, point give its parent),
-- nor do paragraphs of acts without articles (kind 'body', top-level parts). A unit number that
-- repeats inside one act (a fault of the source) keeps the address on its first occurrence only.
CREATE TABLE units (
  id              bigserial PRIMARY KEY,
  arlis_id        integer NOT NULL REFERENCES acts (arlis_id) ON DELETE CASCADE,
  address         text UNIQUE,
  -- the same unit in the base act, to follow it across editions ({base_id}:art{N}...)
  base_address    text,
  kind            text NOT NULL CHECK (kind IN ('article', 'part', 'point', 'subpoint', 'body')),
  article         text,
  part            text,
  point           text,
  subpoint        text,
  title           text,
  text            text NOT NULL DEFAULT '',
  status          text,
  ord             integer NOT NULL
);

CREATE INDEX units_act ON units (arlis_id, ord);
CREATE INDEX units_base_address ON units (base_address);

-- Editions of an act as the act lists them (act.editions).
CREATE TABLE editions (
  arlis_id                integer NOT NULL REFERENCES acts (arlis_id) ON DELETE CASCADE,
  ord                     integer NOT NULL,
  date                    date,
  changing_act_id         integer,
  changing_act            text,
  consolidated_id         integer,
  consolidated_available  boolean NOT NULL DEFAULT false,
  PRIMARY KEY (arlis_id, ord)
);

CREATE INDEX editions_consolidated ON editions (consolidated_id);
CREATE INDEX editions_changing_act ON editions (changing_act_id);

-- Links between acts (act.relations): amended_by, amends, related, precedents, ...
CREATE TABLE relations (
  from_id   integer NOT NULL REFERENCES acts (arlis_id) ON DELETE CASCADE,
  kind      text NOT NULL,
  to_id     integer NOT NULL,
  PRIMARY KEY (from_id, kind, to_id)
);

CREATE INDEX relations_to ON relations (to_id, kind);
