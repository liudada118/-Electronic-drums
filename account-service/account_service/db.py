"""SQLite storage: one short-lived connection per transaction, schema versioned with PRAGMA user_version."""
from __future__ import annotations

import sqlite3
from contextlib import contextmanager
from pathlib import Path

# Each entry moves the database one version forward. Never edit a released entry: append a new one.
MIGRATIONS = (
    """
    CREATE TABLE users (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,  -- AUTOINCREMENT: the id of a deleted account is never reused
        phone         TEXT NOT NULL UNIQUE,
        nickname      TEXT NOT NULL,
        password_hash TEXT,
        role          TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
        status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
        created_at    REAL NOT NULL,
        last_login_at REAL
    );
    CREATE TABLE sms_codes (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        phone       TEXT NOT NULL,
        purpose     TEXT NOT NULL,
        code_hash   TEXT NOT NULL,
        created_at  REAL NOT NULL,
        expires_at  REAL NOT NULL,
        attempts    INTEGER NOT NULL DEFAULT 0,
        consumed_at REAL,
        ip          TEXT
    );
    CREATE INDEX sms_codes_lookup ON sms_codes (phone, purpose, id);
    CREATE TABLE sessions (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        token_hash   TEXT NOT NULL UNIQUE,
        user_id      INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        method       TEXT NOT NULL,
        created_at   REAL NOT NULL,
        expires_at   REAL NOT NULL,
        last_seen_at REAL NOT NULL
    );
    CREATE INDEX sessions_user ON sessions (user_id);
    CREATE TABLE user_data (
        user_id    INTEGER PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
        favorites  TEXT,
        history    TEXT,
        recording  TEXT,
        updated_at REAL NOT NULL
    );
    CREATE TABLE audit_log (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        actor_id   INTEGER,
        action     TEXT NOT NULL,
        target_id  INTEGER,
        detail     TEXT,
        created_at REAL NOT NULL
    );
    CREATE TABLE rate_events (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        bucket     TEXT NOT NULL,
        key        TEXT NOT NULL,
        created_at REAL NOT NULL
    );
    CREATE INDEX rate_events_lookup ON rate_events (bucket, key, created_at);
    """,
    # 2: fixed-account admin sessions and the content library (songs, chart versions, licenses).
    """
    CREATE TABLE admin_sessions (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        token_hash   TEXT NOT NULL UNIQUE,
        credential   TEXT NOT NULL,  -- digest of the user name and password hash the session was opened with
        created_at   REAL NOT NULL,
        expires_at   REAL NOT NULL,
        last_seen_at REAL NOT NULL
    );

    CREATE TABLE songs (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        title        TEXT NOT NULL,
        artist       TEXT NOT NULL DEFAULT '',
        bpm          INTEGER,
        difficulty   TEXT NOT NULL DEFAULT 'normal' CHECK (difficulty IN ('easy', 'normal', 'hard', 'expert')),
        status       TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
        audio_url    TEXT NOT NULL DEFAULT '',
        cover_url    TEXT NOT NULL DEFAULT '',
        tags         TEXT NOT NULL DEFAULT '',
        created_at   REAL NOT NULL,
        updated_at   REAL NOT NULL,
        published_at REAL
    );
    CREATE INDEX songs_status ON songs (status);

    CREATE TABLE charts (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        song_id      INTEGER NOT NULL REFERENCES songs (id) ON DELETE CASCADE,
        version      INTEGER NOT NULL,
        difficulty   TEXT NOT NULL CHECK (difficulty IN ('easy', 'normal', 'hard', 'expert')),
        note_count   INTEGER NOT NULL DEFAULT 0,
        duration_ms  INTEGER NOT NULL DEFAULT 0,
        status       TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
        data         TEXT,
        created_at   REAL NOT NULL,
        published_at REAL,
        UNIQUE (song_id, version)
    );
    CREATE INDEX charts_song ON charts (song_id);

    CREATE TABLE licenses (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        song_id      INTEGER NOT NULL REFERENCES songs (id) ON DELETE CASCADE,
        provider     TEXT NOT NULL,
        license_type TEXT NOT NULL DEFAULT '',
        starts_at    REAL,
        expires_at   REAL,
        status       TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
        note         TEXT NOT NULL DEFAULT '',
        created_at   REAL NOT NULL,
        updated_at   REAL NOT NULL
    );
    CREATE INDEX licenses_song ON licenses (song_id);
    CREATE INDEX licenses_expiry ON licenses (expires_at);
    """,
    # 3: scores after the service replayed them, and the circles whose boards they appear on.
    """
    CREATE TABLE score_submissions (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id      INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        item_id      TEXT NOT NULL,
        difficulty   TEXT NOT NULL CHECK (difficulty IN ('easy', 'normal')),
        speed        REAL NOT NULL,
        score        INTEGER NOT NULL CHECK (score >= 0 AND score <= 100),
        hits         INTEGER NOT NULL,
        perfect      INTEGER NOT NULL,
        good_        INTEGER NOT NULL,
        miss         INTEGER NOT NULL,
        wrong        INTEGER NOT NULL,
        extra        INTEGER NOT NULL,
        max_combo    INTEGER NOT NULL,
        total        INTEGER NOT NULL,
        chart_hash   TEXT NOT NULL,
        submitted_at REAL NOT NULL
    );
    CREATE INDEX ss_board ON score_submissions (item_id, score DESC, submitted_at);
    CREATE INDEX ss_user  ON score_submissions (user_id, item_id, score DESC);
    CREATE INDEX ss_week  ON score_submissions (item_id, submitted_at, score DESC);
    CREATE TABLE circles (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        name        TEXT NOT NULL,
        owner_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        invite_code TEXT NOT NULL UNIQUE,
        created_at  REAL NOT NULL
    );
    CREATE INDEX circles_owner  ON circles (owner_id);
    CREATE INDEX circles_invite ON circles (invite_code);
    CREATE TABLE circle_members (
        circle_id INTEGER NOT NULL REFERENCES circles (id) ON DELETE CASCADE,
        user_id   INTEGER NOT NULL REFERENCES users (id)   ON DELETE CASCADE,
        joined_at REAL NOT NULL,
        PRIMARY KEY (circle_id, user_id)
    );
    CREATE INDEX cm_user ON circle_members (user_id);
    """,
    # 4: taking part in the public board, and what a second device needs to merge instead of overwrite.
    # SQLite only adds one column per statement; executescript runs them all.
    """
    ALTER TABLE users ADD COLUMN on_board INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE user_data ADD COLUMN fav_ops TEXT;
    ALTER TABLE user_data ADD COLUMN rec_updated_at REAL;
    ALTER TABLE user_data ADD COLUMN clear_before REAL;
    """,
    # 5: circles that can be recommended (visibility private / public / featured, member_cap 0 = no limit), the
    # recommendations a player waved away, and one board per song, difficulty and speed.
    """
    ALTER TABLE circles ADD COLUMN visibility TEXT NOT NULL DEFAULT 'private';
    ALTER TABLE circles ADD COLUMN member_cap INTEGER NOT NULL DEFAULT 0;
    CREATE TABLE circle_rec_dismissals (
        user_id      INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        circle_id    INTEGER NOT NULL REFERENCES circles (id) ON DELETE CASCADE,
        dismissed_at REAL NOT NULL,
        PRIMARY KEY (user_id, circle_id)
    );
    CREATE INDEX ss_board_key ON score_submissions (item_id, difficulty, speed, submitted_at, score);
    """,
)


