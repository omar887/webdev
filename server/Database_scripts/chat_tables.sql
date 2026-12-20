-- Neon already has the chats_with table.
-- Add is_read to support unread dots without creating extra tables.

ALTER TABLE chats_with
ADD COLUMN IF NOT EXISTS is_read BOOLEAN NOT NULL DEFAULT false;