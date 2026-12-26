DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'krikbuzz_runtime') THEN
    GRANT SELECT (id, match_id, user_id, text, created_at), INSERT (match_id, user_id, text)
      ON krikbuzz.chat_messages TO krikbuzz_runtime;
  END IF;
END;
$$;