class Database:
    def __init__(self, path: Path):
        self.path = Path(path)

    def _connect(self) -> sqlite3.Connection:
        # isolation_level=None: transactions are opened and closed explicitly in tx().
        conn = sqlite3.connect(self.path, timeout=5, isolation_level=None)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        return conn

    def init(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        conn = self._connect()
        try:
            conn.execute("PRAGMA journal_mode = WAL")
            version = conn.execute("PRAGMA user_version").fetchone()[0]
            if version > len(MIGRATIONS):
                raise RuntimeError(f"数据库版本 {version} 比这份程序认识的 {len(MIGRATIONS)} 新，请升级程序后再启动")
            # The leaderboard (now 3 and 4) was first released as 2 and 3, before the content library (2) was merged in
            # ahead of it. A database made in between has the leaderboard but not the library: add the library first.
            if version in (2, 3) and not conn.execute(
                    "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'admin_sessions'").fetchone():
                version += 1
                conn.executescript(f"BEGIN;\n{MIGRATIONS[1]}\nPRAGMA user_version = {version};\nCOMMIT;")
            for number in range(version, len(MIGRATIONS)):
                # executescript commits whatever is open first, so the BEGIN has to be part of the script.
                conn.executescript(f"BEGIN;\n{MIGRATIONS[number]}\nPRAGMA user_version = {number + 1};\nCOMMIT;")
        finally:
            conn.close()

    @contextmanager
    def tx(self, write: bool = True):
        """One transaction. Writers take the lock up front, so a check and the write that follows cannot interleave."""
        conn = self._connect()
        try:
            conn.execute("BEGIN IMMEDIATE" if write else "BEGIN")
            yield conn
            conn.execute("COMMIT")
        except BaseException:
            if conn.in_transaction:
                conn.execute("ROLLBACK")
            raise
        finally:
            conn.close()
