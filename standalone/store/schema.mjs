// 單機版資料庫綱要。所有內容位元組都進 object（內容尋址、跨版本去重），
// 其餘表只存「誰引用了哪個 sha256」。遷移只往前加，不改既有欄位語意。
export const migrations = [
  // v1：內容（引擎樹 + 遊戲發佈）
  `
  CREATE TABLE object (
    sha256      TEXT PRIMARY KEY CHECK (length(sha256) = 64),
    byte_length INTEGER NOT NULL CHECK (byte_length > 0),
    bytes       BLOB NOT NULL
  );

  CREATE TABLE program (
    digest      TEXT PRIMARY KEY CHECK (length(digest) = 64),
    source_tree_digest TEXT NOT NULL,
    file_count  INTEGER NOT NULL,
    byte_length INTEGER NOT NULL,
    source      TEXT NOT NULL,
    imported_at TEXT NOT NULL,
    is_current  INTEGER NOT NULL DEFAULT 0 CHECK (is_current IN (0, 1))
  );
  CREATE UNIQUE INDEX program_current ON program(is_current) WHERE is_current = 1;

  CREATE TABLE program_file (
    digest      TEXT NOT NULL REFERENCES program(digest) ON DELETE CASCADE,
    path        TEXT NOT NULL,
    sha256      TEXT NOT NULL REFERENCES object(sha256),
    byte_length INTEGER NOT NULL,
    kind        TEXT NOT NULL,
    PRIMARY KEY (digest, path)
  );
  CREATE INDEX program_file_sha ON program_file(sha256);

  CREATE TABLE game (
    game_id     TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    listed      INTEGER NOT NULL DEFAULT 1 CHECK (listed IN (0, 1)),
    deleted     INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1)),
    source      TEXT NOT NULL,
    imported_at TEXT NOT NULL
  );

  CREATE TABLE release (
    game_id      TEXT NOT NULL REFERENCES game(game_id) ON DELETE CASCADE,
    release_id   TEXT NOT NULL,
    ordinal      TEXT NOT NULL,
    revision     TEXT NOT NULL,
    source_digest TEXT NOT NULL,
    name         TEXT NOT NULL,
    published_at TEXT NOT NULL,
    chapters     TEXT NOT NULL,
    runtime_sha256 TEXT NOT NULL REFERENCES object(sha256),
    runtime_version INTEGER NOT NULL,
    imported_at  TEXT NOT NULL,
    PRIMARY KEY (game_id, release_id),
    UNIQUE (game_id, ordinal)
  );

  CREATE TABLE release_resource (
    game_id     TEXT NOT NULL,
    release_id  TEXT NOT NULL,
    role        TEXT NOT NULL,
    sha256      TEXT NOT NULL REFERENCES object(sha256),
    byte_length INTEGER NOT NULL,
    content_type TEXT NOT NULL,
    PRIMARY KEY (game_id, release_id, role),
    FOREIGN KEY (game_id, release_id) REFERENCES release(game_id, release_id) ON DELETE CASCADE
  );

  CREATE TABLE release_chapter (
    game_id     TEXT NOT NULL,
    release_id  TEXT NOT NULL,
    chapter_id  TEXT NOT NULL,
    position    INTEGER NOT NULL CHECK (position >= 0),
    name        TEXT NOT NULL,
    start_json  TEXT NOT NULL,
    factions_json TEXT NOT NULL,
    PRIMARY KEY (game_id, release_id, chapter_id),
    FOREIGN KEY (game_id, release_id) REFERENCES release(game_id, release_id) ON DELETE CASCADE
  );

  CREATE TABLE import_log (
    seq         INTEGER PRIMARY KEY AUTOINCREMENT,
    kind        TEXT NOT NULL,
    subject     TEXT NOT NULL,
    digest      TEXT,
    detail      TEXT NOT NULL,
    at          TEXT NOT NULL
  );

  CREATE TABLE app_state (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
  // v2：存檔（取代瀏覽器 IndexedDB）。
  // 骨幹仍是 gamesavestore 的 format 3：目錄 (save_catalog) 與正文 (save_record)
  // 必須在同一事務裡改，這裡只提供存放，不重算或補寫任何欄位。
  `
  CREATE TABLE save_catalog (
    game_id    TEXT PRIMARY KEY,
    json       TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE save_record (
    game_id     TEXT NOT NULL,
    slot        INTEGER NOT NULL CHECK (slot >= 0),
    body_text   TEXT NOT NULL,
    body_digest TEXT NOT NULL CHECK (length(body_digest) = 64),
    updated_at  TEXT NOT NULL,
    PRIMARY KEY (game_id, slot)
  );

  CREATE TABLE save_meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
  // v3：引擎版本的發佈時間（設定頁要顯示「版本 + 發佈時間」；本機安裝時間另記 imported_at）。
  `
  ALTER TABLE program ADD COLUMN published_at TEXT;
  `,
  // v4：武將覆蓋層（改的是遊戲武將檔案，不是存檔；只影響新開局）。
  // 鍵 = (gameId, generalId)：改名不改身份。原值留在不可變 blob 裡，所以「恢復」= 刪這一行。
  `
  CREATE TABLE general_override (
    game_id    TEXT NOT NULL,
    general_id TEXT NOT NULL,
    force      INTEGER NOT NULL CHECK (force BETWEEN 0 AND 255),
    lead       INTEGER NOT NULL CHECK (lead BETWEEN 0 AND 255),
    politics   INTEGER NOT NULL CHECK (politics BETWEEN 0 AND 255),
    siege      INTEGER NOT NULL CHECK (siege BETWEEN 0 AND 15),
    field      INTEGER NOT NULL CHECK (field BETWEEN 0 AND 15),
    naval      INTEGER NOT NULL CHECK (naval BETWEEN 0 AND 15),
    updated_at TEXT NOT NULL,
    PRIMARY KEY (game_id, general_id)
  );
  `,
  // v5：武將覆蓋層補上「檔案級」的其他欄位。可空＝繼承原值，避免舊列被迫回填。
  //   zi/hao      字、號（字目前尚未進入發佈資料，保留欄位以便日後補上）
  //   portrait_id 頭像資產 id（0..620）；portrait_key 為字串形式的資源鍵
  //   suicide     勢力被滅被俘時是否自盡（原版 attr bit4）
  `ALTER TABLE general_override ADD COLUMN zi TEXT;
   ALTER TABLE general_override ADD COLUMN hao TEXT;
   ALTER TABLE general_override ADD COLUMN portrait_id INTEGER CHECK (portrait_id IS NULL OR portrait_id BETWEEN 0 AND 620);
   ALTER TABLE general_override ADD COLUMN portrait_key TEXT;
   ALTER TABLE general_override ADD COLUMN suicide INTEGER CHECK (suicide IS NULL OR suicide IN (0, 1));`,
];
