// The editor's icons: simple 24×24 stroke drawings we made for this app, rendered as JSX
// (no inline SVG strings, no icon font, nothing fetched).

import type { ReactNode } from 'react';

const ICONS = {
  undo: (
    <>
      <path d="M8.5 6.5 4.5 10.5l4 4" />
      <path d="M4.5 10.5h10a5 5 0 0 1 0 10h-3" />
    </>
  ),
  redo: (
    <>
      <path d="m15.5 6.5 4 4-4 4" />
      <path d="M19.5 10.5h-10a5 5 0 0 0 0 10h3" />
    </>
  ),
  download: (
    <>
      <path d="M12 4v11" />
      <path d="m7.5 10.5 4.5 4.5 4.5-4.5" />
      <path d="M4.5 15.5v3a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-3" />
    </>
  ),
  upload: (
    <>
      <path d="M12 15V4" />
      <path d="m7.5 8.5 4.5-4.5 4.5 4.5" />
      <path d="M4.5 15.5v3a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-3" />
    </>
  ),
  export: (
    <>
      <rect x="5" y="3.5" width="14" height="17" rx="1.5" />
      <path d="M8.5 8h7M8.5 11.5h7M8.5 15h4" />
    </>
  ),
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  close: <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />,
  trash: (
    <>
      <path d="M4.5 7h15" />
      <path d="M9.5 7V4.5h5V7" />
      <path d="M6.5 7l1 12.5a1.5 1.5 0 0 0 1.5 1.5h6a1.5 1.5 0 0 0 1.5-1.5l1-12.5" />
      <path d="M10.5 11v6M13.5 11v6" />
    </>
  ),
  eye: (
    <>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  eyeOff: (
    <>
      <path d="M4 4l16 16" />
      <path d="M9.9 6a9.6 9.6 0 0 1 2.1-.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.7 3.5M6.4 7.6A16 16 0 0 0 2.5 12S6 18.5 12 18.5a9 9 0 0 0 4.3-1.1" />
      <path d="M10 10.2a3 3 0 0 0 3.9 3.9" />
    </>
  ),
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6" />
      <path d="m15 15 5 5" />
    </>
  ),
  chevronDown: <path d="m6.5 9.5 5.5 5.5 5.5-5.5" />,
  chevronRight: <path d="m9.5 6.5 5.5 5.5-5.5 5.5" />,
  chevronLeft: <path d="m14.5 6.5-5.5 5.5 5.5 5.5" />,
  network: (
    <>
      <circle cx="6" cy="6" r="2.25" />
      <circle cx="18" cy="8" r="2.25" />
      <circle cx="9" cy="18" r="2.25" />
      <path d="M8.2 6.4 15.8 7.6M7 8 8.5 15.8M16.5 9.8l-5.8 6.6" />
    </>
  ),
  route: (
    <>
      <circle cx="6" cy="18" r="2.25" />
      <circle cx="18" cy="6" r="2.25" />
      <path d="M8 17h5.5a3.5 3.5 0 0 0 0-7h-3a3.5 3.5 0 0 1 0-7H16" />
    </>
  ),
  pin: (
    <>
      <path d="M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11Z" />
      <circle cx="12" cy="10" r="2.25" />
    </>
  ),
  lines: (
    <>
      <path d="M3.5 9c3 0 3-3 6-3s3 3 6 3 3-3 5-3" />
      <path d="M3.5 17c3 0 3-3 6-3s3 3 6 3 3-3 5-3" />
    </>
  ),
  metro: (
    <>
      <rect x="5.5" y="3.5" width="13" height="14" rx="3" />
      <path d="M5.5 11.5h13M9 20.5l1.5-3M15 20.5l-1.5-3" />
      <circle cx="9" cy="14.5" r=".8" fill="currentColor" />
      <circle cx="15" cy="14.5" r=".8" fill="currentColor" />
    </>
  ),
  train: (
    <>
      <path d="M7 3.5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-10a2 2 0 0 1 2-2Z" />
      <path d="M5 10.5h14M12 3.5v7M8 20.5l1.5-3M16 20.5l-1.5-3" />
    </>
  ),
  tram: (
    <>
      <path d="M9 3.5h6M12 3.5v3" />
      <rect x="6.5" y="6.5" width="11" height="11" rx="2.5" />
      <path d="M6.5 12h11M9 20.5l1.5-3M15 20.5l-1.5-3" />
    </>
  ),
  bus: (
    <>
      <rect x="4.5" y="4" width="15" height="13.5" rx="2.5" />
      <path d="M4.5 11h15M7.5 17.5v2.5M16.5 17.5v2.5" />
      <circle cx="8" cy="14.25" r=".8" fill="currentColor" />
      <circle cx="16" cy="14.25" r=".8" fill="currentColor" />
    </>
  ),
  ferry: (
    <>
      <path d="M4 14.5h16l-2.5 4h-11Z" />
      <path d="M7 14.5V10h10v4.5M10 10V7h4v3" />
      <path d="M3.5 21c1.5 0 1.5-1 3-1s1.5 1 3 1 1.5-1 3-1 1.5 1 3 1 1.5-1 3-1" />
    </>
  ),
  refresh: (
    <>
      <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" />
      <path d="M19.5 4v4h-4" />
    </>
  ),
  stop: (
    <>
      <path d="M3 12h4M17 12h4" />
      <circle cx="12" cy="12" r="4.5" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" />
    </>
  ),
  style: (
    <>
      <path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.4 0 2-1 1.6-2.1-.5-1.3.2-2.4 1.6-2.4H17a3.5 3.5 0 0 0 3.5-3.5c0-4.9-3.8-9-8.5-9Z" />
      <circle cx="8" cy="11" r="1.1" fill="currentColor" />
      <circle cx="11" cy="7.5" r="1.1" fill="currentColor" />
      <circle cx="15.5" cy="8.5" r="1.1" fill="currentColor" />
    </>
  ),
  sticker: (
    <>
      <path d="M20.5 12.5V6a2.5 2.5 0 0 0-2.5-2.5H6A2.5 2.5 0 0 0 3.5 6v12A2.5 2.5 0 0 0 6 20.5h6.5" />
      <path d="M20.5 12.5h-5.5a2.5 2.5 0 0 0-2.5 2.5v5.5Z" />
      <path d="M8.5 9.5h.01M15.5 9.5h.01" />
      <path d="M8.5 13.5c.8 1 1.9 1.5 3.5 1.5" />
    </>
  ),
  home: (
    <>
      <path d="M4 10.5 12 4l8 6.5" />
      <path d="M6 9v10.5h12V9" />
    </>
  ),
  flip: (
    <>
      <path d="M12 3.5v17" strokeDasharray="2 2.5" />
      <path d="M9 7 3.5 17H9Z" />
      <path d="M15 7l5.5 10H15Z" />
    </>
  ),
  toFront: (
    <>
      <rect x="8" y="8" width="11" height="11" rx="1.5" fill="currentColor" fillOpacity="0.18" />
      <path d="M16 5V4.5A1.5 1.5 0 0 0 14.5 3h-10A1.5 1.5 0 0 0 3 4.5v10A1.5 1.5 0 0 0 4.5 16H5" />
    </>
  ),
  toBack: (
    <>
      <rect x="3" y="3" width="11" height="11" rx="1.5" fill="currentColor" fillOpacity="0.18" />
      <path d="M17 8h1.5A1.5 1.5 0 0 1 20 9.5v9a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 8 18.5V17" />
    </>
  ),
  arrowUp: <path d="M12 19V5M6.5 10.5 12 5l5.5 5.5" />,
  arrowDown: <path d="M12 5v14M6.5 13.5 12 19l5.5-5.5" />,
  image: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <circle cx="9" cy="10" r="1.75" />
      <path d="m4 18 5.5-5 4 3.5 2.5-2 4.5 3.5" />
    </>
  ),
  alert: (
    <>
      <path d="M12 3.5 21.5 20h-19Z" />
      <path d="M12 10v4.5M12 17.2h.01" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5.5M12 7.8h.01" />
    </>
  ),
  pencil: (
    <>
      <path d="M15 5.5 18.5 9 9 18.5H5.5V15Z" />
      <path d="m13 7.5 3.5 3.5" />
    </>
  ),
  label: (
    <>
      <path d="M4 18 8.5 6h1L14 18M5.6 14h6.8" />
      <path d="M16 11.5c.5-.9 1.3-1.3 2.3-1.3 1.4 0 2.2.8 2.2 2.2V18M20.5 14.5c-3.5 0-4.8.8-4.8 2 0 1 .8 1.7 2 1.7 1.6 0 2.8-1.2 2.8-3" />
    </>
  ),
  portrait: <rect x="6.5" y="3.5" width="11" height="17" rx="1.5" />,
  landscape: <rect x="3.5" y="6.5" width="17" height="11" rx="1.5" />,
  panel: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <path d="M14.5 4.5v15" />
    </>
  ),
  fit: (
    <>
      <path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15" />
      <path d="M8 15.5 11 9l2 4 1.5-2 1.5 4.5" />
    </>
  ),
  keyboard: (
    <>
      <rect x="2.5" y="6" width="19" height="12" rx="2" />
      <path d="M6 10h.01M9.3 10h.01M12.6 10h.01M15.9 10h.01M18.2 10h.01M7.5 14h9" />
    </>
  ),
  copy: (
    <>
      <rect x="8.5" y="8.5" width="11" height="11" rx="1.5" />
      <path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5" />
    </>
  ),
  open: (
    <>
      <path d="M13.5 4.5h6v6" />
      <path d="M19.5 4.5 11 13" />
      <path d="M17.5 14v4a2 2 0 0 1-2 2h-9.5a2 2 0 0 1-2-2V8.5a2 2 0 0 1 2-2h4" />
    </>
  ),
  rotate: (
    <>
      <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" />
      <path d="M19.5 4.5v4h-4" />
    </>
  ),
  spinner: <path d="M12 3.5a8.5 8.5 0 1 1-8.5 8.5" />,
  cloud: <path d="M7 18.5h10a4 4 0 0 0 .6-8 5.5 5.5 0 0 0-10.6-1.3A4.7 4.7 0 0 0 7 18.5Z" />,
  cloudCheck: (
    <>
      <path d="M7 18.5h10a4 4 0 0 0 .6-8 5.5 5.5 0 0 0-10.6-1.3A4.7 4.7 0 0 0 7 18.5Z" />
      <path d="m9.5 13.5 2 2 3.5-3.5" />
    </>
  ),
  cloudOff: (
    <>
      <path d="M7 18.5h10a4 4 0 0 0 .6-8 5.5 5.5 0 0 0-10.6-1.3A4.7 4.7 0 0 0 7 18.5Z" />
      <path d="M12 11v3M12 16.3h.01" />
    </>
  ),
} as const satisfies Record<string, ReactNode>;

export type IconName = keyof typeof ICONS;

export function Icon({
  name,
  size = 18,
  className,
}: {
  name: IconName;
  size?: number;
  className?: string | undefined;
}) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {ICONS[name]}
    </svg>
  );
}
