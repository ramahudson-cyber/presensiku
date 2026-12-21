import { useEffect, useState } from "react";

// Breakpoint sama dengan preview 2-layer: di bawah 901px alur HP lama tetap dipakai.
const DESKTOP_QUERY = "(min-width: 901px)";

export default function useIsDesktop() {
  const [desktop, setDesktop] = useState(() => window.matchMedia(DESKTOP_QUERY).matches);

  useEffect(() => {
    const mql = window.matchMedia(DESKTOP_QUERY);
    const onChange = (e) => setDesktop(e.matches);
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, []);

  return desktop;
}
