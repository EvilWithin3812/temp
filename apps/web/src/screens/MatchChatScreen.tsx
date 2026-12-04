import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { canLeaveMatch, gamePath } from '../features/explore/matchView';
import { GroupChatView, type GroupChatInfo, type RemoveTarget } from '../features/groupChat/GroupChatView';
import { useMatchChat, useMatchChatMessages, useSendMatchChat } from '../features/matchChat/hooks';
import { chatReadOnlyNotice, chatSubtitle, emptyChatText } from '../features/matchChat/view';
import { RemovePlayerSheet } from '../features/sports/RemovePlayerSheet';

/**
 * `/games/:matchId/chat`: a game's group chat, for the organizer and accepted players only (the
 * screen itself is the shared `GroupChatView`, like a ride's). Read-only once the game is over
 * (`canSend`). The organizer can remove a player from the members sheet, before the start.
 */
export function MatchChatScreen() {
  const { matchId = '' } = useParams();
  const navigate = useNavigate();
  const chat = useMatchChat(matchId);
  const messages = useMatchChatMessages(matchId);
  const send = useSendMatchChat(matchId);
  const [removing, setRemoving] = useState<RemoveTarget | null>(null);

  const c = chat.data;
  const info: GroupChatInfo | null = c
    ? {
        title: c.match.sport,
        subtitle: chatSubtitle(c),
        members: c.members,
        readOnly: chatReadOnlyNotice(c),
        emptyText: emptyChatText(c),
        canRemove: c.amOrganizer && canLeaveMatch({ status: c.match.status, startsAt: c.match.startsAt, inGame: true }),
      }
    : null;

  return (
    <GroupChatView
      chat={info}
      lines={messages.data}
      linesLoaded={messages.isSuccess}
      failed={chat.isError || messages.isError}
      leader="organizer"
      placeholder="Message the game"
      membersTitle="In this game"
      detailsLabel="Game details"
      onOpenDetails={() => navigate(gamePath(matchId))}
      send={(text) => send.mutateAsync(text)}
      sending={send.isPending}
      onRemove={setRemoving}
    >
      <RemovePlayerSheet target={removing} onClose={() => setRemoving(null)} />
    </GroupChatView>
  );
}
