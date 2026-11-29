-- People are always shown by first name in rides, matches, plans and chats, so the
-- "Kabir" vs "Kabir M." choice is gone. Dropping the column also drops its CHECK.
ALTER TABLE identity.accounts DROP COLUMN ride_name_style;
