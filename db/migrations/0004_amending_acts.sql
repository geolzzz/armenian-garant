-- Step 15: acts that only amend or repeal other acts. Their text is merged into the consolidated
-- edition of the act they change, so the AI lawyer must cite that edition, not them. Such an act
-- is named as a changing act in some edition list, or says so in its title.
ALTER TABLE acts ADD COLUMN is_amending boolean NOT NULL DEFAULT false;

CREATE FUNCTION refresh_amending() RETURNS integer LANGUAGE sql AS $$
  WITH flagged AS (
    SELECT a.arlis_id,
           EXISTS (SELECT 1 FROM editions e WHERE e.changing_act_id = a.arlis_id)
           OR (upper(a.title) LIKE '%ԿԱՏԱՐԵԼՈՒ ՄԱՍԻՆ%'
               AND (upper(a.title) LIKE '%ՓՈՓՈԽՈՒԹՅՈՒՆ%' OR upper(a.title) LIKE '%ԼՐԱՑՈՒՄ%'))
           OR upper(a.title) LIKE '%ՈՒԺԸ ԿՈՐՑՐԱԾ ՃԱՆԱՉԵԼՈՒ ՄԱՍԻՆ%'
           OR upper(a.title) LIKE '%О ВНЕСЕНИИ ИЗМЕНЕН%'
           OR upper(a.title) LIKE '%О ВНЕСЕНИИ ДОПОЛНЕН%'
           OR upper(a.title) LIKE '%ON AMENDMENT%' AS amending
    FROM acts a
  ), changed AS (
    UPDATE acts a SET is_amending = f.amending
    FROM flagged f
    WHERE a.arlis_id = f.arlis_id AND a.is_amending IS DISTINCT FROM f.amending
    RETURNING 1
  )
  SELECT count(*)::integer FROM changed;
$$;

SELECT refresh_amending();
