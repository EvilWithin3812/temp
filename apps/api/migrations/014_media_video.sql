-- Video uploads for feed posts (media module, build step 5 "Videos"; docs/TECH.md decision 23).
-- The phone makes a 720p MP4 copy; the API checks it (MP4, no location atoms, real duration)
-- and stores it at media/<id>.mp4 (raw upload at uploads/<id>.mp4). Same state machine as photos
-- (requested → ready → attached, mediaState.ts).
--
-- kind:         'photo' (JPEG) or 'video' (MP4). Existing rows are photos.
-- duration_sec: read from the file's mvhd box when the video is ready; always null for photos.
-- Videos are for feed posts only. A post with a video has two media rows in content.post_media:
-- position 0 the video, position 1 its cover (a photo upload). The kind tells them apart.
ALTER TABLE content.media
  ADD COLUMN kind text NOT NULL DEFAULT 'photo' CHECK (kind IN ('photo', 'video')),
  ADD COLUMN duration_sec double precision CHECK (duration_sec > 0),
  ADD CONSTRAINT media_video_posts_only CHECK (kind = 'photo' OR purpose = 'post'),
  ADD CONSTRAINT media_photo_no_duration CHECK (kind = 'video' OR duration_sec IS NULL),
  ADD CONSTRAINT media_video_duration_when_ready CHECK (kind = 'photo' OR (status = 'requested') = (duration_sec IS NULL));

-- Grants are unchanged: circle_content already has SELECT, INSERT, UPDATE, DELETE on content.media
-- (012), which covers the new columns.
