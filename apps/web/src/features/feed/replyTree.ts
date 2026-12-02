import type { Reply } from '@circle/shared';

export interface ReplyNode {
  reply: Reply;
  /** One level of nesting only: replies to a reply, oldest first so the conversation reads down. */
  children: Reply[];
}

/**
 * Groups the server's flat reply list (first-level replies in sort order, each followed by its
 * children) into first-level replies with their children. A child whose parent is missing is shown
 * at the top level rather than dropped.
 */
export function buildReplyTree(replies: Reply[]): ReplyNode[] {
  const ids = new Set(replies.map((r) => r.id));
  const nodes: ReplyNode[] = [];
  const byId = new Map<string, ReplyNode>();
  for (const reply of replies) {
    if (reply.parentId && ids.has(reply.parentId)) continue;
    const node = { reply, children: [] };
    nodes.push(node);
    byId.set(reply.id, node);
  }
  for (const reply of replies) {
    if (!reply.parentId || !ids.has(reply.parentId)) continue;
    // Server keeps nesting one level deep; if a grandchild slips through, attach it to the root.
    let parentId = reply.parentId;
    let parent = replies.find((r) => r.id === parentId);
    while (parent?.parentId && ids.has(parent.parentId)) {
      parentId = parent.parentId;
      parent = replies.find((r) => r.id === parentId);
    }
    byId.get(parentId)?.children.push(reply);
  }
  for (const node of nodes) node.children.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return nodes;
}
