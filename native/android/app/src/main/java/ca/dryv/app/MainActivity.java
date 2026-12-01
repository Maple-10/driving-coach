package ca.dryv.app;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

// The Dryv web app, plus Dryv's own two-camera recorder.
public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(DualCameraPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
