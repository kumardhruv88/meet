/**
 * Hero illustration: friends on a sofa watching a film together, lit by the
 * screen, with two more friends joining by video. Inline SVG: no image to load,
 * sharp at any size, and decorative only (aria-hidden).
 */

const FRIENDS = [
  { x: 128, head: 27, shoulders: 62, rim: '#ff6b6b' },
  { x: 222, head: 30, shoulders: 68, rim: '#ffb86b' },
  { x: 330, head: 28, shoulders: 64, rim: '#ff4545' },
  { x: 430, head: 26, shoulders: 60, rim: '#ff8fa3' },
] as const;

const REACTIONS = [
  { x: 205, y: 300, emoji: '😂', delay: '0s' },
  { x: 350, y: 292, emoji: '🔥', delay: '1.3s' },
  { x: 440, y: 305, emoji: '❤️', delay: '2.4s' },
] as const;

function Friend({ x, head, shoulders, rim }: (typeof FRIENDS)[number]) {
  const top = 372;
  return (
    <g>
      {/* shoulders and back */}
      <path
        d={`M ${String(x - shoulders)} 470 C ${String(x - shoulders)} ${String(top + 18)}, ${String(x - shoulders / 2)} ${String(top)}, ${String(x)} ${String(top)} C ${String(x + shoulders / 2)} ${String(top)}, ${String(x + shoulders)} ${String(top + 18)}, ${String(x + shoulders)} 470 Z`}
        fill="#150709"
      />
      <path
        d={`M ${String(x - shoulders + 6)} ${String(top + 30)} C ${String(x - shoulders / 2)} ${String(top + 2)}, ${String(x + shoulders / 2)} ${String(top + 2)}, ${String(x + shoulders - 6)} ${String(top + 30)}`}
        fill="none"
        stroke={rim}
        strokeOpacity="0.55"
        strokeWidth="2"
      />
      {/* head, rim-lit by the screen */}
      <circle cx={x} cy={top - head + 4} r={head} fill="#150709" />
      <path
        d={`M ${String(x - head + 4)} ${String(top - head - 6)} A ${String(head)} ${String(head)} 0 0 1 ${String(x + head - 4)} ${String(top - head - 6)}`}
        fill="none"
        stroke={rim}
        strokeOpacity="0.8"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </g>
  );
}

function RemoteFriend({
  cx,
  cy,
  initials,
  color,
}: {
  cx: number;
  cy: number;
  initials: string;
  color: string;
}) {
  return (
    <g>
      <circle cx={cx} cy={cy} r="30" fill="#1d0d10" stroke="rgb(255 255 255 / 0.18)" />
      <circle cx={cx} cy={cy} r="24" fill={color} fillOpacity="0.9" />
      <text
        x={cx}
        y={cy + 5}
        textAnchor="middle"
        fontSize="15"
        fontWeight="600"
        fill="#1a0a0c"
        fontFamily="inherit"
      >
        {initials}
      </text>
      <circle cx={cx + 21} cy={cy + 21} r="6" fill="#34d399" stroke="#1d0d10" strokeWidth="3" />
    </g>
  );
}

