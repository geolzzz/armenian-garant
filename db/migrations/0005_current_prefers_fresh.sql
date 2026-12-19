-- The current edition of an act: a document fetched from arlis.am outranks the 2023 opendata dump,
-- whose latest_in_source flags are frozen at 14.04.2023. Without this, an act that lost force or
-- got a new edition after the dump kept its 2023 text as current (e.g. the law on enforcement of
-- judicial acts, repealed 01.01.2026).
CREATE OR REPLACE FUNCTION refresh_current() RETURNS integer LANGUAGE sql AS $$
  WITH ranked AS (
    SELECT arlis_id,
           row_number() OVER (
             PARTITION BY COALESCE(base_id, arlis_id), lang
             ORDER BY (doc->>'data_source') = 'arlis.am' DESC,
                      (doc->>'latest_in_source') = 'true' DESC,
                      arlis_id DESC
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
