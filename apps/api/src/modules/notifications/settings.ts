import {
  DEFAULT_NOTIFICATION_SETTINGS,
  NOTIFICATION_GROUPS,
  notificationSettings,
  type NotificationGroup,
  type NotificationKind,
  type NotificationSettings,
} from '@circle/shared';

/** Which switch on You → Notifications covers each kind (from NOTIFICATION_GROUPS). */
export const GROUP_OF: Readonly<Record<NotificationKind, NotificationGroup>> = Object.fromEntries(
  (Object.entries(NOTIFICATION_GROUPS) as Array<[NotificationGroup, readonly NotificationKind[]]>).flatMap(([group, kinds]) =>
    kinds.map((kind) => [kind, group]),
  ),
) as Record<NotificationKind, NotificationGroup>;

const storedShape = notificationSettings.partial();

/**
 * The person's switches: everything on (DEFAULT_NOTIFICATION_SETTINGS), overlaid with what they
 * changed. Stored values that aren't valid switches are ignored, so a new group starts on.
 */
export function settingsFrom(stored: unknown): NotificationSettings {
  const parsed = stored === null ? null : storedShape.safeParse(stored);
  return { ...DEFAULT_NOTIFICATION_SETTINGS, ...(parsed?.success ? parsed.data : {}) };
}
