-- No profile photos (decision 27): people appear as initials, and posts with a Bennett ID show the
-- verified mark. Drop the unused "photo" visibility switch from every account and the default.
ALTER TABLE identity.accounts
  ALTER COLUMN visibility SET DEFAULT '{"course":true,"year":true,"interests":false}';
UPDATE identity.accounts SET visibility = visibility - 'photo' WHERE visibility ? 'photo';
