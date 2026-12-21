import { WELCOME_BG_DATA_URI } from "../assets/welcomeBg";
import LogoEHadir from "./LogoEHadir";
import useIsDesktop from "../hooks/useIsDesktop";

// Desktop: dua layer (sambutan kiri + konten kanan). HP: konten saja.
export default function AuthSplitLayout({ children }) {
  const desktop = useIsDesktop();
  if (!desktop) return children;

  return (
    <div className="auth-split">
      <style>{AUTH_SPLIT_CSS}</style>

      <section className="auth-split-welcome" aria-label="Sambutan">
        <img className="auth-split-bg" src={WELCOME_BG_DATA_URI} alt="" aria-hidden="true" />
        <div className="auth-split-shade" aria-hidden="true" />
        <div className="auth-split-panel">
          <h1 className="auth-split-title">Selamat datang di</h1>
          <LogoEHadir variant="dark" className="auth-split-logo" />
          <p className="auth-split-tag">
            Absen anti ribet, kerja makin greget. Presensi tepat waktu, langsung dari HP Anda.
          </p>
        </div>
      </section>

      <div className="auth-split-right">{children}</div>
    </div>
  );
}

const AUTH_SPLIT_CSS = `
  .auth-split {
    display: grid;
    grid-template-columns: minmax(0, 1.1fr) minmax(440px, 0.9fr);
    height: 100dvh;
    overflow: hidden;
  }

  /* ── Layer kiri: sambutan ── */
  .auth-split-welcome { position: relative; overflow: hidden; background: #060A12; }
  .auth-split-bg {
    position: absolute; inset: 0;
    width: 100%; height: 100%;
    object-fit: cover; object-position: 62% 32%;
  }
  .auth-split-shade {
    position: absolute; inset: 0;
    background:
      linear-gradient(90deg,
        rgba(6,10,18,0.62) 0%,
        rgba(6,10,18,0.42) 30%,
        rgba(6,10,18,0.14) 56%,
        rgba(6,10,18,0) 78%),
      linear-gradient(to top,
        rgba(6,10,18,0.36) 0%,
        rgba(6,10,18,0) 34%);
  }
  .auth-split-panel {
    position: relative; z-index: 1;
    height: 100%;
    display: flex; flex-direction: column; justify-content: center;
    padding: 56px clamp(32px, 5vw, 88px);
  }
  .auth-split-title {
    margin: 0;
    font-family: 'Urbanist', 'Inter', sans-serif;
    font-size: clamp(34px, 3.2vw, 52px);
    font-weight: 300;
    line-height: 1.12;
    letter-spacing: -0.02em;
    color: #FFFFFF;
    text-wrap: balance;
  }
  .auth-split-logo {
    margin-top: 14px;
    height: clamp(64px, 6vw, 92px); width: auto;
    display: block;
  }
  .auth-split-tag {
    margin: 20px 0 0;
    max-width: 44ch;
    font-size: 18px; line-height: 1.65;
    color: rgba(255,255,255,0.76);
    text-wrap: pretty;
  }

  /* ── Layer kanan: konten (form login) di atas kanvas abu muda ── */
  .auth-split-right {
    --login-page-bg: transparent;
    min-width: 0; min-height: 0;
    overflow-y: auto;
    display: flex; flex-direction: column;
    padding: 40px clamp(24px, 3vw, 56px);
    background: #F5F6F9;
  }
  .auth-split-right .auth-split-login-root { min-height: 0; flex: 1; overflow: visible; }
  .auth-split-login-card {
    flex: none;
    margin-block: auto; /* terpusat vertikal; runtuh jadi 0 saat layar pendek */
    border-radius: 28px;
    border: 1px solid rgba(16, 24, 40, 0.08);
    box-shadow: 0 24px 48px -24px rgba(16, 24, 40, 0.16);
  }
`;
