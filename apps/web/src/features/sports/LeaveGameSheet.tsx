import { useToast } from '../../ui';
import { ConfirmSheet } from '../groupChat/ConfirmSheet';
import { useLeaveMatch } from './hooks';

/** Who is leaving: a player (their spot goes back) or the organizer (hands the game over, or cancels it). */
export type LeaveGameTarget =
  | {
      role: 'player';
      matchId: string;
      /** The organizer's first name. */
      organizer: string;
      /** My DM with the organizer, so it refreshes too. */
      conversationId?: string | null;
    }
  | {
      role: 'organizer';
      matchId: string;
      /** Who becomes the organizer (`members[1]`), or null: nobody else is in it, so it's cancelled. */
      nextOrganizer: string | null;
    };

const copy = (t: LeaveGameTarget) => {
  if (t.role === 'player') {
    return { text: `Your spot goes back to ${t.organizer}. You can ask again later if there's still room.`, done: 'You left the game' };
  }
  if (t.nextOrganizer) {
    return {
      text: `${t.nextOrganizer} becomes the organizer. Anyone still waiting to join is declined, and you leave the group chat.`,
      done: `You left the game. ${t.nextOrganizer} is the organizer now.`,
    };
  }
  return { text: 'Nobody else is in this game, so it will be cancelled.', done: 'Game cancelled' };
};

/**
 * Confirm step for leaving a game (game page, and the player's DM banner). A player: Join request
 * accepted → left; they can ask again while the game is recruiting. The organizer: the player
 * accepted first becomes the organizer, or the game is cancelled when nobody else is in it.
 */
export function LeaveGameSheet({ target, onClose }: { target: LeaveGameTarget | null; onClose: () => void }) {
  const leave = useLeaveMatch();
  const toast = useToast();
  if (!target) return null;
  const { text, done } = copy(target);

  const confirm = async () => {
    try {
      await leave.mutateAsync({ matchId: target.matchId, conversationId: target.role === 'player' ? target.conversationId : null });
      toast(done);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Couldn't leave the game. Try again in a moment.");
    }
    onClose();
  };

  return (
    <ConfirmSheet
      title="Leave this game?"
      text={text}
      confirmLabel={target.role === 'organizer' && !target.nextOrganizer ? 'Leave and cancel game' : 'Leave game'}
      cancelLabel="Stay"
      pending={leave.isPending}
      onConfirm={() => void confirm()}
      onClose={onClose}
    />
  );
}
