-- Media DB Migration 0002: GPS Geo-Tagging & Live Voice Transcript Metadata
-- Stored alongside compressed HD WebP/JPEG BLOBs in MEDIA_DB; zero paid APIs or image watermarks.

ALTER TABLE site_media ADD COLUMN latitude REAL;
ALTER TABLE site_media ADD COLUMN longitude REAL;
ALTER TABLE site_media ADD COLUMN geo_accuracy_m REAL;
ALTER TABLE site_media ADD COLUMN geo_label TEXT;
ALTER TABLE site_media ADD COLUMN captured_at TEXT;
ALTER TABLE site_media ADD COLUMN voice_transcript_lang TEXT;
