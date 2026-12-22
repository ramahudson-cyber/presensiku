package com.presensiku.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Wajib SEBELUM super.onCreate: Capacitor 8 membangun bridge di dalam
        // onCreate induk, jadi plugin yang didaftarkan sesudahnya diabaikan
        // ("plugin is not implemented on android").
        registerPlugin(ImeiPlugin.class);
        registerPlugin(ApkDownloadPlugin.class);
        registerPlugin(MockLocationPlugin.class);
        registerPlugin(PlayIntegrityPlugin.class);
        registerPlugin(LocationSettingsPlugin.class);
        registerPlugin(TimeGuardPlugin.class);
        // Latar tema transparan (lihat styles.xml: popup seleksi mewarisinya);
        // jendela utama tetap putih.
        getWindow().setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(android.graphics.Color.WHITE));
        super.onCreate(savedInstanceState);
    }
}
