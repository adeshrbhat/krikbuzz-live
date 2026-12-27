DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'krikbuzz_runtime') THEN
    GRANT SELECT (match_id, innings, over_number, delivery, line),
          INSERT (match_id, innings, over_number, delivery, line)
      ON krikbuzz.commentary_cache TO krikbuzz_runtime;
  END IF;
END;
$$;
