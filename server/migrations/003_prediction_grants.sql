DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'krikbuzz_runtime') THEN
    GRANT SELECT (match_id, cycle, innings, over_number, user_id, bucket, points, voided),
          INSERT (match_id, cycle, innings, over_number, user_id, bucket),
          UPDATE (points, voided)
      ON krikbuzz.predictions TO krikbuzz_runtime;
  END IF;
END;
$$;
