-- Run from an authenticated psql session connected to the postgres database.
-- This file creates only missing objects; it does not store a password.
\set ON_ERROR_STOP on

SELECT 'CREATE ROLE fareway_dev LOGIN'
WHERE NOT EXISTS (
  SELECT 1 FROM pg_roles WHERE rolname = 'fareway_dev'
)
\gexec

SELECT 'CREATE DATABASE fareway_laundry_dev OWNER fareway_dev'
WHERE NOT EXISTS (
  SELECT 1 FROM pg_database WHERE datname = 'fareway_laundry_dev'
)
\gexec

SELECT
  r.rolname AS role_name,
  r.rolcanlogin AS can_login,
  d.datname AS database_name,
  pg_get_userbyid(d.datdba) AS database_owner,
  pg_encoding_to_char(d.encoding) AS database_encoding
FROM pg_roles AS r
JOIN pg_database AS d ON d.datname = 'fareway_laundry_dev'
WHERE r.rolname = 'fareway_dev';
