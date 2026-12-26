DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'krikbuzz_runtime') THEN
    GRANT SELECT (id, email, name, role, password_hash),
          INSERT (email, name, role, password_hash),
          UPDATE (password_hash)
      ON krikbuzz.users TO krikbuzz_runtime;
  END IF;
END;
$$;
