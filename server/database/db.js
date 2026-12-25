const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

// Store the SQLite database file inside server/database/notes.db
const dbDir = __dirname;
const dbPath = path.join(dbDir, 'notes.db');

// Ensure the database directory exists before opening the file
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

// Open (or automatically create) the SQLite database file
const db = new DatabaseSync(dbPath);

// Enable WAL mode and enforce foreign keys
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

// 1. Existing notes table (user_id added safely via migration below)
db.exec(`
  CREATE TABLE IF NOT EXISTS notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
`);

// 2. Verified user accounts table
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    email_verified INTEGER NOT NULL DEFAULT 1,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME
  );
`);

// 3. Authenticated login sessions table (stores SHA-256 hashed opaque tokens)
db.exec(`
  CREATE TABLE IF NOT EXISTS sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at INTEGER NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
`);

// 4. Temporary pending registrations table (password is bcrypt-hashed, never plaintext)
db.exec(`
  CREATE TABLE IF NOT EXISTS pending_registrations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`);

// 5. Registration OTP verification records (stores scrypt-hashed OTP + salt, never plaintext)
db.exec(`
  CREATE TABLE IF NOT EXISTS email_otps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL COLLATE NOCASE,
    purpose TEXT NOT NULL CHECK(purpose IN ('registration')),
    otp_hash TEXT NOT NULL,
    otp_salt TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 5,
    expires_at INTEGER NOT NULL,
    last_sent_at INTEGER NOT NULL,
    used_at INTEGER,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`);

// 6. Password reset OTP & short-lived reset token records
db.exec(`
  CREATE TABLE IF NOT EXISTS password_reset_otps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    email TEXT NOT NULL COLLATE NOCASE,
    otp_hash TEXT NOT NULL,
    otp_salt TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 5,
    expires_at INTEGER NOT NULL,
    last_sent_at INTEGER NOT NULL,
    used_at INTEGER,
    reset_token_hash TEXT UNIQUE,
    reset_token_expires_at INTEGER,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
`);

// Safely migrate an older single-user notes table by adding user_id if missing
const noteColumns = db.prepare('PRAGMA table_info(notes)').all();
const hasUserIdColumn = noteColumns.some((col) => col.name === 'user_id');
if (!hasUserIdColumn) {
  db.exec('ALTER TABLE notes ADD COLUMN user_id INTEGER REFERENCES users(id) ON DELETE CASCADE;');
  console.log('Migrated notes table: added user_id column.');
}

// Add helpful indexes for fast lookups
db.exec(`
  CREATE INDEX IF NOT EXISTS idx_notes_user_id ON notes(user_id);
  CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
  CREATE INDEX IF NOT EXISTS idx_email_otps_email ON email_otps(email);
  CREATE INDEX IF NOT EXISTS idx_password_reset_otps_email ON password_reset_otps(email);
`);

/**
 * Remove expired sessions, pending registrations, and used/expired OTP records.
 */
function cleanupExpiredAuthRecords() {
  const now = Date.now();
  try {
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
    db.prepare('DELETE FROM pending_registrations WHERE expires_at <= ?').run(now);
    db.prepare('DELETE FROM email_otps WHERE expires_at <= ? OR (used_at IS NOT NULL AND used_at <= ?)').run(
      now,
      now - 10 * 60 * 1000
    );
    db.prepare(
      `DELETE FROM password_reset_otps
       WHERE (expires_at <= ? AND (reset_token_expires_at IS NULL OR reset_token_expires_at <= ?))`
    ).run(now, now);
  } catch (err) {
    console.error('Cleanup error:', err.message);
  }
}

// Clean up expired temporary records on startup
cleanupExpiredAuthRecords();

console.log(`SQLite database ready at: ${dbPath}`);

module.exports = db;
module.exports.cleanupExpiredAuthRecords = cleanupExpiredAuthRecords;
