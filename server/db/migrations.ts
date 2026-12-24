/**
 * The database, step by step. Each entry is applied once, in order, inside a transaction (PRAGMA user_version counts them).
 * Never change an existing entry: add a new one at the end.
 */
export const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE users (
    id TEXT PRIMARY KEY, email TEXT NOT NULL COLLATE NOCASE UNIQUE,
    first_name TEXT NOT NULL, last_name TEXT NOT NULL, password TEXT NOT NULL, created_at TEXT NOT NULL
  );
  CREATE TABLE roles (id TEXT PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE UNIQUE, description TEXT, created_at TEXT NOT NULL);
  CREATE TABLE role_permissions (
    role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE, permission TEXT NOT NULL, PRIMARY KEY (role_id, permission)
  );
  CREATE TABLE user_roles (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE, PRIMARY KEY (user_id, role_id)
  );
  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at TEXT NOT NULL
  );
  CREATE TABLE folders (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, parent_id TEXT REFERENCES folders(id),
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  );
  CREATE UNIQUE INDEX folders_name ON folders (ifnull(parent_id, ''), name);
  CREATE TABLE themes (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, parent_id TEXT REFERENCES themes(id),
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  );
  CREATE UNIQUE INDEX themes_name ON themes (ifnull(parent_id, ''), name);
  CREATE TABLE keywords (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE);
  CREATE TABLE keyword_themes (
    keyword_id TEXT NOT NULL REFERENCES keywords(id) ON DELETE CASCADE,
    theme_id TEXT NOT NULL REFERENCES themes(id) ON DELETE CASCADE, PRIMARY KEY (keyword_id, theme_id)
  );
  CREATE TABLE files (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, objet TEXT, folder_id TEXT REFERENCES folders(id),
    date_texte TEXT, commentaire TEXT, stored_name TEXT, size INTEGER NOT NULL DEFAULT 0, sha256 TEXT,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  );
  CREATE UNIQUE INDEX files_name ON files (ifnull(folder_id, ''), name);
  CREATE INDEX files_date ON files (date_texte);
  CREATE TABLE file_keywords (
    file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    keyword_id TEXT NOT NULL REFERENCES keywords(id) ON DELETE CASCADE, PRIMARY KEY (file_id, keyword_id)
  );
  CREATE INDEX file_keywords_k ON file_keywords (keyword_id);
  CREATE TABLE file_themes (
    file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    theme_id TEXT NOT NULL REFERENCES themes(id) ON DELETE CASCADE, PRIMARY KEY (file_id, theme_id)
  );
  CREATE INDEX file_themes_t ON file_themes (theme_id);
  `,
  `
  CREATE INDEX files_folder ON files (folder_id);
  CREATE INDEX files_added ON files (created_at);
  CREATE INDEX files_sha ON files (sha256);
  CREATE TABLE trash (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, stored_name TEXT, size INTEGER NOT NULL DEFAULT 0,
    data TEXT NOT NULL, deleted_at TEXT NOT NULL, deleted_by TEXT
  );
  CREATE TABLE views (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE, seen_at TEXT NOT NULL, PRIMARY KEY (user_id, file_id)
  );
  CREATE INDEX views_f ON views (file_id);
  `,
  // 4.0: activity journal and temporary passwords. The database itself refuses to rewrite the journal,
  // and to erase anything less than a year old, even if the application asks for it by mistake.
  `
  ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, user_id TEXT, user_name TEXT NOT NULL,
    ip TEXT NOT NULL, action TEXT NOT NULL, target TEXT, detail TEXT
  );
  CREATE INDEX audit_at ON audit_log (at);
  CREATE INDEX audit_action ON audit_log (action, at);
  CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit_log
    BEGIN SELECT RAISE(ABORT, 'the journal cannot be changed'); END;
  CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit_log
    WHEN old.at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-365 days')
    BEGIN SELECT RAISE(ABORT, 'the journal is kept for at least one year'); END;
  CREATE INDEX folders_parent ON folders (parent_id);
  CREATE INDEX themes_parent ON themes (parent_id);
  CREATE INDEX sessions_user ON sessions (user_id);
  -- The orders of the files page, ready in advance.
  CREATE INDEX files_by_name ON files (name COLLATE NOCASE);
  CREATE INDEX files_by_date ON files (date_texte IS NULL, date_texte DESC, name);
  CREATE INDEX files_missing ON files (id) WHERE stored_name IS NULL;
  `,
];
