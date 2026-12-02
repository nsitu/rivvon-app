-- src/db/schema.sql

-- Users (synced from Google OAuth on first login)
CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,                  -- Internal user ID (UUID)
    google_id TEXT UNIQUE,                -- Google user ID (sub claim from ID token)
    name TEXT,                            -- Display name
    email TEXT,                           -- Email address
    picture TEXT,                         -- Avatar URL
    drive_folder_id TEXT,                 -- Cached "Slyce Textures" folder ID in Google Drive
    created_at INTEGER DEFAULT (unixepoch()),
    last_login INTEGER DEFAULT (unixepoch())
);
-- Note: refresh_token stored in HTTP-only cookie, NOT in database

-- Texture sets (a collection of KTX2 tiles)
CREATE TABLE IF NOT EXISTS texture_sets (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,              -- User ID (references users.id)
    parent_texture_set_id TEXT,          -- Family root/original texture set ID for derived variants
    name TEXT NOT NULL,
    description TEXT,
    thumbnail_url TEXT,                   -- R2 public URL for preview (always R2)
    created_at INTEGER DEFAULT (unixepoch()),
    updated_at INTEGER DEFAULT (unixepoch()),
    
    -- Source video metadata
    source_filename TEXT,
    source_provenance TEXT,               -- JSON, returned only to the owner
    source_width INTEGER,
    source_height INTEGER,
    source_duration REAL,
    source_frame_count INTEGER,
    sampled_frame_count INTEGER,          -- Actual frames used (may be limited by user)
    frame_interpolation_factor INTEGER DEFAULT 1,
    
    -- Texture configuration
    tile_resolution INTEGER NOT NULL,     -- 256, 512, 1024, etc.
    tile_count INTEGER NOT NULL,          -- Number of tiles in set
    layer_count INTEGER NOT NULL,         -- Layers per tile (e.g., 60)
    cross_section_type TEXT,              -- 'planes' or 'waves'
    
    -- Storage
    storage_provider TEXT DEFAULT 'r2',   -- 'r2' or 'google-drive'
    drive_folder_id TEXT,                 -- Google Drive folder ID (if using Drive)
    
    -- Status
    status TEXT DEFAULT 'pending',        -- pending, uploading, complete, error
    is_public INTEGER DEFAULT 0,          -- Whether publicly listed
    
    FOREIGN KEY (owner_id) REFERENCES users(id),
    FOREIGN KEY (parent_texture_set_id) REFERENCES texture_sets(id) ON DELETE CASCADE
);

-- Individual texture tiles
CREATE TABLE IF NOT EXISTS texture_tiles (
    id TEXT PRIMARY KEY,
    texture_set_id TEXT NOT NULL,
    tile_index INTEGER NOT NULL,          -- 0, 1, 2, ... tile_count-1
    r2_key TEXT,                          -- R2 object key (if storage_provider = 'r2')
    drive_file_id TEXT,                   -- Google Drive file ID (if storage_provider = 'google-drive')
    public_url TEXT,                      -- Pre-computed public URL for fast retrieval
    file_size INTEGER,
    checksum TEXT,                        -- MD5 or SHA256
    created_at INTEGER DEFAULT (unixepoch()),
    
    FOREIGN KEY (texture_set_id) REFERENCES texture_sets(id) ON DELETE CASCADE,
    UNIQUE(texture_set_id, tile_index)
);

-- Indexes for common queries
CREATE INDEX IF NOT EXISTS idx_users_google_id ON users(google_id);
CREATE INDEX IF NOT EXISTS idx_texture_sets_owner ON texture_sets(owner_id);
CREATE INDEX IF NOT EXISTS idx_texture_sets_parent ON texture_sets(parent_texture_set_id);
CREATE INDEX IF NOT EXISTS idx_texture_sets_public ON texture_sets(is_public);
CREATE INDEX IF NOT EXISTS idx_texture_tiles_set ON texture_tiles(texture_set_id);

