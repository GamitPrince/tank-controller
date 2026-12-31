-- The login the backend connects as (S-179), apart from the role that holds its rights.
--
-- `python -m tankapi.migrate` runs this, sets the password and runs backend-role-grants.sql
-- (S-197). By hand, as the owner of the tables, after `alembic upgrade head`:
--   psql "service=<name>" -f backend/sql/backend-login.sql
-- It can be repeated. It sets no password; a new login cannot log in until it has one:
--   \password tankapi_app
--
-- tankapi_app owns nothing and has no right of its own: it may do exactly what
-- tankapi_backend may do. Migrations run as the owner instead.

DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'tankapi_backend') THEN
        CREATE ROLE tankapi_backend NOLOGIN;
    END IF;
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'tankapi_app') THEN
        CREATE ROLE tankapi_app LOGIN NOCREATEDB NOCREATEROLE;
    END IF;
    -- One that was there before may have been made with more rights than ours.
    IF EXISTS (
        SELECT FROM pg_roles WHERE rolname IN ('tankapi_backend', 'tankapi_app')
        AND (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)
    ) OR EXISTS (
        SELECT FROM pg_auth_members
        WHERE member IN ('tankapi_backend'::regrole, 'tankapi_app'::regrole)
        AND roleid <> 'tankapi_backend'::regrole
    ) THEN
        RAISE EXCEPTION 'tankapi_backend or tankapi_app has more rights than it may have';
    END IF;
END
$$;

ALTER ROLE tankapi_app LOGIN CONNECTION LIMIT 20;
GRANT tankapi_backend TO tankapi_app;

-- A guard against a slow query by accident, not a security limit: a login may change
-- its own settings.
ALTER ROLE tankapi_app SET statement_timeout = '30s';

-- Lets the owner test the rights with SET ROLE. A login that is not a superuser
-- does not get this by creating the role (PostgreSQL 16 and later).
GRANT tankapi_backend TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
