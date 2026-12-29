import json
import sqlite3
import threading
from pathlib import Path

from .config import DB_PATH

_local = threading.local()

SCHEMA = """
CREATE TABLE IF NOT EXISTS profile (
    username        TEXT PRIMARY KEY,
    full_name       TEXT,
    biography       TEXT,
    followers_count INTEGER,
    follows_count   INTEGER,
    posts_count     INTEGER,
    profile_pic_url TEXT,
    profile_pic_path TEXT,
    url             TEXT,
    language        TEXT DEFAULT 'auto',
    stub            INTEGER DEFAULT 0,  -- 1 = auto-created owner of a manually saved post
    scraped_at      TEXT
);

CREATE TABLE IF NOT EXISTS post (
    id              TEXT PRIMARY KEY,
    short_code      TEXT,            -- TikTok video id (kept for display/search)
    type            TEXT,            -- Video | Slideshow
    product_type    TEXT,            -- video | slideshow
    profile_username TEXT REFERENCES profile(username),
    caption         TEXT,
    hashtags_json   TEXT,
    mentions_json   TEXT,
    url             TEXT,
    timestamp       TEXT,
    likes_count     INTEGER,
    comments_count  INTEGER,
    video_play_count INTEGER,
    share_count     INTEGER,
    collect_count   INTEGER,
    repost_count    INTEGER,
    video_duration  REAL,
    is_pinned       INTEGER DEFAULT 0,
    display_url     TEXT,
    video_url       TEXT,
    audio_url       TEXT,
    alt_text        TEXT,
    music_json      TEXT,
    location_name   TEXT,
    first_comment   TEXT,
    latest_comments_json TEXT,
    raw_json        TEXT,
    source          TEXT DEFAULT 'profile',  -- 'profile' | 'manual' (saved by URL)
    scraped_at      TEXT
);
CREATE INDEX IF NOT EXISTS idx_post_profile ON post(profile_username);
CREATE INDEX IF NOT EXISTS idx_post_timestamp ON post(timestamp DESC);

CREATE TABLE IF NOT EXISTS media_asset (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id     TEXT REFERENCES post(id),
    kind        TEXT,                -- video | audio | image | slide | thumbnail
    n_slide     INTEGER,
    source_url  TEXT,
    local_path  TEXT,
    downloaded  INTEGER DEFAULT 0,
    UNIQUE(post_id, kind, n_slide)
);

CREATE TABLE IF NOT EXISTS slide (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id     TEXT REFERENCES post(id),
    n           INTEGER,
    image_path  TEXT,
    ocr_text    TEXT,
    ocr_lang    TEXT,
    ocr_status  TEXT DEFAULT 'pending',   -- pending | done | error
    UNIQUE(post_id, n)
);

CREATE TABLE IF NOT EXISTS annotation (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id     TEXT,
    n_slide     INTEGER,
    image_path  TEXT,                -- PNG with red annotations burned in
    updated_at  TEXT,
    UNIQUE(post_id, n_slide)
);

CREATE TABLE IF NOT EXISTS transcript (
    post_id     TEXT PRIMARY KEY REFERENCES post(id),
    text        TEXT,
    segments_json TEXT,               -- [{start,end,text},...] when engine supports timestamps
    engine      TEXT,
    language    TEXT,
    status      TEXT DEFAULT 'pending',   -- pending | done | error
    error       TEXT,
    updated_at  TEXT
);

CREATE TABLE IF NOT EXISTS comment (
    id          TEXT PRIMARY KEY,
    post_id     TEXT REFERENCES post(id),
    text        TEXT,
    owner_username TEXT,
    likes_count INTEGER,
    timestamp   TEXT,
    raw_json    TEXT
);

CREATE TABLE IF NOT EXISTS note (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id     TEXT REFERENCES post(id),
    kind        TEXT DEFAULT 'general',   -- general | works | doesnt_work
    text        TEXT,
    created_at  TEXT
);

CREATE TABLE IF NOT EXISTS job (
    id          TEXT PRIMARY KEY,
    kind        TEXT,                -- scrape | recover | download | transcribe | ocr | comments
    status      TEXT,                -- running | done | error
    detail      TEXT,
    username    TEXT,
    run_id      TEXT,                -- Apify run id (set at actor start)
    dataset_id  TEXT,                -- Apify dataset — lets an interrupted job
                                     -- harvest the already-paid results
    params      TEXT,                -- JSON: recovery context (mode, source…)
    created_at  TEXT,
    finished_at TEXT
);

CREATE TABLE IF NOT EXISTS api_cost (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at  TEXT,
    provider    TEXT,                -- 'apify' | 'openai'
    service     TEXT,                -- actor id or model name
    operation   TEXT,                -- scrape-profile | refresh-posts | saved-posts-refresh | comments | transcribe
    profile_username TEXT,
    post_id     TEXT,
    job_id      TEXT,
    units       REAL,                -- compute units (apify) | minutes (openai)
    unit_kind   TEXT,                -- 'compute_units' | 'minutes'
    items       INTEGER,             -- dataset results count
    cost_usd    REAL,
    estimated   INTEGER DEFAULT 1,   -- 0 = reported by provider, 1 = computed estimate
    detail      TEXT                 -- json: run id, usage breakdown
);
CREATE INDEX IF NOT EXISTS idx_cost_created ON api_cost(created_at DESC);

CREATE TABLE IF NOT EXISTS category (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT UNIQUE,
    color       TEXT,
    created_at  TEXT
);

CREATE TABLE IF NOT EXISTS post_category (
    post_id     TEXT REFERENCES post(id),
    category_id INTEGER REFERENCES category(id),
    UNIQUE(post_id, category_id)
);

CREATE TABLE IF NOT EXISTS clip (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id     TEXT REFERENCES post(id),
    n           INTEGER,
    start_s     REAL,
    end_s       REAL,
    thumb_path  TEXT,
    UNIQUE(post_id, n)
);

-- Map media files stored remotely (Google Drive) by their path relative to
-- MEDIA_DIR. Covers every file kind: media_asset, slide images, annotations,
-- clip thumbs — any consumer resolves via rel_path.
CREATE TABLE IF NOT EXISTS remote_file (
    rel_path    TEXT PRIMARY KEY,
    file_id     TEXT NOT NULL,
    size        INTEGER,
    public      INTEGER DEFAULT 0,
    uploaded_at TEXT
);
"""


