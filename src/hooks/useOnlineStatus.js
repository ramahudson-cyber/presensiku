import { useEffect, useState } from "react";

// Status koneksi perangkat. navigator.onLine hanya menandakan "ada jaringan",
// bukan "internet benar-benar bisa dihubungi" — jadi nilainya dipakai sebagai
// petunjuk awal, bukan kebenaran mutlak. Penentu akhir tetap hasil request.
export default function useOnlineStatus() {
  const [online, setOnline] = useState(() =>
    typeof navigator === "undefined" ? true : navigator.onLine !== false
  );

  useEffect(() => {
    const onUp = () => setOnline(true);
    const onDown = () => setOnline(false);
    window.addEventListener("online", onUp);
    window.addEventListener("offline", onDown);
    return () => {
      window.removeEventListener("online", onUp);
      window.removeEventListener("offline", onDown);
    };
  }, []);

  return online;
}
