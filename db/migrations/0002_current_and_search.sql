-- Step 15, stage 3: the current edition of each act, annexes as units, full-text search.

-- Every consolidated edition and every translation is a document of its own; lists and search
-- show one per act and language. The source's latest_in_source flag is not enough: the 2023 dump
-- keeps it on editions that a fresh download replaced. The current one is the newest document
-- flagged latest in its group (base act, language), else the newest in the group.
ALTER TABLE acts ADD COLUMN is_current boolean NOT NULL DEFAULT false;

CREATE FUNCTION refresh_current() RETURNS integer LANGUAGE sql AS $$
  WITH ranked AS (
    SELECT arlis_id,
           row_number() OVER (
             PARTITION BY COALESCE(base_id, arlis_id), lang
             ORDER BY (doc->>'latest_in_source') = 'true' DESC, arlis_id DESC
           ) = 1 AS cur
    FROM acts
  ), changed AS (
    UPDATE acts a SET is_current = r.cur
    FROM ranked r
    WHERE a.arlis_id = r.arlis_id AND a.is_current IS DISTINCT FROM r.cur
    RETURNING 1
  )
  SELECT count(*)::integer FROM changed;
$$;

SELECT refresh_current();
CREATE INDEX acts_current ON acts (lang, is_current);

-- Annexes are searchable text too; they have no norm address.
ALTER TABLE units DROP CONSTRAINT units_kind_check;
ALTER TABLE units ADD CONSTRAINT units_kind_check
  CHECK (kind IN ('article', 'part', 'point', 'subpoint', 'body', 'annex'));

INSERT INTO units (arlis_id, kind, part, title, text, ord)
SELECT a.arlis_id, 'annex', x.n::text, x.v->>'title', COALESCE(x.v->>'text', ''),
       100000000 + x.n::integer
FROM acts a, jsonb_array_elements(a.doc->'annexes') WITH ORDINALITY AS x(v, n)
WHERE jsonb_typeof(a.doc->'annexes') = 'array';

-- Full-text search over articles, paragraphs of acts without articles and annexes. The vector
-- holds the stems that lib/search/normalize.ts makes (scripts/db/index_search.ts fills it), so
-- the database and the in-memory engine stem the same way; config 'simple' keeps them as they are.
-- Weights: A the article title, D the text.
ALTER TABLE units ADD COLUMN tsv tsvector;
CREATE INDEX units_tsv ON units USING gin (tsv) WHERE tsv IS NOT NULL;