-- Saved drawing records
CREATE TABLE IF NOT EXISTS drawings (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    parent_drawing_id TEXT,
    root_drawing_id TEXT,
    name TEXT NOT NULL,
    description TEXT,
    kind TEXT NOT NULL,
    path_count INTEGER NOT NULL DEFAULT 0,
    point_count INTEGER NOT NULL DEFAULT 0,
    thumbnail_url TEXT,
    created_at INTEGER DEFAULT (unixepoch()),
    updated_at INTEGER DEFAULT (unixepoch()),

    -- Payload persistence
    payload_json TEXT,
    payload_size INTEGER,
    payload_r2_key TEXT,
    payload_drive_file_id TEXT,
    payload_public_url TEXT,

    -- Storage
    storage_provider TEXT DEFAULT 'google-drive',
    drive_folder_id TEXT,

    -- Status
    status TEXT DEFAULT 'pending',
    is_public INTEGER DEFAULT 0,

    FOREIGN KEY (owner_id) REFERENCES users(id),
    FOREIGN KEY (parent_drawing_id) REFERENCES drawings(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_drawings_owner ON drawings(owner_id);
CREATE INDEX IF NOT EXISTS idx_drawings_parent ON drawings(parent_drawing_id);
CREATE INDEX IF NOT EXISTS idx_drawings_root ON drawings(root_drawing_id);
CREATE INDEX IF NOT EXISTS idx_drawings_status ON drawings(status);

-- Rendered video exports published to the gallery
CREATE TABLE IF NOT EXISTS video_exports (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    thumbnail_url TEXT,
    thumbnail_r2_key TEXT,
    video_thumbnail_url TEXT,
    video_thumbnail_r2_key TEXT,
    video_thumbnail_width INTEGER,
    video_thumbnail_height INTEGER,
    video_thumbnail_file_size INTEGER,

    -- Encoded media metadata
    format TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    width INTEGER NOT NULL,
    height INTEGER NOT NULL,
    duration REAL NOT NULL,
    fps REAL NOT NULL,
    expected_file_size INTEGER NOT NULL,
    file_size INTEGER,

    -- Gallery playback storage
    storage_provider TEXT NOT NULL DEFAULT 'r2',
    r2_key TEXT,
    playback_url TEXT,

    -- Optional user-owned archival copy
    drive_file_id TEXT,
    drive_folder_id TEXT,

    -- Publication and provenance
    export_settings_json TEXT,
    source_drawing_payload_json TEXT,
    render_snapshot_json TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    is_public INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER DEFAULT (unixepoch()),
    updated_at INTEGER DEFAULT (unixepoch()),

    FOREIGN KEY (owner_id) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_video_exports_owner ON video_exports(owner_id);
CREATE INDEX IF NOT EXISTS idx_video_exports_public ON video_exports(is_public, status, created_at);
CREATE INDEX IF NOT EXISTS idx_video_exports_status ON video_exports(status);

-- User-owned audio assets, stored as audio-only files in R2.
CREATE TABLE IF NOT EXISTS audio_assets (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    name TEXT NOT NULL,
    source_filename TEXT,
    source_mime_type TEXT,
    mime_type TEXT NOT NULL,
    format TEXT NOT NULL,
    duration REAL NOT NULL,
    source_duration REAL,
    source_trim_start REAL,
    source_trim_end REAL,
    playback_rate REAL NOT NULL DEFAULT 1,
    pitch_mode TEXT NOT NULL DEFAULT 'tape-speed',
    captions_json TEXT NOT NULL DEFAULT '[]',
    sample_rate INTEGER,
    channel_count INTEGER,
    expected_file_size INTEGER NOT NULL,
    file_size INTEGER,
    storage_provider TEXT NOT NULL DEFAULT 'r2',
    r2_key TEXT,
    playback_url TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    is_public INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER DEFAULT (unixepoch()),
    updated_at INTEGER DEFAULT (unixepoch()),

    FOREIGN KEY (owner_id) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_audio_assets_owner ON audio_assets(owner_id);
CREATE INDEX IF NOT EXISTS idx_audio_assets_status ON audio_assets(status);
CREATE INDEX IF NOT EXISTS idx_audio_assets_public ON audio_assets(is_public, status, created_at);

CREATE TABLE IF NOT EXISTS image_assets (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL REFERENCES users(id),
    name TEXT NOT NULL,
    source_filename TEXT,
    source_mime_type TEXT,
    mime_type TEXT NOT NULL,
    width INTEGER NOT NULL,
    height INTEGER NOT NULL,
    expected_file_size INTEGER NOT NULL,
    file_size INTEGER,
    thumbnail_size INTEGER NOT NULL,
    thumbnail_mime_type TEXT NOT NULL,
    image_key TEXT NOT NULL,
    thumbnail_key TEXT NOT NULL,
    storage_provider TEXT NOT NULL DEFAULT 'r2',
    status TEXT NOT NULL DEFAULT 'uploading' CHECK (status IN ('uploading', 'complete', 'deleting')),
    upload_expires_at INTEGER NOT NULL DEFAULT (unixepoch() + 3600),
    created_at INTEGER NOT NULL DEFAULT (unixepoch()),
    updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_image_assets_owner ON image_assets(owner_id, status, created_at);

CREATE TABLE IF NOT EXISTS clip_assets (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL REFERENCES users(id),
    name TEXT NOT NULL,
    source_filename TEXT,
    source_mime_type TEXT,
    mime_type TEXT NOT NULL,
    metadata_json TEXT NOT NULL DEFAULT '{}',
    width INTEGER NOT NULL,
    height INTEGER NOT NULL,
    expected_file_size INTEGER NOT NULL,
    file_size INTEGER,
    thumbnail_size INTEGER NOT NULL,
    thumbnail_mime_type TEXT NOT NULL,
    clip_key TEXT NOT NULL,
    thumbnail_key TEXT NOT NULL,
    storage_provider TEXT NOT NULL DEFAULT 'r2',
    status TEXT NOT NULL DEFAULT 'uploading' CHECK (status IN ('uploading', 'complete', 'deleting')),
    upload_expires_at INTEGER NOT NULL DEFAULT (unixepoch() + 3600),
    created_at INTEGER NOT NULL DEFAULT (unixepoch()),
    updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_clip_assets_owner ON clip_assets(owner_id, status, created_at);

CREATE TABLE IF NOT EXISTS clip_upload_sessions (
    clip_id TEXT PRIMARY KEY REFERENCES clip_assets(id) ON DELETE CASCADE,
    id TEXT NOT NULL UNIQUE,
    upload_id TEXT NOT NULL,
    object_key TEXT NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

-- Complete, immutable artwork snapshots; media lives in the private PRESETS_BUCKET.
CREATE TABLE IF NOT EXISTS scene_presets (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL REFERENCES users(id),
    parent_preset_id TEXT,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'unlisted', 'public')),
    schema_version INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'complete', 'deleting')),
    manifest_json TEXT NOT NULL,
    audio_json TEXT,
    created_at INTEGER NOT NULL DEFAULT (unixepoch()),
    updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_scene_presets_owner ON scene_presets(owner_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_scene_presets_public ON scene_presets(visibility, status, created_at);

CREATE TABLE IF NOT EXISTS preset_media_dependencies (
    preset_id TEXT NOT NULL REFERENCES scene_presets(id) ON DELETE CASCADE,
    texture_set_id TEXT REFERENCES texture_sets(id) ON DELETE RESTRICT,
    audio_asset_id TEXT REFERENCES audio_assets(id) ON DELETE RESTRICT,
    image_asset_id TEXT REFERENCES image_assets(id) ON DELETE RESTRICT,
    clip_asset_id TEXT REFERENCES clip_assets(id) ON DELETE RESTRICT,
    CHECK ((texture_set_id IS NOT NULL) + (audio_asset_id IS NOT NULL) + (image_asset_id IS NOT NULL) + (clip_asset_id IS NOT NULL) = 1)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_preset_texture_dependency ON preset_media_dependencies(preset_id, texture_set_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_preset_audio_dependency ON preset_media_dependencies(preset_id, audio_asset_id);
CREATE INDEX IF NOT EXISTS idx_texture_preset_dependencies ON preset_media_dependencies(texture_set_id);
CREATE INDEX IF NOT EXISTS idx_audio_preset_dependencies ON preset_media_dependencies(audio_asset_id);

-- Close the race between validating a source and attaching a new preset to it.
CREATE TRIGGER IF NOT EXISTS preset_texture_must_be_ready BEFORE INSERT ON preset_media_dependencies
WHEN NEW.texture_set_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM texture_sets WHERE id = NEW.texture_set_id AND status = 'complete')
BEGIN SELECT RAISE(ABORT, 'Preset texture is no longer available'); END;
CREATE TRIGGER IF NOT EXISTS preset_audio_must_be_ready BEFORE INSERT ON preset_media_dependencies
WHEN NEW.audio_asset_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM audio_assets WHERE id = NEW.audio_asset_id AND status = 'complete')
BEGIN SELECT RAISE(ABORT, 'Preset audio is no longer available'); END;

-- Roll back a deletion if new dependencies appeared after the confirmation.
CREATE TRIGGER IF NOT EXISTS texture_delete_requires_preset_consent BEFORE UPDATE OF status ON texture_sets
WHEN NEW.status = 'deleting' AND EXISTS (SELECT 1 FROM preset_media_dependencies WHERE texture_set_id = NEW.id)
BEGIN SELECT RAISE(ABORT, 'Linked presets changed'); END;

CREATE TRIGGER IF NOT EXISTS texture_deletion_stays_locked BEFORE UPDATE OF status ON texture_sets
WHEN OLD.status = 'deleting' AND NEW.status != 'deleting'
BEGIN SELECT RAISE(ABORT, 'Media deletion is in progress'); END;
CREATE TRIGGER IF NOT EXISTS audio_deletion_stays_locked BEFORE UPDATE OF status ON audio_assets
WHEN OLD.status = 'deleting' AND NEW.status != 'deleting'
BEGIN SELECT RAISE(ABORT, 'Media deletion is in progress'); END;
CREATE TRIGGER IF NOT EXISTS audio_delete_requires_preset_consent BEFORE UPDATE OF status ON audio_assets
WHEN NEW.status = 'deleting' AND EXISTS (SELECT 1 FROM preset_media_dependencies WHERE audio_asset_id = NEW.id)
BEGIN SELECT RAISE(ABORT, 'Linked presets changed'); END;


CREATE UNIQUE INDEX IF NOT EXISTS idx_preset_image_dependency ON preset_media_dependencies(preset_id, image_asset_id);
CREATE INDEX IF NOT EXISTS idx_image_preset_dependencies ON preset_media_dependencies(image_asset_id);
CREATE TRIGGER IF NOT EXISTS preset_image_must_be_ready BEFORE INSERT ON preset_media_dependencies
WHEN NEW.image_asset_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM image_assets WHERE id = NEW.image_asset_id AND status = 'complete')
BEGIN SELECT RAISE(ABORT, 'Preset image is no longer available'); END;
CREATE TRIGGER IF NOT EXISTS image_delete_requires_preset_consent BEFORE UPDATE OF status ON image_assets
WHEN NEW.status = 'deleting' AND EXISTS (SELECT 1 FROM preset_media_dependencies WHERE image_asset_id = NEW.id)
BEGIN SELECT RAISE(ABORT, 'Linked presets changed'); END;
CREATE TRIGGER IF NOT EXISTS image_deletion_stays_locked BEFORE UPDATE OF status ON image_assets
WHEN OLD.status = 'deleting' AND NEW.status != 'deleting'
BEGIN SELECT RAISE(ABORT, 'Media deletion is in progress'); END;

CREATE UNIQUE INDEX IF NOT EXISTS idx_preset_clip_dependency ON preset_media_dependencies(preset_id, clip_asset_id);
CREATE INDEX IF NOT EXISTS idx_clip_preset_dependencies ON preset_media_dependencies(clip_asset_id);
CREATE TRIGGER IF NOT EXISTS preset_clip_must_be_ready BEFORE INSERT ON preset_media_dependencies
WHEN NEW.clip_asset_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM clip_assets WHERE id = NEW.clip_asset_id AND status = 'complete')
BEGIN SELECT RAISE(ABORT, 'Preset clip is no longer available'); END;
CREATE TRIGGER IF NOT EXISTS clip_delete_requires_preset_consent BEFORE UPDATE OF status ON clip_assets
WHEN NEW.status = 'deleting' AND EXISTS (SELECT 1 FROM preset_media_dependencies WHERE clip_asset_id = NEW.id)
BEGIN SELECT RAISE(ABORT, 'Linked presets changed'); END;
CREATE TRIGGER IF NOT EXISTS clip_deletion_stays_locked BEFORE UPDATE OF status ON clip_assets
WHEN OLD.status = 'deleting' AND NEW.status != 'deleting'
BEGIN SELECT RAISE(ABORT, 'Media deletion is in progress'); END;
