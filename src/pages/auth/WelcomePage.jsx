import { useNavigate } from "react-router-dom";
import { getCurrentVersion } from "../../services/updateService";
import { WELCOME_BG_DATA_URI } from "../../assets/welcomeBg";
import LogoEHadir from "../../components/LogoEHadir";
import SignInPage from "./SignInPage";
import useIsDesktop from "../../hooks/useIsDesktop";

export default function WelcomePage() {
  const navigate = useNavigate();
  const desktop = useIsDesktop();
  const appVersion = getCurrentVersion().version;

  // Desktop: satu layar 2 kolom (sambutan + login) langsung bisa dipakai.
  // HP: tetap alur lama welcome → "Mulai Sekarang" → /login.
  if (desktop) return <SignInPage />;

  return (
    <div className="welcome-frame">
      <style>{WELCOME_STYLES}</style>

      {/* Foto latar full layar + gradien bawah untuk teks.
          Foto disematkan sebagai data URI (bukan file public/) karena push
          snapshot GitHub menolak file biner. */}
      <img className="welcome-bg" src={WELCOME_BG_DATA_URI} alt="" aria-hidden="true" />
      <div className="welcome-shade" aria-hidden="true" />

      <div className="welcome-inner">
        <h1 className="m-title">Selamat datang di</h1>

        <LogoEHadir className="welcome-logo" variant="dark" />

        <p className="m-tag">Absen anti ribet, kerja makin greget!</p>

        <button className="m-btn" type="button" onClick={() => navigate("/login")}>
          Mulai Sekarang
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12h14M13 6l6 6-6 6" />
          </svg>
        </button>

        <p className="m-ver">v{appVersion}</p>
      </div>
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
    justify-content: flex-end;
    padding: 0 24px calc(32px + env(safe-area-inset-bottom, 0px));
    background: #000;
    font-family: Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    -webkit-font-smoothing: antialiased;
  }

  /* Foto latar full layar */
  .welcome-bg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: 62% 42%;
  }

  /* Gradien bawah: transparan -> gelap, supaya teks terbaca */
  .welcome-shade {
    position: absolute;
    inset: 0;
    background: linear-gradient(to top,
      rgba(0,0,0,0.88) 0%,
      rgba(0,0,0,0.62) 34%,
      rgba(0,0,0,0.18) 58%,
      rgba(0,0,0,0) 72%);
  }

  .welcome-inner {
    position: relative;
    z-index: 1;
    width: 100%;
    max-width: 480px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    align-items: stretch;
  }

  .m-title {
    font-size: 28px;
    font-weight: 400;
    line-height: 1.3;
    letter-spacing: 0.01em;
    color: #fff;
    text-shadow: 0 2px 12px rgba(0,0,0,.35);
  }

  .welcome-logo { width: 190px; max-width: 72%; height: auto; display: block; margin-top: 6px; }

  .welcome-logo { animation: softUp 0.6s cubic-bezier(.16,1,.3,1) both; }
  .m-title { animation: softUp 0.6s cubic-bezier(.16,1,.3,1) 0.08s both; }
  .m-tag   { animation: softUp 0.6s cubic-bezier(.16,1,.3,1) 0.16s both; }
  .m-btn   { animation: softUp 0.6s cubic-bezier(.16,1,.3,1) 0.24s both; }
  .m-ver   { animation: fadeIn 0.6s ease 0.32s both; }

  @keyframes softUp {
    0%   { transform: translateY(14px); opacity: 0; }
    100% { transform: translateY(0); opacity: 1; }
  }
  @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }

  /* ── TAGLINE ── */
  .m-tag {
    margin: 6px 0 0;
    font-size: 15px;
    font-weight: 500;
    line-height: 1.55;
    color: rgba(255,255,255,0.88);
    text-shadow: 0 1px 8px rgba(0,0,0,.35);
  }

  /* ── CTA ── */
  .m-btn {
    margin-top: 14px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    width: 100%;
    height: 52px;
    border: none;
    border-radius: 999px;
    background: #2F8BF8;
    color: #ffffff;
    font-family: inherit;
    font-size: 15px;
    font-weight: 700;
    cursor: pointer;
    box-shadow: 0 10px 24px -8px rgba(47,139,248,0.7);
    transition: transform 0.3s cubic-bezier(.32,.72,0,1), box-shadow 0.3s;
  }
  .m-btn svg { width: 17px; height: 17px; flex: none; }
  .m-btn:hover { transform: translateY(-1px); box-shadow: 0 12px 28px -8px rgba(47,139,248,0.75); }
  .m-btn:active { transform: scale(0.97); }

  /* ── VERSI ── */
  .m-ver {
    margin: 10px 0 0;
    text-align: center;
    font-size: 12px;
    font-weight: 600;
    color: rgba(255,255,255,0.55);
  }

  @media (prefers-reduced-motion: reduce) {
    .welcome-logo, .m-title, .m-tag, .m-btn, .m-ver {
      animation: none !important;
      opacity: 1 !important;
      transform: none !important;
    }
  }
`;
