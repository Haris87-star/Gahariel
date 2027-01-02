-- Migration 0024: Track optional site cover photo URL on main DB projects table.
-- Binary image payloads live strictly in the dedicated MEDIA_DB database (db/media-migrations/0001_site_media.sql).

ALTER TABLE projects ADD COLUMN cover_photo_url TEXT;
