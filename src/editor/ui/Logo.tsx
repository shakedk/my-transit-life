// The Transit Life mark: three lines running side by side through a station, drawn for this app.

export function Logo({ size = 28, title }: { size?: number; title?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      <rect width="32" height="32" rx="8" fill="#1b1b19" />
      <path
        d="M5 21.5h7.5l7-11H27"
        fill="none"
        stroke="#e4002b"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M5 25h9.5l7-11H27"
        fill="none"
        stroke="#f2a900"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M5 18h5.5l7-11H27"
        fill="none"
        stroke="#3d8bfd"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect
        x="12.2"
        y="9.6"
        width="5.6"
        height="15.2"
        rx="2.8"
        transform="rotate(33 15 17.2)"
        fill="#ffffff"
        stroke="#1b1b19"
        strokeWidth="1.4"
      />
    </svg>
  );
}
