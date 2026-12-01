import { describe, expect, it } from 'vitest';
import type { Reply } from '@circle/shared';
import { buildReplyTree } from './replyTree';

const reply = (id: string, parentId: string | null, minute: number, upvotes = 0): Reply => ({
  id, parentId, replyingTo: null, text: id, createdAt: new Date(Date.UTC(2026, 10, 29, 12, minute)).toISOString(),
  author: { kind: 'anon_label', label: 1 }, isOp: false, deleted: false, upvotes, upvotedByMe: false, isMine: false,
});

describe('buildReplyTree', () => {
  it('keeps the server order for top-level replies and nests children oldest first', () => {
    const tree = buildReplyTree([reply('top', null, 1, 50), reply('kid2', 'top', 9), reply('other', null, 5, 10), reply('kid1', 'top', 3)]);
    expect(tree.map((n) => n.reply.id)).toEqual(['top', 'other']);
    expect(tree[0]!.children.map((r) => r.id)).toEqual(['kid1', 'kid2']);
  });

  it('shows orphans at the top level', () => {
    expect(buildReplyTree([reply('kid', 'gone', 1)]).map((n) => n.reply.id)).toEqual(['kid']);
  });

  it('flattens deeper nesting to one level', () => {
    const tree = buildReplyTree([reply('a', null, 1), reply('b', 'a', 2), reply('c', 'b', 3)]);
    expect(tree).toHaveLength(1);
    expect(tree[0]!.children.map((r) => r.id)).toEqual(['b', 'c']);
  });
});