export function HeroScene() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 560 500"
      className="wa-hero-scene h-auto w-full"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient id="hs-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2a0508" />
          <stop offset="0.55" stopColor="#b3121b" />
          <stop offset="1" stopColor="#ff7a45" />
        </linearGradient>
        <radialGradient id="hs-sun" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#ffe3c2" />
          <stop offset="0.6" stopColor="#ffb27a" />
          <stop offset="1" stopColor="#ff7a45" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="hs-beam" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ff5a4a" stopOpacity="0.38" />
          <stop offset="1" stopColor="#ff5a4a" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="hs-sofa" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#3a0c11" />
          <stop offset="1" stopColor="#1a0608" />
        </linearGradient>
        <radialGradient id="hs-glow" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#ff2a2a" stopOpacity="1" />
          <stop offset="1" stopColor="#ff2a2a" stopOpacity="0" />
        </radialGradient>
        <clipPath id="hs-screen">
          <rect x="70" y="30" width="420" height="236" rx="12" />
        </clipPath>
      </defs>

      {/* glow behind the screen */}
      <ellipse
        cx="280"
        cy="150"
        rx="250"
        ry="150"
        fill="url(#hs-glow)"
        opacity="0.35"
        className="wa-hero-glow"
      />

      {/* the screen and the film on it */}
      <rect
        x="62"
        y="22"
        width="436"
        height="252"
        rx="16"
        fill="#0d0405"
        stroke="rgb(255 255 255 / 0.12)"
      />
      <g clipPath="url(#hs-screen)">
        <rect x="70" y="30" width="420" height="236" fill="url(#hs-sky)" />
        <circle cx="300" cy="190" r="70" fill="url(#hs-sun)" />
        <circle cx="300" cy="190" r="34" fill="#fff1df" />
        <path
          d="M70 266 L70 214 L130 180 L170 206 L230 160 L292 212 L340 186 L398 222 L452 192 L490 214 L490 266 Z"
          fill="#1a0507"
        />
        <path d="M70 266 L70 236 L160 222 L250 240 L360 226 L490 244 L490 266 Z" fill="#0d0304" />
        {/* player chrome */}
        <rect x="86" y="44" width="78" height="22" rx="11" fill="#ff4545" />
        <circle cx="100" cy="55" r="4" fill="#fff" className="wa-live-dot" />
        <text x="110" y="59.5" fontSize="11.5" fontWeight="600" fill="#fff" fontFamily="inherit">
          In sync
        </text>
        <rect x="86" y="246" width="388" height="4" rx="2" fill="rgb(255 255 255 / 0.22)" />
        <rect
          x="86"
          y="246"
          width="388"
          height="4"
          rx="2"
          fill="#ff4545"
          className="wa-hero-progress"
        />
      </g>

      {/* light falling from the screen onto the room */}
      <path d="M92 274 L468 274 L560 500 L0 500 Z" fill="url(#hs-beam)" />

      {/* friends joining by video, linked to the screen */}
      <path
        d="M36 96 C 50 110, 56 120, 66 128"
        stroke="#ff4545"
        strokeOpacity="0.6"
        strokeWidth="2"
        strokeDasharray="4 5"
        className="wa-hero-link"
      />
      <path
        d="M524 96 C 510 110, 504 120, 494 128"
        stroke="#ff4545"
        strokeOpacity="0.6"
        strokeWidth="2"
        strokeDasharray="4 5"
        className="wa-hero-link"
      />
      <RemoteFriend cx={36} cy={66} initials="SK" color="#7dd3fc" />
      <RemoteFriend cx={524} cy={66} initials="KR" color="#fcd34d" />

      {/* sofa */}
      <rect x="40" y="410" width="480" height="78" rx="22" fill="url(#hs-sofa)" />
      <rect x="22" y="396" width="52" height="98" rx="20" fill="#2a090d" />
      <rect x="486" y="396" width="52" height="98" rx="20" fill="#2a090d" />

      {FRIENDS.map((f) => (
        <Friend key={f.x} {...f} />
      ))}

      {/* popcorn between two friends */}
      <g transform="translate(266 398)">
        <path d="M0 0 L36 0 L31 44 L5 44 Z" fill="#fff" />
        <path d="M8 0 L10 44 M18 0 L18 44 M28 0 L26 44" stroke="#ff4545" strokeWidth="4" />
        <circle cx="6" cy="-3" r="6" fill="#fff4d6" />
        <circle cx="17" cy="-7" r="7" fill="#fff4d6" />
        <circle cx="29" cy="-3" r="6" fill="#fff4d6" />
      </g>

      {REACTIONS.map((r) => (
        <text
          key={r.emoji}
          x={r.x}
          y={r.y}
          fontSize="26"
          className="wa-hero-reaction"
          style={{ animationDelay: r.delay }}
        >
          {r.emoji}
        </text>
      ))}
    </svg>
  );
}
