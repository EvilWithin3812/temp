import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { canLeaveRide, rideHeading } from '../features/explore/rideView';
import { GroupChatView, type GroupChatInfo } from '../features/groupChat/GroupChatView';
import { useRideChat, useRideChatMessages, useSendRideChat } from '../features/rideChat/hooks';
import { chatReadOnlyNotice, chatSubtitle, emptyChatText } from '../features/rideChat/view';
import { RemoveRiderSheet, type RemoveRiderTarget } from '../features/rides/RemoveRiderSheet';

/**
 * `/rides/:rideId/chat`: a ride's group chat, for the host and accepted riders only (the screen
 * itself is the shared `GroupChatView`). Read-only once the ride has left (`canSend`). The host can
 * remove a rider from the members sheet, before departure. Polls while open.
 */
export function RideChatScreen() {
  const { rideId = '' } = useParams();
  const navigate = useNavigate();
  const chat = useRideChat(rideId);
  const messages = useRideChatMessages(rideId);
  const send = useSendRideChat(rideId);
  const [removing, setRemoving] = useState<RemoveRiderTarget | null>(null);

  const c = chat.data;
  const info: GroupChatInfo | null = c
    ? {
        title: rideHeading(c.ride),
        subtitle: chatSubtitle(c),
        members: c.members,
        readOnly: chatReadOnlyNotice(c),
        emptyText: emptyChatText(c),
        canRemove: c.amHost && canLeaveRide({ status: c.ride.status, departAt: c.ride.departAt, inRide: true }),
      }
    : null;

  return (
    <GroupChatView
      chat={info}
      lines={messages.data}
      linesLoaded={messages.isSuccess}
      failed={chat.isError || messages.isError}
      leader="host"
      placeholder="Message the ride"
      membersTitle="In this ride"
      detailsLabel="Ride details"
      onOpenDetails={() => navigate(`/rides/${encodeURIComponent(rideId)}`)}
      send={(text) => send.mutateAsync(text)}
      sending={send.isPending}
      onRemove={setRemoving}
    >
      <RemoveRiderSheet target={removing} onClose={() => setRemoving(null)} />
    </GroupChatView>
  );
}
