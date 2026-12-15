import { useId } from "react";

/**
 * Wordmark e-Hadir murni SVG (tanpa gambar eksternal dan tanpa <text>).
 * Huruf digambar sebagai path geometris tebal; titik huruf i diganti centang.
 * variant="light" untuk latar terang, variant="dark" untuk latar gelap.
 */
export default function LogoEHadir({ className = "", variant = "light" }) {
  const maskId = useId().replace(/:/g, "");
  const wordColor = variant === "dark" ? "#FFFFFF" : "#0F172A";
  const accentColor = variant === "dark" ? "#3B82F6" : "#2563EB";

  return (
    <svg
      className={className}
      viewBox="0 0 356 92"
      role="img"
      aria-label="e-Hadir"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <mask id={maskId}>
          <rect width="356" height="92" fill="#fff" />
          {/* Celah halus pada sisi kiri palang H. */}
          <rect x="115" y="39" width="3" height="16" fill="#000" />
        </mask>
      </defs>

      {/* e- */}
      <g fill={accentColor} stroke={accentColor} strokeWidth="2.2" strokeLinejoin="round">
        <path d="M28.9 28.1Q40.5 28.1 47.3 34.4Q54.1 40.8 54.1 53.1V60.9H19.4Q19.6 66.3 22.9 69.5Q26.2 72.7 32.3 72.7Q37.5 72.7 41.9 71.7Q46.2 70.7 50.8 68.5V81Q46.7 83.1 42.2 84Q37.6 85 30.9 85Q22.6 85 16.2 82Q9.7 79 6.1 72.8Q2.4 66.5 2.4 56.9Q2.4 47.2 5.7 40.8Q9 34.4 15 31.2Q20.9 28.1 28.9 28.1ZM29.2 39.8Q25.3 39.8 22.8 42.2Q20.2 44.7 19.7 50H38.6Q38.5 45.7 36.2 42.8Q33.9 39.8 29.2 39.8Z" />
        <rect x="60" y="52" width="22" height="11" rx="5.5" />
      </g>

      {/* Hadir (batang i tanpa titik standar) */}
      <g
        fill={wordColor}
        stroke={wordColor}
        strokeWidth="2.2"
        strokeLinejoin="round"
        mask={`url(#${maskId})`}
      >
        <path d="M153.4 84H136.4V54H110.8V84H93.7V12.6H110.8V39.9H136.4V12.6H153.4Z" />
        <path d="M191.1 28Q201.8 28 207.7 33Q213.6 38 213.6 47.6V84H201.9L198.6 76.6H198.2Q194.7 81.1 190.8 83Q186.9 85 180.1 85Q172.8 85 168 80.7Q163.2 76.4 163.2 67.4Q163.2 58.7 169.4 54.5Q175.5 50.2 187.4 49.7L196.8 49.4V47.8Q196.8 43.8 194.8 42Q192.7 40.2 189.1 40.2Q185.5 40.2 181.6 41.3Q177.7 42.5 173.7 44.2L168.6 33Q173.1 30.6 178.8 29.3Q184.5 28 191.1 28ZM191.7 59.2Q185.4 59.4 182.9 61.5Q180.4 63.5 180.4 67Q180.4 70.1 182.2 71.5Q184 72.9 186.8 72.9Q191 72.9 193.9 70.3Q196.8 67.8 196.8 63.4V59Z" />
        <path d="M242.6 85Q233.7 85 228.1 77.8Q222.5 70.6 222.5 56.6Q222.5 42.5 228.2 35.3Q233.9 28.1 243.1 28.1Q248.9 28.1 252.5 30.4Q256.1 32.7 258.3 36.1H258.7Q258.4 34.3 258 30.9Q257.7 27.6 257.7 24.3V8H274.6V84H261.8L258.4 76.9H257.7Q255.6 80.3 252 82.7Q248.4 85 242.6 85ZM249 71.6Q254.4 71.6 256.6 68.3Q258.9 65 259 58.3V56.8Q259 49.5 256.9 45.6Q254.7 41.7 248.8 41.7Q244.5 41.7 242 45.5Q239.5 49.3 239.5 56.9Q239.5 64.4 242.1 68Q244.6 71.6 249 71.6Z" />
        <path d="M303.5 29.1V84H286.7V29.1Z" />
        <path d="M347.4 28.1Q348.7 28.1 350.3 28.2Q351.9 28.4 352.8 28.6L351.4 44.4Q350.5 44.2 349.1 44Q347.7 43.9 346 43.9Q342.8 43.9 339.6 44.9Q336.5 45.9 334.5 48.6Q332.4 51.4 332.4 56.5V84H315.5V29.1H328.2L330.8 38.1H331.5Q333.9 34 338.1 31Q342.3 28.1 347.4 28.1Z" />
      </g>

      {/* Centang pengganti titik i, miring ke kanan atas. */}
      <path
        d="M286 22 L294 31 L309 13"
        fill="none"
        stroke={accentColor}
        strokeWidth="9.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
