-- Step 15, stage 4: accounts, roles, sessions, the user's synced stores and the audit log.
-- Login is by a one-time link sent to the e-mail address; there are no passwords. Tokens and
-- session ids are stored only as SHA-256 hashes, so a copy of the database does not let anyone in.

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL CHECK (email = lower(email) AND email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role text NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'editor', 'admin')),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz,
  -- when the browser's stores were merged into the account (first login)
  store_imported_at timestamptz,
  disabled_at timestamptz
);
CREATE UNIQUE INDEX users_email ON users (email);

CREATE TABLE login_tokens (
  token_hash bytea PRIMARY KEY,
  email text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  -- page to open after login, a path on this site
  next text CHECK (next IS NULL OR next ~ '^/[^/\\]')
);
CREATE INDEX login_tokens_email ON login_tokens (email, created_at);

CREATE TABLE sessions (
  id_hash bytea PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  last_seen_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user ON sessions (user_id);

-- The browser stores that follow the account (lib/client/local-store.ts): one JSON value per key.
CREATE TABLE user_store (
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  key text NOT NULL CHECK (key ~ '^(profile|bookmarks|follows|journal|votes|lawScale|marks:[0-9]{1,9})$'),
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key)
);

-- Who did what, without content: login, logout, role changes, editors' decisions. The application
-- only inserts into it.
CREATE TABLE audit_log (
  id bigserial PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  user_id uuid,
  action text NOT NULL,
  target text
);
CREATE INDEX audit_log_user ON audit_log (user_id, at);
