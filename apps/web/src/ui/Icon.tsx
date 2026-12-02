import type { SVGProps } from 'react';

/** Line icons from design B. Decorative by default (aria-hidden); label the parent control instead. */
const PATHS = {
  search: <><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4-4" /></>,
  bell: <><path d="M6.5 10a5.5 5.5 0 0 1 11 0c0 5 2 6.5 2 6.5h-15s2-1.5 2-6.5z" /><path d="M10.2 19.5a2 2 0 0 0 3.6 0" /></>,
  chevronDown: <path d="M6 9l6 6 6-6" />,
  bookmark: <path d="M7 4h10a1 1 0 0 1 1 1v15l-6-4-6 4V5a1 1 0 0 1 1-1z" />,
  share: <><path d="M12 14.5V4M8 7.5L12 3.5l4 4" /><path d="M8.5 10.5H7A1.5 1.5 0 0 0 5.5 12v6.5A1.5 1.5 0 0 0 7 20h10a1.5 1.5 0 0 0 1.5-1.5V12a1.5 1.5 0 0 0-1.5-1.5h-1.5" /></>,
  heart: <path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z" />,
  chevronRight: <path d="M9 6l6 6-6 6" />,
  back: <path d="M15 6l-6 6 6 6" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  more: <><circle cx="6" cy="12" r="1.2" /><circle cx="12" cy="12" r="1.2" /><circle cx="18" cy="12" r="1.2" /></>,
  reply: <path d="M20 12a8 8 0 0 1-11.7 7.1L4 20l1.1-4.1A8 8 0 1 1 20 12z" />,
  chat: <><path d="M6.5 4.5h11A2.5 2.5 0 0 1 20 7v7.5a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 3.5V17A1.5 1.5 0 0 1 4 15.5V7a2.5 2.5 0 0 1 2.5-2.5z" /><path d="M8.5 9.5h7M8.5 12.5h4.5" /></>,
  up: <path d="M12 19V5M5.5 11.5L12 5l6.5 6.5" />,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  send: <><path d="M5 12h13" /><path d="M13 6l6 6-6 6" /></>,
  pencil: <><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="M13.5 6.5l4 4" /></>,
  car: <><path d="M5 15.5l1.6-5.2A2 2 0 0 1 8.5 9h7a2 2 0 0 1 1.9 1.3l1.6 5.2" /><rect x="3.5" y="15" width="17" height="4" rx="1.5" /><path d="M6.5 19v1.5M17.5 19v1.5" /></>,
  tag: <><path d="M3.5 12.5V5a1.5 1.5 0 0 1 1.5-1.5h7.5l8 8-9 9z" /><circle cx="8" cy="8" r="1.4" /></>,
  pin: <><path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z" /><circle cx="12" cy="10" r="2.3" /></>,
  ball: <><circle cx="12" cy="12" r="8" /><path d="M4.5 9.5c4 1 11 1 15 0M4.5 14.5c4-1 11-1 15 0" /></>,
  home: <path d="M4.5 10.4 11.4 4.9a1 1 0 0 1 1.2 0l6.9 5.5V18.5a1.5 1.5 0 0 1-1.5 1.5h-3.5v-5.2a1 1 0 0 0-1-1h-3a1 1 0 0 0-1 1V20H6a1.5 1.5 0 0 1-1.5-1.5z" />,
  compass: <><circle cx="12" cy="12" r="8.25" /><path d="M15.2 8.8l-1.9 4.5-4.5 1.9 1.9-4.5z" /></>,
  calendar: <><rect x="4.25" y="5.5" width="15.5" height="14.25" rx="3.25" /><path d="M4.25 10h15.5M8.5 3.75v3.5M15.5 3.75v3.5" /></>,
  user: <><circle cx="12" cy="8.25" r="3.75" /><path d="M5 19.5c1.3-3.3 3.9-5 7-5s5.7 1.7 7 5" /></>,
  image: <><rect x="3.5" y="5" width="17" height="14" rx="3" /><circle cx="9" cy="10" r="1.6" /><path d="M20.5 16l-5-5-8 8" /></>,
  video: <><rect x="3.5" y="6" width="12.5" height="12" rx="3" /><path d="M16 10.5l4.5-2.7v8.4L16 13.5" /></>,
  poll: <path d="M5 19V11M12 19V5M19 19v-6" />,
  play: <path d="M8 5.5v13l10.5-6.5z" />,
  volume: <><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" /><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" /></>,
  volumeOff: <><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" /><path d="M16 9.5l5 5M21 9.5l-5 5" /></>,
  mask: <><path d="M3.5 8.5c2.8-1.6 5.6-1.8 8.5-.6 2.9-1.2 5.7-1 8.5.6 0 5-2.6 8-5.4 8-1.5 0-2-1.6-3.1-1.6s-1.6 1.6-3.1 1.6c-2.8 0-5.4-3-5.4-8z" /><circle cx="8.3" cy="11" r="1.2" /><circle cx="15.7" cy="11" r="1.2" /></>,
  eyeOff: <><path d="M4 4l16 16" /><path d="M9.9 5.7A9.6 9.6 0 0 1 12 5.5c5 0 8.5 5 8.5 6.5 0 .8-.9 2.4-2.5 3.9M6.3 7.6C4.6 9 3.5 10.9 3.5 12c0 1.5 3.5 6.5 8.5 6.5 1.6 0 3-.5 4.3-1.2" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" /></>,
  pinOff: <><path d="M4 4l16 16" /><path d="M8.2 5.6A6.5 6.5 0 0 1 18.5 10c0 1.7-.7 3.5-1.6 5.1M15 18.4c-1.5 1.6-3 2.6-3 2.6s-6.5-6-6.5-11c0-.7.1-1.4.3-2" /></>,
  shieldCheck: <><path d="M12 3.5l7 2.6v5.6c0 4.4-2.9 7.6-7 8.8-4.1-1.2-7-4.4-7-8.8V6.1z" /><path d="M8.8 12l2.2 2.2 4.2-4.4" /></>,
  lock: <><rect x="5" y="10.5" width="14" height="9.5" rx="2.5" /><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" /></>,
} as const;

export type IconName = keyof typeof PATHS;

interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'name'> {
  name: IconName;
  size?: number;
  strokeWidth?: number;
}

export function Icon({ name, size = 20, strokeWidth = 1.8, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      data-icon={name}
      {...rest}
    >
      {PATHS[name]}
    </svg>
  );
}
