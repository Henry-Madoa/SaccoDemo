-- Web service access key scopes: a key can be limited to reading, to named services, and to a
-- request rate of its own — so an integration gets exactly the surface it needs, not the whole
-- of the user's permissions.
ALTER TABLE "web_service_access_key"
  ADD COLUMN IF NOT EXISTS "scope" TEXT NOT NULL DEFAULT 'READ_WRITE',
  ADD COLUMN IF NOT EXISTS "services" TEXT,
  ADD COLUMN IF NOT EXISTS "rate_limit_per_minute" INTEGER;
