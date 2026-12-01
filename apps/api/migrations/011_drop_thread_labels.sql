-- Drops the per-thread Anon N labels (from 007). Decision: anonymous authors in a thread are always
-- shown as just "Anonymous", so readers can't tell anonymous repliers apart or link one person's
-- replies. The post author's replies still show OP (from content.replies and the post alone).
-- Dropping the table also removes its grant to circle_content.
DROP TABLE content.thread_labels;
