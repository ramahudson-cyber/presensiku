import { useNavigate } from "react-router-dom";
import { getCurrentVersion } from "../../services/updateService";

export default function WelcomePage() {
  const navigate = useNavigate();
  const appVersion = getCurrentVersion().version;

  return (
    <div className="welcome-frame">
      <style>{WELCOME_STYLES}</style>

      <div className="welcome-inner">
        {/* Logo e-Hadir resmi */}
        <div className="ehadir-logo">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 820 260" role="img" aria-label="e-Hadir">
            <defs>
              <linearGradient id="pinMainGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#0068c4" />
                <stop offset="65%" stopColor="#005bb5" />
                <stop offset="100%" stopColor="#004994" />
              </linearGradient>
              <linearGradient id="pinHighlightGrad" x1="20%" y1="0%" x2="80%" y2="100%">
                <stop offset="0%" stopColor="#1e88e5" stopOpacity="0.65" />
                <stop offset="55%" stopColor="#0d74d1" stopOpacity="0.35" />
                <stop offset="100%" stopColor="#0052a3" stopOpacity="0.1" />
              </linearGradient>
              <linearGradient id="brandBlueGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#0066c0" />
                <stop offset="100%" stopColor="#0057a8" />
              </linearGradient>
              <clipPath id="pinClip">
                <path d="M 102 68 C 60 68, 30 98, 30 139 C 30 176, 61 213, 102 246 C 143 213, 174 176, 174 139 C 174 98, 144 68, 102 68 Z" />
              </clipPath>
            </defs>

            {/* Pin berisi huruf e — jatuh lebih dulu */}
            <g className="m-pin">
              <path fill="url(#pinMainGrad)" fillRule="evenodd" d="M 102 68 C 60 68, 30 98, 30 139 C 30 176, 61 213, 102 246 C 138 217, 167 183, 173 149 L 124 149 C 120 156, 112 160, 102 160 C 86 160, 74 150, 73 136 L 174 136 C 173 96, 143 68, 102 68 Z M 74 119 C 77 104, 88 95, 102 95 C 116 95, 127 104, 130 119 Z" />
              <g className="m-shine" clipPath="url(#pinClip)">
                <path fill="url(#pinHighlightGrad)" d="M 34 166 C 66 196, 138 196, 170 166 C 155 198, 130 223, 102 246 C 74 223, 49 198, 34 166 Z" />
              </g>
            </g>

            <rect className="m-dash" x="193" y="139" width="44" height="21" rx="1.5" fill="url(#brandBlueGrad)" />

            <g className="m-word" fill="url(#brandBlueGrad)">
              <path d="M 260 72 H 294 V 122 H 346 V 72 H 380 V 194 H 346 V 150 H 294 V 194 H 260 Z" />
              <path fillRule="evenodd" d="M 442 99 C 472 99, 491 116, 491 146 V 194 H 460 V 182 C 453 191, 442 196, 428 196 C 405 196, 391 182, 391 163 C 391 142, 408 131, 439 131 H 459 V 128 C 459 119, 452 114, 439 114 C 427 114, 417 118, 409 124 L 397 107 C 409 101, 424 99, 442 99 Z M 437 175 C 450 175, 459 168, 459 158 V 150 H 441 C 427 150, 421 154, 421 162 C 421 170, 427 175, 437 175 Z" />
              <path fillRule="evenodd" d="M 573 66 H 605 V 194 H 574 V 182 C 567 191, 556 196, 543 196 C 517 196, 500 176, 500 147 C 500 118, 517 99, 543 99 C 556 99, 566 104, 573 112 Z M 553 171 C 566 171, 574 161, 574 147 C 574 133, 566 124, 553 124 C 540 124, 532 133, 532 147 C 532 161, 540 171, 553 171 Z" />
              <rect x="625" y="101" width="32" height="93" rx="1" />
              <path d="M 677 101 H 708 V 117 C 714 105, 725 99, 739 99 C 744 99, 748 100, 751 101 V 129 C 747 128, 742 127, 736 127 C 718 127, 709 137, 709 156 V 194 H 677 Z" />
            </g>

            <g className="m-check" fill="url(#brandBlueGrad)">
              <path d="M 615 70 C 619 66, 625 66, 629 70 L 641 81 C 654 64, 672 49, 691 41 C 695 39, 699 42, 697 46 C 679 60, 661 78, 646 97 C 643 101, 638 101, 635 97 L 615 77 C 612 74, 612 72, 615 70 Z" />
              <path fill="none" stroke="url(#brandBlueGrad)" strokeWidth="6.5" strokeLinecap="round" d="M 617 44 C 629 33, 648 33, 660 44" />
              <path fill="none" stroke="url(#brandBlueGrad)" strokeWidth="6.5" strokeLinecap="round" d="M 626 54 C 633 48, 644 48, 651 54" />
            </g>
          </svg>
        </div>

        <p className="m-tag">
          Absen anti ribet,
          <span className="m-tag2">kerja makin greget!</span>
        </p>

        <button className="m-btn" type="button" onClick={() => navigate("/login")}>
          Mulai Sekarang
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12h14M13 6l6 6-6 6" />
          </svg>
        </button>
      </div>

      <footer className="m-foot">
        <p className="m-foot-p">Presensiku</p>
        <p className="m-foot-v">v{appVersion} — Presensiku</p>
      </footer>
    </div>
  );
}

