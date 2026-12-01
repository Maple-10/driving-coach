package ca.dryv.app;

import android.Manifest;
import android.util.Base64;
import android.view.Surface;
import android.view.WindowManager;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.File;
import java.util.UUID;

/**
 * Records the road (back camera), the driver (front camera) and the sound at the
 * same time for the Dryv web app. Two cameras at once need Android 11 or newer
 * and a phone that allows it; otherwise only the road camera records and the web
 * app says so. Videos are kept in the app's private storage and never leave the phone.
 */
@CapacitorPlugin(
    name = "DualCamera",
    permissions = {
        @Permission(alias = "camera", strings = { Manifest.permission.CAMERA }),
        @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO })
    }
)
public class DualCameraPlugin extends Plugin {
    private DualRecorder recorder;

    @PluginMethod
    public void open(PluginCall call) {
        if (getPermissionState("camera") != PermissionState.GRANTED || getPermissionState("microphone") == PermissionState.PROMPT
            || getPermissionState("microphone") == PermissionState.PROMPT_WITH_RATIONALE) {
            requestPermissionForAliases(new String[] { "camera", "microphone" }, call, "afterPermissions");
            return;
        }
        openNow(call);
    }

    @PermissionCallback
    private void afterPermissions(PluginCall call) {
        if (getPermissionState("camera") != PermissionState.GRANTED) {
            call.reject("Camera access is off for Dryv. Turn it on in Settings > Apps > Dryv > Permissions.", "denied");
            return;
        }
        openNow(call);
    }

    private void openNow(PluginCall call) {
        if (recorder != null) recorder.close();
        boolean audio = getPermissionState("microphone") == PermissionState.GRANTED;
        recorder = new DualRecorder(getContext(), audio, (cam, jpeg) -> {
            JSObject data = new JSObject();
            data.put(cam, "data:image/jpeg;base64," + Base64.encodeToString(jpeg, Base64.NO_WRAP));
            notifyListeners("preview", data);
        });
        recorder.open(displayDegrees(), (driver, reason, error) -> {
            if (error != null) { call.reject(error, "open-failed"); return; }
            JSObject out = new JSObject();
            out.put("driver", driver);
            if (reason != null) out.put("reason", reason);
            call.resolve(out);
        });
    }

    @PluginMethod
    public void startRecording(PluginCall call) {
        if (recorder == null) { call.reject("Cameras are not open", "not-open"); return; }
        File dir = new File(rootFolder(), UUID.randomUUID().toString());
        if (!dir.mkdirs()) { call.reject("Could not make a place to save the drive", "storage"); return; }
        keepScreenOn(true);
        recorder.startRecording(dir, displayDegrees(), (error) -> {
            if (error != null) { keepScreenOn(false); call.reject(error, "record-failed"); }
            else call.resolve();
        });
    }

    @PluginMethod
    public void stopRecording(PluginCall call) {
        if (recorder == null) { call.reject("Not recording", "not-recording"); return; }
        recorder.stopRecording((files) -> {
            keepScreenOn(false);
            if (files.road == null) { call.reject("The road video could not be saved", "no-video"); return; }
            JSObject out = new JSObject();
            out.put("road", files.road);
            if (files.driver != null) out.put("driver", files.driver);
            if (files.audio != null) out.put("audio", files.audio);
            out.put("driverOffsetSec", files.driverOffsetSec);
            call.resolve(out);
        });
    }

    @PluginMethod
    public void close(PluginCall call) {
        if (recorder != null) recorder.close();
        recorder = null;
        call.resolve();
    }

    @PluginMethod
    public void deleteFiles(PluginCall call) {
        JSArray paths = call.getArray("paths", new JSArray());
        String root = rootFolder().getAbsolutePath();
        try {
            for (Object p : paths.toList()) {
                File f = new File(String.valueOf(p));
                if (!f.getCanonicalPath().startsWith(root)) continue;   // only ever delete Dryv's own drive files
                f.delete();
                File parent = f.getParentFile();
                String[] left = parent != null ? parent.list() : null;
                if (left != null && left.length == 0) parent.delete();
            }
        } catch (Exception ignored) { }
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        if (recorder != null) recorder.close();
        recorder = null;
    }

    private File rootFolder() {
        File f = new File(getContext().getFilesDir(), "drives");
        f.mkdirs();
        return f;
    }

    private int displayDegrees() {
        int r = getActivity().getWindowManager().getDefaultDisplay().getRotation();
        switch (r) {
            case Surface.ROTATION_90: return 90;
            case Surface.ROTATION_180: return 180;
            case Surface.ROTATION_270: return 270;
            default: return 0;
        }
    }

    private void keepScreenOn(boolean on) {
        getActivity().runOnUiThread(() -> {
            if (on) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        });
    }
}
