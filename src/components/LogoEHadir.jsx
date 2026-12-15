export function LogoEHadir({ variant = "light", className = "h-10 w-auto" }) {
  const isDark = variant === "dark";
  const accentColor = isDark ? "#FFFFFF" : "#2563EB";
  const mainTextColor = isDark ? "#FFFFFF" : "#0F172A";

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 405 115"
      fill="none"
      className={className}
      role="img"
      aria-label="e-Hadir"
    >
      <path
        d="M44 43C24 43 10 56 10 74.5C10 93.5 24 106 45 106H63C67.4 106 71 102.4 71 98C71 93.6 67.4 90 63 90H45C33.5 90 27 84.5 26.2 77H66C70.4 77 74 73.4 74 69C74 53.5 61.5 43 44 43ZM26.5 65C28.2 58.2 34.5 54 44 54C52.5 54 57.5 58 58.5 65H26.5Z"
        fill={accentColor}
      />
      <rect x="84" y="66" width="23" height="14" rx="7" fill={accentColor} />
      <path
        d="M120 32C120 27.6 123.6 24 128 24C132.4 24 136 27.6 136 32V51C136 55.4 132.4 59 128 59C123.6 59 120 55.4 120 51V32Z"
        fill={mainTextColor}
      />
      <path
        d="M170 32C170 27.6 173.6 24 178 24C182.4 24 186 27.6 186 32V98C186 102.4 182.4 106 178 106C173.6 106 170 102.4 170 98V74H136V98C136 102.4 132.4 106 128 106C123.6 106 120 102.4 120 98V72C120 64.3 126.3 58 134 58H170V32Z"
        fill={mainTextColor}
      />
      <path
        d="M228 43C208.5 43 195 56.5 195 74.5C195 92.5 208.5 106 227 106C231.4 106 235 102.4 235 98C235 93.6 231.4 90 227 90C217 90 211 83.5 211 74.5C211 65.5 217 59 227.5 59C238 59 244 65.5 244 74.5V98C244 102.4 247.6 106 252 106C256.4 106 260 102.4 260 98V74.5C260 56.5 247 43 228 43Z"
        fill={mainTextColor}
      />
      <path
        d="M318 24C313.6 24 310 27.6 310 32V50C305 45.5 298.5 43 290.5 43C273 43 260 56.5 260 74.5C260 92.5 273 106 291.5 106C310 106 326 93 326 74.5V32C326 27.6 322.4 24 318 24ZM293 90C283 90 276 83.5 276 74.5C276 65.5 283 59 293 59C303 59 310 65.5 310 74.5C310 83.5 303 90 293 90Z"
        fill={mainTextColor}
      />
      <rect x="336" y="45" width="16" height="61" rx="8" fill={mainTextColor} />
      <path
        d="M331 26.5L339.5 35L356 16.5"
        stroke={accentColor}
        strokeWidth="6.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M362 67C362 53.7 372.7 43 386 43H391C395.4 43 399 46.6 399 51C399 55.4 395.4 59 391 59H386C381.6 59 378 62.6 378 67V98C378 102.4 374.4 106 370 106C365.6 106 362 102.4 362 98V67Z"
        fill={mainTextColor}
      />
    </svg>
  );
}

export default LogoEHadir;
