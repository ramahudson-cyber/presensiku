import { useCallback, useEffect, useRef, useState } from "react";

// Pull-to-Refresh untuk APK (Android WebView tidak punya native PTR).
// Di PWA/browser, native Chrome PTR yang bekerja — hook ini sengaja
// NONAKTIF di web agar tidak menyaingi/memblokir scroll natif.
//
// Scroll container dideteksi dari ancestor elemen yang disentuh (bukan
// window): di AdminLayout, konten di-scroll oleh div inner (overflow-x:
// hidden → overflow-y: auto implisit), sehingga window.scrollY selalu 0.
//
// Konstanta mengikuti pola terbukti EmployeeSchedule: threshold 55px,
// pull maksimum 80px, divisor 2.5.
const THRESHOLD = 55;
const MAX_PULL = 80;
const DIVISOR = 2.5;

// Cari scrollable ancestor dari titik sentuh; fallback scrollingElement.
// HANYA elemen dengan computed overflow-y auto/scroll yang valid — elemen
// pembungkus biasa (overflow visible) juga punya scrollHeight > clientHeight
// tapi scrollTop-nya selalu 0 (tidak bisa di-scroll). Kalau sampai terpilih,
// hook mengira user selalu di puncak halaman: sentuhan diblokir (nyangkut)
// dan refresh terpicu di tengah konten.
function findScroller(target) {
  let el = target instanceof Element ? target : null;
  while (el && el !== document.body && el !== document.documentElement) {
    const overflowY = window.getComputedStyle(el).overflowY;
    if ((overflowY === "auto" || overflowY === "scroll") && el.scrollHeight > el.clientHeight + 1) {
      return el;
    }
    el = el.parentElement;
  }
  return document.scrollingElement || document.documentElement;
}

export default function usePullToRefresh(onRefresh, { enabled } = {}) {
  // Default: aktif di semua platform (APK & web/PWA di HP). Di desktop tanpa
  // layar sentuh hook ini no-op — listener-nya hanya touch events.
  const active = enabled ?? true;

  const [pullDistance, setPullDistance] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const startYRef = useRef(null);
  const startXRef = useRef(null);
  const gestureRef = useRef(null);
  const scrollerRef = useRef(null);
  const hapticRef = useRef(false);
  const refreshingRef = useRef(false);
  const pullDistanceRef = useRef(0);
  const onRefreshRef = useRef(onRefresh);

  useEffect(() => {
    onRefreshRef.current = onRefresh;
  }, [onRefresh]);

  useEffect(() => {
    refreshingRef.current = isRefreshing;
  }, [isRefreshing]);

  const setPull = useCallback((value) => {
    const rounded = Math.round(value);
    if (rounded === Math.round(pullDistanceRef.current)) return; // hemat re-render
    pullDistanceRef.current = rounded;
    setPullDistance(rounded);
  }, []);

  useEffect(() => {
    if (!active) return undefined;

    const shouldIgnore = (target) => {
      if (!(target instanceof Element)) return true;
      // Peta Leaflet (swipe/drag), input, dan elemen opt-out [data-no-ptr]
      return Boolean(
        target.closest(".leaflet-container")
        || target.closest("input, textarea, select, [contenteditable='true']")
        || target.closest("[data-no-ptr]")
      );
    };

    const onTouchStart = (e) => {
      if (refreshingRef.current) return;
      if (e.touches.length !== 1) return;
      if (shouldIgnore(e.target)) return;
      scrollerRef.current = findScroller(e.target);
      if ((scrollerRef.current?.scrollTop ?? 0) > 0) {
        scrollerRef.current = null; // bukan di puncak — bukan gesture pull
        return;
      }
      startYRef.current = e.touches[0].clientY;
      startXRef.current = e.touches[0].clientX;
      gestureRef.current = null; // arah belum ditentukan
      hapticRef.current = false;
    };

    const onTouchMove = (e) => {
      if (startYRef.current === null || refreshingRef.current) return;
      const scroller = scrollerRef.current;
      const deltaY = e.touches[0].clientY - startYRef.current;
      const deltaX = e.touches[0].clientX - startXRef.current;

      // Tentukan arah sekali per gesture. Geser mendatar (rail chip, carousel)
      // harus bebas: mencegah scroll natif di sini membuatnya terasa berat.
      if (gestureRef.current === null) {
        if (Math.abs(deltaX) < 8 && Math.abs(deltaY) < 8) return; // belum jelas
        gestureRef.current = Math.abs(deltaX) > Math.abs(deltaY) ? "x" : "y";
      }
      if (gestureRef.current === "x") {
        setPull(0);
        return;
      }

      if (deltaY <= 0) {
        // Jari bergerak ke atas — serahkan ke scroll natif
        setPull(0);
        return;
      }

      // Belum di puncak scroller (user sudah scroll sedikit)? bukan pull.
      if ((scroller?.scrollTop ?? 0) > 0) {
        setPull(0);
        startYRef.current = null;
        return;
      }

      if (e.cancelable) e.preventDefault(); // tahan scroll natif selama menarik

      setPull(Math.min(deltaY / DIVISOR, MAX_PULL));

      if (pullDistanceRef.current >= THRESHOLD && !hapticRef.current) {
        hapticRef.current = true;
        try { navigator.vibrate?.(10); } catch { /* vibrate opsional */ }
      }
    };

    const onTouchEnd = () => {
      startYRef.current = null;
      startXRef.current = null;
      gestureRef.current = null;
      if (refreshingRef.current) return;

      if (pullDistanceRef.current >= THRESHOLD && typeof onRefreshRef.current === "function") {
        setPull(THRESHOLD);
        setIsRefreshing(true);
        Promise.resolve()
          .then(() => onRefreshRef.current())
          .catch(() => {})
          .finally(() => {
            setIsRefreshing(false);
            setPull(0);
          });
        return;
      }
      setPull(0);
    };

    document.addEventListener("touchstart", onTouchStart, { passive: true });
    document.addEventListener("touchmove", onTouchMove, { passive: false });
    document.addEventListener("touchend", onTouchEnd, { passive: true });
    document.addEventListener("touchcancel", onTouchEnd, { passive: true });

    return () => {
      document.removeEventListener("touchstart", onTouchStart);
      document.removeEventListener("touchmove", onTouchMove);
      document.removeEventListener("touchend", onTouchEnd);
      document.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [active, setPull]);

  return { pullDistance, isRefreshing };
}
