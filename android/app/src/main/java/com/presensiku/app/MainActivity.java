package com.presensiku.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        registerPlugin(ImeiPlugin.class);
        registerPlugin(ApkDownloadPlugin.class);
        registerPlugin(MockLocationPlugin.class);
        registerPlugin(PlayIntegrityPlugin.class);
        registerPlugin(LocationSettingsPlugin.class);
        registerPlugin(TimeGuardPlugin.class);
    }
}