def get_conn() -> sqlite3.Connection:
    conn = getattr(_local, "conn", None)
    if conn is None:
        DB_PATH.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(DB_PATH, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        _local.conn = conn
    return conn


def init_db() -> None:
    conn = get_conn()
    conn.executescript(SCHEMA)
    conn.commit()
    from .logs import init_log_table
    init_log_table(conn.executescript)
    # Lightweight migrations for DBs created before a column existed
    for stmt in (
        "ALTER TABLE transcript ADD COLUMN segments_json TEXT",
        "ALTER TABLE post ADD COLUMN source TEXT DEFAULT 'profile'",
        "ALTER TABLE remote_file ADD COLUMN public INTEGER DEFAULT 0",
        "ALTER TABLE job ADD COLUMN run_id TEXT",
        "ALTER TABLE job ADD COLUMN dataset_id TEXT",
        "ALTER TABLE job ADD COLUMN params TEXT",
        "ALTER TABLE profile ADD COLUMN stub INTEGER DEFAULT 0",
        "ALTER TABLE post ADD COLUMN share_count INTEGER",
        "ALTER TABLE post ADD COLUMN collect_count INTEGER",
        "ALTER TABLE post ADD COLUMN repost_count INTEGER",
    ):
        try:
            conn.execute(stmt)
        except sqlite3.OperationalError:   # column already exists
            pass
    conn.commit()


def q(sql: str, params: tuple = ()) -> list[dict]:
    cur = get_conn().execute(sql, params)
    return [dict(r) for r in cur.fetchall()]


def qone(sql: str, params: tuple = ()) -> dict | None:
    rows = q(sql, params)
    return rows[0] if rows else None


def execute(sql: str, params: tuple = ()) -> int:
    conn = get_conn()
    cur = conn.execute(sql, params)
    conn.commit()
    return cur.lastrowid


def upsert_profile(p: dict, language: str, scraped_at: str) -> None:
    execute(
        """INSERT INTO profile (username, full_name, biography, followers_count,
               follows_count, posts_count, profile_pic_url, url, language, scraped_at)
           VALUES (?,?,?,?,?,?,?,?,?,?)
           ON CONFLICT(username) DO UPDATE SET
               full_name=excluded.full_name, biography=excluded.biography,
               followers_count=excluded.followers_count, follows_count=excluded.follows_count,
               posts_count=excluded.posts_count, profile_pic_url=excluded.profile_pic_url,
               url=excluded.url, language=excluded.language,
               stub=0, scraped_at=excluded.scraped_at""",
        (
            p["username"], p.get("fullName"), p.get("biography"),
            p.get("followersCount"), p.get("followsCount"), p.get("postsCount"),
            p.get("profilePicUrl"), p.get("url"), language, scraped_at,
        ),
    )


def ensure_stub_profile(username: str, scraped_at: str) -> None:
    """Create a minimal profile row so post FK holds for manually saved URLs.
    Hidden from the profile sidebar (stub=1); a real scrape upgrades it."""
    execute(
        "INSERT OR IGNORE INTO profile (username, url, stub, scraped_at) VALUES (?,?,1,?)",
        (username, f"https://www.tiktok.com/@{username}", scraped_at),
    )


def upsert_post(item: dict, username: str, scraped_at: str,
                source: str = "profile", raw: dict | None = None) -> None:
    """item = normalized dict (apify_service.normalize_item); raw = the
    original dataset item, stored verbatim in raw_json for forensics."""
    music = item.get("musicInfo") or item.get("music")
    location = item.get("locationName")
    execute(
        """INSERT INTO post (id, short_code, type, product_type, profile_username,
               caption, hashtags_json, mentions_json, url, timestamp, likes_count,
               comments_count, video_play_count, share_count, collect_count,
               repost_count, video_duration, is_pinned,
               display_url, video_url, audio_url, alt_text, music_json, location_name,
               first_comment, latest_comments_json, raw_json, source, scraped_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
           ON CONFLICT(id) DO UPDATE SET
               caption=excluded.caption, hashtags_json=excluded.hashtags_json,
               mentions_json=excluded.mentions_json, likes_count=excluded.likes_count,
               comments_count=excluded.comments_count,
               video_play_count=excluded.video_play_count,
               share_count=excluded.share_count,
               collect_count=excluded.collect_count,
               repost_count=excluded.repost_count,
               is_pinned=excluded.is_pinned,
               display_url=COALESCE(excluded.display_url, post.display_url),
               video_url=COALESCE(excluded.video_url, post.video_url),
               audio_url=COALESCE(excluded.audio_url, post.audio_url),
               latest_comments_json=excluded.latest_comments_json,
               raw_json=excluded.raw_json,
               -- once manually saved, stays in the saved library
               source=CASE WHEN post.source='manual' THEN 'manual'
                           ELSE excluded.source END,
               scraped_at=excluded.scraped_at""",
        (
            item["id"], item.get("shortCode"), item.get("type"),
            item.get("productType"), username, item.get("caption"),
            json.dumps(item.get("hashtags") or []), json.dumps(item.get("mentions") or []),
            item.get("url"), item.get("timestamp"), item.get("likesCount"),
            item.get("commentsCount"), item.get("videoPlayCount"),
            item.get("shareCount"), item.get("collectCount"), item.get("repostCount"),
            item.get("videoDuration"), 1 if item.get("isPinned") else 0,
            item.get("displayUrl"), item.get("videoUrl"), item.get("audioUrl"),
            item.get("alt"), json.dumps(music) if music else None,
            location, item.get("firstComment"),
            json.dumps(item.get("latestComments") or []),
            json.dumps(raw if raw is not None else item), source, scraped_at,
        ),
    )


def create_job(job_id: str, kind: str, username: str | None, created_at: str,
               params: str | None = None) -> None:
    execute(
        "INSERT OR REPLACE INTO job (id, kind, status, detail, username, params, created_at)"
        " VALUES (?,?,?,?,?,?,?)",
        (job_id, kind, "running", None, username, params, created_at),
    )


def set_job_run(job_id: str, run_id: str | None, dataset_id: str | None) -> None:
    """Record the Apify run/dataset ids as soon as the actor starts so the
    results stay recoverable if the process dies before it finishes."""
    execute(
        "UPDATE job SET run_id=COALESCE(?, run_id), dataset_id=COALESCE(?, dataset_id)"
        " WHERE id=?",
        (run_id, dataset_id, job_id),
    )


def finish_job(job_id: str, status: str, detail: str, finished_at: str) -> None:
    execute(
        "UPDATE job SET status=?, detail=?, finished_at=? WHERE id=?",
        (status, detail, finished_at, job_id),
    )


def record_cost(provider: str, service: str, operation: str, *,
                created_at: str,
                profile_username: str | None = None,
                post_id: str | None = None,
                job_id: str | None = None,
                units: float | None = None,
                unit_kind: str | None = None,
                items: int | None = None,
                cost_usd: float | None = None,
                estimated: int = 1,
                detail: str | None = None) -> None:
    execute(
        """INSERT INTO api_cost (created_at, provider, service, operation,
               profile_username, post_id, job_id, units, unit_kind, items,
               cost_usd, estimated, detail)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)""",
        (created_at, provider, service, operation, profile_username, post_id,
         job_id, units, unit_kind, items, cost_usd, estimated, detail),
    )
