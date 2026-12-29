-- The login the backend connects as (S-179), apart from the role that holds its rights.
--
-- Run once as the owner of the tables, after `alembic upgrade head`, then run
-- backend-role-grants.sql:
--   psql "service=<name>" -f backend/sql/backend-login.sql
-- It has no password, so it cannot log in yet. Set one by hand, never in a file:
--   \password tankapi_app
--
-- tankapi_app owns nothing and has no right of its own: it may do exactly what
-- tankapi_backend may do. Migrations and the 90-day trim run as the owner instead.

CREATE ROLE tankapi_backend NOLOGIN;
CREATE ROLE tankapi_app LOGIN NOCREATEDB NOCREATEROLE CONNECTION LIMIT 20;
GRANT tankapi_backend TO tankapi_app;

-- A guard against a slow query by accident, not a security limit: a login may change
-- its own settings.
ALTER ROLE tankapi_app SET statement_timeout = '30s';

-- Lets the owner test the rights with SET ROLE. A login that is not a superuser
-- does not get this by creating the role (PostgreSQL 16 and later).
GRANT tankapi_backend TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
