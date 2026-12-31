-- Typo-tolerant code search
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX "CodeDictionary_searchText_trgm" ON "CodeDictionary" USING gin ("searchText" gin_trgm_ops);

-- Audit log: hash-chained and append-only, enforced below the application.
CREATE FUNCTION audit_row_hash(r "AuditLog") RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT encode(sha256(convert_to(
    jsonb_build_array(r.seq, r.id, extract(epoch from r.at)::text, r."practiceId", r."userId", r.role,
      r.action, r.entity, r."entityId", r.detail, r.ip, r."prevHash")::text, 'UTF8')), 'hex')
$$;

CREATE FUNCTION audit_chain() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE last_row "AuditLog";
BEGIN
  -- One writer at a time, so seq and prevHash can never fork.
  PERFORM pg_advisory_xact_lock(74100);
  SELECT * INTO last_row FROM "AuditLog" ORDER BY seq DESC LIMIT 1;
  NEW.seq := COALESCE(last_row.seq, 0) + 1;
  NEW."prevHash" := COALESCE(last_row.hash, '');
  NEW.hash := audit_row_hash(NEW);
  RETURN NEW;
END $$;

CREATE TRIGGER audit_chain BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION audit_chain();

CREATE FUNCTION audit_refuse() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'AuditLog is append-only';
END $$;

CREATE TRIGGER audit_no_change BEFORE UPDATE OR DELETE ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION audit_refuse();
CREATE TRIGGER audit_no_truncate BEFORE TRUNCATE ON "AuditLog" FOR EACH STATEMENT EXECUTE FUNCTION audit_refuse();

-- Returns the first broken row, or nothing when the chain is intact.
CREATE FUNCTION audit_verify() RETURNS TABLE(broken_seq bigint) LANGUAGE sql STABLE AS $$
  SELECT seq FROM (
    SELECT a.seq, a.hash, audit_row_hash(a) AS expect, a."prevHash" AS prev,
      COALESCE(lag(a.hash) OVER (ORDER BY a.seq), '') AS want_prev,
      row_number() OVER (ORDER BY a.seq) AS rn
    FROM "AuditLog" a
  ) t WHERE hash <> expect OR prev <> want_prev OR seq <> rn ORDER BY seq LIMIT 1
$$;
