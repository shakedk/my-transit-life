// The home page illustration: two made-up posters, drawn as plain SVG for this page. Lines run
// side by side through shared stations, like the real thing, but nothing here is real data.

const BRAID = [
  { color: '#e4002b', dy: -9 },
  { color: '#f2a900', dy: 0 },
  { color: '#0072ce', dy: 9 },
];

function Braid({ dy, color, width }: { dy: number; color: string; width: number }) {
  return (
    <path
      d={`M-10 ${250 + dy}C40 ${250 + dy} 60 ${190 + dy} 110 ${170 + dy}S190 ${150 + dy} 220 ${110 + dy}S270 ${60 + dy} 320 ${60 + dy}`}
      fill="none"
      stroke={color}
      strokeWidth={width}
      strokeLinecap="round"
    />
  );
}

function Station({
  x,
  y,
  label,
  anchor = 'start',
}: {
  x: number;
  y: number;
  label: string;
  anchor?: 'start' | 'end';
}) {
  return (
    <g>
      <rect
        x={x - 5}
        y={y - 15}
        width="10"
        height="30"
        rx="5"
        fill="#ffffff"
        stroke="#1b1b19"
        strokeWidth="2.2"
        transform={`rotate(-38 ${x} ${y})`}
      />
      <text
        x={anchor === 'start' ? x + 14 : x - 14}
        y={y + (anchor === 'start' ? 18 : -10)}
        textAnchor={anchor}
        fontFamily="'Inter Variable', system-ui, sans-serif"
        fontSize="10.5"
        fontWeight="600"
        fill="#1b1b19"
      >
        {label}
      </text>
    </g>
  );
}

export function HeroArt() {
  return (
    <svg
      viewBox="0 0 470 500"
      width="100%"
      height="100%"
      role="img"
      aria-label="Two example posters with colored transit lines running side by side"
    >
      <defs>
        <filter id="hero-shadow" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="14" stdDeviation="14" floodColor="#18160f" floodOpacity="0.18" />
        </filter>
        <clipPath id="hero-map">
          <rect x="18" y="18" width="264" height="300" rx="2" />
        </clipPath>
        <clipPath id="hero-map-dark">
          <rect x="16" y="16" width="168" height="196" rx="2" />
        </clipPath>
      </defs>

      {/* The poster behind: dark palette. */}
      <g transform="translate(258 36) rotate(6)" filter="url(#hero-shadow)">
        <rect width="200" height="282" rx="3" fill="#15171c" />
        <g clipPath="url(#hero-map-dark)">
          <rect x="16" y="16" width="168" height="196" fill="#22252c" />
          <path d="M16 70h168M16 140h168M70 16v196M130 16v196" stroke="#2c3039" strokeWidth="5" />
          <path
            d="M10 180C60 170 80 90 130 80S190 40 200 30"
            fill="none"
            stroke="#e7b04b"
            strokeWidth="6"
            strokeLinecap="round"
          />
          <path
            d="M10 190C60 180 84 100 134 90S194 50 204 40"
            fill="none"
            stroke="#9cc9f5"
            strokeWidth="6"
            strokeLinecap="round"
          />
        </g>
        <text
          x="16"
          y="246"
          fontFamily="'Bebas Neue', 'Oswald Variable', sans-serif"
          fontSize="30"
          fill="#f3efe6"
        >
          NIGHT LINES
        </text>
        <text
          x="16"
          y="264"
          fontFamily="'Inter Variable', sans-serif"
          fontSize="8.5"
          fill="#f3efe6"
          opacity="0.7"
        >
          Two routes, one city
        </text>
      </g>

      {/* The poster in front: paper palette. */}
      <g transform="translate(16 82) rotate(-3)" filter="url(#hero-shadow)">
        <rect width="300" height="400" rx="3" fill="#f4f1ea" />
        <g clipPath="url(#hero-map)">
          <rect x="18" y="18" width="264" height="300" fill="#e9e5dc" />
          <path
            d="M18 120h264M18 220h264M90 18v300M200 18v300M18 40l264 200"
            stroke="#f6f3ec"
            strokeWidth="9"
          />
          <path d="M18 290c50-20 110 10 160-10s80-30 104-24v60H18Z" fill="#cdd9e3" />
          <rect x="210" y="150" width="56" height="40" rx="6" fill="#dbe4d2" />
          {BRAID.map((b) => (
            <Braid key={b.color} dy={b.dy} color={b.color} width={7.5} />
          ))}
          <Station x={110} y={170} label="Central" />
          <Station x={222} y={110} label="Harbour" anchor="end" />
          <Station x={52} y={240} label="West End" />
          <circle cx="160" cy="146" r="4.5" fill="#ffffff" stroke="#1b1b19" strokeWidth="2" />
          <circle cx="272" cy="70" r="4.5" fill="#ffffff" stroke="#1b1b19" strokeWidth="2" />
        </g>
        <text
          x="18"
          y="362"
          fontFamily="'Bebas Neue', 'Oswald Variable', sans-serif"
          fontSize="44"
          letterSpacing="0.5"
          fill="#1d1d1b"
        >
          MY COMMUTE
        </text>
        <text
          x="18"
          y="382"
          fontFamily="'Inter Variable', sans-serif"
          fontSize="10"
          fill="#1d1d1b"
          opacity="0.7"
        >
          Three lines · eleven stops · every day
        </text>
        {/* A heart sticker on the poster. */}
        <g transform="translate(236 334) rotate(12)">
          <path
            d="M16 27C10 22.5 4 18 4 11.6 4 7.8 7 5 10.6 5c2.4 0 4.3 1.2 5.4 3.1C17.2 6.2 19.1 5 21.5 5 25.1 5 28 7.8 28 11.6 28 18 22 22.5 16 27Z"
            fill="#e4002b"
            stroke="#1b1b19"
            strokeWidth="2"
            strokeLinejoin="round"
          />
        </g>
      </g>
    </svg>
  );
}
