/** An option as stored, in poll order. `votes` is derived from the votes, never sent before voting. */
export interface PollOptionRecord {
  id: string;
  label: string;
  votes: number;
}

/** A post's poll as stored. Open or closed is derived from `endsAt` (pollState.ts). */
export interface PollRecord {
  postId: string;
  endsAt: Date;
  options: PollOptionRecord[];
}