const WELCOME_STYLES = `
  .welcome-frame {
    position: relative;
    box-sizing: border-box;
    min-height: 100vh;
    min-height: 100svh;
    min-height: 100dvh;
    display: flex;
    flex-direction: column;
    align-items: center;
    /* Konten benar-benar di tengah; footer diposisikan absolut di bawah
       agar tidak menarik konten ke atas. Padding atas/bawah disamakan
       supaya titik tengah konten = titik tengah layar. */
    justify-content: center;
    gap: 8px;
    padding: calc(32px + env(safe-area-inset-top, 0px)) 26px 32px;
    background: #ffffff;
    font-family: Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    -webkit-font-smoothing: antialiased;
  }

  .welcome-inner {
    width: 100%;
    max-width: 340px;
    display: flex;
    flex-direction: column;
    align-items: center;
    margin: 0 auto;
  }

  .ehadir-logo { width: 100%; max-width: 286px; display: block; }
  .ehadir-logo svg { width: 100%; height: auto; display: block; overflow: visible; }

  /* ── MOTION PREMIUM ────────────────────────────────────────────
     Pin (berisi huruf e) jatuh lebih dulu, lalu tanda hubung memanjang,
     huruf H-a-d-i-r naik berurutan, terakhir centang & sinyal.
     Hanya transform/opacity agar tetap di GPU. */
  .m-pin   { transform-origin: 102px 150px; animation: eDrop 0.85s cubic-bezier(.22,1.2,.36,1) both; }
  .m-shine { animation: fadeIn 0.6s ease 0.72s both; }
  .m-dash  { transform-origin: 193px 149px; animation: dashIn 0.42s cubic-bezier(.16,1,.3,1) 0.58s both; }
  .m-word > * { animation: letterRise 0.58s cubic-bezier(.16,1,.3,1) both; }
  .m-word > *:nth-child(1) { animation-delay: 0.70s; }
  .m-word > *:nth-child(2) { animation-delay: 0.78s; }
  .m-word > *:nth-child(3) { animation-delay: 0.86s; }
  .m-word > *:nth-child(4) { animation-delay: 0.94s; }
  .m-word > *:nth-child(5) { animation-delay: 1.02s; }
  .m-check { transform-origin: 650px 70px; animation: checkPop 0.55s cubic-bezier(.16,1.4,.3,1) 1.18s both; }
  .m-tag   { animation: softUp 0.6s cubic-bezier(.16,1,.3,1) 1.30s both; }
  .m-btn   { animation: softUp 0.6s cubic-bezier(.16,1,.3,1) 1.42s both; }
  .m-foot  { animation: fadeIn 0.6s ease 1.55s both; }

  @keyframes eDrop {
    0%   { transform: translateY(-150px) scale(.55); opacity: 0; }
    55%  { transform: translateY(14px) scale(1.06); opacity: 1; }
    78%  { transform: translateY(-5px) scale(.985); }
    100% { transform: translateY(0) scale(1); opacity: 1; }
  }
  @keyframes dashIn {
    0%   { transform: scaleX(0); opacity: 0; }
    100% { transform: scaleX(1); opacity: 1; }
  }
  @keyframes letterRise {
    0%   { transform: translateY(26px); opacity: 0; }
    100% { transform: translateY(0); opacity: 1; }
  }
  @keyframes checkPop {
    0%   { transform: scale(.3) rotate(-14deg); opacity: 0; }
    70%  { transform: scale(1.12) rotate(3deg); opacity: 1; }
    100% { transform: scale(1) rotate(0); opacity: 1; }
  }
  @keyframes softUp {
    0%   { transform: translateY(14px); opacity: 0; }
    100% { transform: translateY(0); opacity: 1; }
  }
  @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }

  /* ── TAGLINE ── */
  .m-tag {
    margin: 20px 0 0;
    font-size: 15.5px;
    font-weight: 500;
    line-height: 1.55;
    letter-spacing: -0.005em;
    text-align: center;
    color: #334155;
  }
  .m-tag2 { display: block; color: #1976D2; font-weight: 600; }

  /* ── CTA ── */
  .m-btn {
    margin-top: 26px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    width: 100%;
    max-width: 250px;
    height: 44px;
    border: none;
    border-radius: 999px;
    background: #1976D2;
    color: #ffffff;
    font-family: inherit;
    font-size: 13.5px;
    font-weight: 700;
    cursor: pointer;
    box-shadow: 0 8px 20px -10px rgba(25, 118, 210, 0.55);
    transition: transform 0.3s cubic-bezier(.32,.72,0,1), box-shadow 0.3s;
  }
  .m-btn svg { width: 15px; height: 15px; flex: none; }
  .m-btn:hover { transform: translateY(-1px); box-shadow: 0 10px 24px -10px rgba(25, 118, 210, 0.62); }
  .m-btn:active { transform: scale(0.97); }

  /* ── FOOTER ── */
  .m-foot {
    position: absolute;
    left: 0;
    right: 0;
    bottom: calc(26px + env(safe-area-inset-bottom, 0px));
    text-align: center;
  }
  .m-foot-p { margin: 0; font-size: 12.5px; font-weight: 700; color: #64748B; }
  .m-foot-v { margin: 2px 0 0; font-size: 12px; font-weight: 600; color: #94A3B8; }

  @media (prefers-reduced-motion: reduce) {
    .m-pin, .m-shine, .m-dash, .m-word > *, .m-check, .m-tag, .m-btn, .m-foot {
      animation: none !important;
      opacity: 1 !important;
      transform: none !important;
    }
  }
`;