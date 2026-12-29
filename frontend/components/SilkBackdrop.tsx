export function SilkBackdrop() {
  return (
    <svg
      className="pointer-events-none absolute inset-0 h-full w-full"
      viewBox="0 0 1200 760"
      preserveAspectRatio="xMidYMax slice"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="serza-silk" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0" />
          <stop offset="0.35" stopColor="#d7d9de" stopOpacity="0.9" />
          <stop offset="0.65" stopColor="#8b8e95" stopOpacity="0.8" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="serza-beam" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.5" />
          <stop offset="0.7" stopColor="#c3c6cc" stopOpacity="0.12" />
          <stop offset="1" stopColor="#c3c6cc" stopOpacity="0" />
        </linearGradient>
        <radialGradient id="serza-floor" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.55" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
        <filter id="serza-soft" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="14" />
        </filter>
        <filter id="serza-softer" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="30" />
        </filter>
      </defs>
      <g fill="none" stroke="url(#serza-silk)" strokeWidth="1.2" opacity="0.55">
        <path className="hero-ribbon" d="M-60 440 C 230 300, 430 580, 700 440 S 1100 320, 1270 470" />
        <path
          className="hero-ribbon"
          d="M-60 500 C 260 380, 470 620, 720 490 S 1120 400, 1270 520"
          style={{ animationDelay: "1.1s" }}
        />
        <path
          className="hero-ribbon"
          d="M-60 380 C 200 250, 460 520, 690 390 S 1080 270, 1270 400"
          style={{ animationDelay: "1.4s" }}
        />
        <path
          className="hero-ribbon"
          d="M-60 560 C 300 460, 500 660, 740 540 S 1130 470, 1270 580"
          style={{ animationDelay: "1.7s" }}
        />
      </g>
      <g className="hero-beam">
        <polygon points="545,0 655,0 930,660 270,660" fill="url(#serza-beam)" filter="url(#serza-soft)" />
        <polygon points="575,0 625,0 700,660 500,660" fill="url(#serza-beam)" opacity="0.7" />
      </g>
      <g className="hero-glow">
        <ellipse cx="600" cy="660" rx="460" ry="34" fill="url(#serza-floor)" filter="url(#serza-softer)" />
        <rect x="0" y="660" width="1200" height="1" fill="#c3c6cc" opacity="0.5" />
      </g>
    </svg>
  );
}
