import type { RouteObject } from 'react-router';
import { AdminRoute } from './AdminRoute';
import { AppLayout, SignedOutOnly } from './AppLayout';
import { ComposeScreen } from '../screens/ComposeScreen';
import { DmScreen } from '../screens/DmScreen';
import { ExploreScreen } from '../screens/ExploreScreen';
import { FeedScreen } from '../screens/FeedScreen';
import { LostItemScreen } from '../screens/LostItemScreen';
import { MatchChatScreen } from '../screens/MatchChatScreen';
import { MatchDetailScreen } from '../screens/MatchDetailScreen';
import { PlansScreen } from '../screens/PlansScreen';
import { RideChatScreen } from '../screens/RideChatScreen';
import { RideDetailScreen } from '../screens/RideDetailScreen';
import { SharedLinkRedirect } from '../screens/SharedLinkRedirect';
import { SharedPostRedirect } from '../screens/SharedPostRedirect';
import { SignInScreen } from '../screens/SignInScreen';
import { ThreadScreen } from '../screens/ThreadScreen';
import { YouScreen } from '../screens/YouScreen';
import { YourPostsScreen } from '../screens/YourPostsScreen';

/** All routes. Screen components live in `screens/`, one per route. */
export const routes: RouteObject[] = [
  { path: '/sign-in', element: <SignedOutOnly><SignInScreen /></SignedOutOnly> },
  { path: '/p/:postId', element: <SharedPostRedirect /> },
  { path: '/s/:kind/:id', element: <SharedLinkRedirect /> },
  {
    element: <AppLayout withNav />,
    children: [
      { path: '/', element: <FeedScreen /> },
      { path: '/explore/:section?', element: <ExploreScreen /> },
      { path: '/plans', element: <PlansScreen /> },
      { path: '/you', element: <YouScreen /> },
    ],
  },
  {
    element: <AppLayout withNav={false} />,
    children: [
      { path: '/compose', element: <ComposeScreen /> },
      { path: '/post/:postId', element: <ThreadScreen /> },
      { path: '/rides/:rideId', element: <RideDetailScreen /> },
      { path: '/rides/:rideId/chat', element: <RideChatScreen /> },
      { path: '/games/:matchId', element: <MatchDetailScreen /> },
      { path: '/games/:matchId/chat', element: <MatchChatScreen /> },
      { path: '/lost/:itemId', element: <LostItemScreen /> },
      { path: '/messages/:conversationId', element: <DmScreen /> },
      { path: '/you/posts', element: <YourPostsScreen key="posts" list="posts" /> },
      { path: '/you/saved', element: <YourPostsScreen key="saved" list="saved" /> },
    ],
  },
  // Private admin page: lazy-loaded, never linked; everyone but admins sees the not-found below.
  { path: '/admin/*', element: <AdminRoute /> },
  { path: '*', element: <AppLayout withNav /> },
];
