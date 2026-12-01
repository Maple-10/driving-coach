package ca.dryv.app;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.ImageFormat;
import android.graphics.Matrix;
import android.graphics.Rect;
import android.graphics.YuvImage;
import android.hardware.camera2.CameraAccessException;
import android.hardware.camera2.CameraCaptureSession;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraDevice;
import android.hardware.camera2.CameraManager;
import android.hardware.camera2.CaptureRequest;
import android.hardware.camera2.params.StreamConfigurationMap;
import android.media.Image;
import android.media.ImageReader;
import android.media.MediaRecorder;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Range;
import android.util.Size;
import android.view.Surface;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.nio.ByteBuffer;
import java.util.Collections;
import java.util.Set;

/**
 * Two cameras at once with Camera2. While the "check your view" screen is up,
 * each camera sends small pictures (five a second). While recording, each camera
 * feeds its own MediaRecorder (H.264 .mp4), and a third MediaRecorder keeps the
 * sound (.m4a) for the turn-signal check. Everything runs on one background thread.
 */
class DualRecorder {
    interface PreviewSink { void frame(String cam, byte[] jpeg); }
    interface OpenDone { void done(boolean driver, String reason, String error); }
    interface StartDone { void done(String error); }
    static class Files { String road, driver, audio; double driverOffsetSec; }
    interface StopDone { void done(Files files); }

    private static final int FPS = 24;

    private final Context ctx;
    private final boolean withAudio;
    private final PreviewSink sink;
    private final CameraManager mgr;
    private final HandlerThread thread = new HandlerThread("dryv-camera");
    private final Handler bg;
    private final Handler main = new Handler(Looper.getMainLooper());

    private final Cam road = new Cam("road");
    private final Cam driver = new Cam("driver");
    private MediaRecorder audioRec;
    private File audioFile;
    private boolean closed = false;

    private class Cam {
        final String name;
        String id;
        int sensorDeg;
        boolean front;
        CameraDevice device;
        CameraCaptureSession session;
        ImageReader reader;
        MediaRecorder rec;
        File file;
        long startedNs;
        long lastPreviewMs;
        int rotation;
        Cam(String name) { this.name = name; }
    }

    DualRecorder(Context ctx, boolean withAudio, PreviewSink sink) {
        this.ctx = ctx;
        this.withAudio = withAudio;
        this.sink = sink;
        this.mgr = (CameraManager) ctx.getSystemService(Context.CAMERA_SERVICE);
        thread.start();
        bg = new Handler(thread.getLooper());
    }

    // ---- open -------------------------------------------------------------------

    void open(int displayDeg, OpenDone done) {
        bg.post(() -> {
            try {
                String reason = pickCameras();
                if (road.id == null) { reply(() -> done.done(false, null, "No back camera on this phone")); return; }
                road.rotation = rotationFor(road, displayDeg);
                if (driver.id != null) driver.rotation = rotationFor(driver, displayDeg);
                openDevice(road, () -> {
                    if (driver.id == null) { startPreview(); reply(() -> done.done(false, reason, null)); return; }
                    openDevice(driver, () -> { startPreview(); reply(() -> done.done(driver.device != null, driver.device != null ? null : "front camera unavailable", null)); },
                        () -> { driver.id = null; startPreview(); reply(() -> done.done(false, "front camera unavailable", null)); });
                }, () -> reply(() -> done.done(false, null, "Could not open the back camera")));
            } catch (Exception e) {
                reply(() -> done.done(false, null, "Could not open the cameras: " + e.getMessage()));
            }
        });
    }

    // A back and a front camera this phone can run together, or just the back one.
    private String pickCameras() throws CameraAccessException {
        String anyBack = null;
        for (String id : mgr.getCameraIdList()) {
            Integer f = mgr.getCameraCharacteristics(id).get(CameraCharacteristics.LENS_FACING);
            if (f != null && f == CameraCharacteristics.LENS_FACING_BACK && anyBack == null) anyBack = id;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            for (Set<String> combo : mgr.getConcurrentCameraIds()) {
                String b = null, fr = null;
                for (String id : combo) {
                    Integer f = mgr.getCameraCharacteristics(id).get(CameraCharacteristics.LENS_FACING);
                    if (f == null) continue;
                    if (f == CameraCharacteristics.LENS_FACING_BACK && b == null) b = id;
                    if (f == CameraCharacteristics.LENS_FACING_FRONT && fr == null) fr = id;
                }
                if (b != null && fr != null) {
                    setCam(road, b);
                    setCam(driver, fr);
                    return null;
                }
            }
        }
        if (anyBack != null) setCam(road, anyBack);
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.R ? "this phone records one camera at a time" : "needs Android 11 or newer for two cameras";
    }

    private void setCam(Cam c, String id) throws CameraAccessException {
        CameraCharacteristics ch = mgr.getCameraCharacteristics(id);
        c.id = id;
        Integer s = ch.get(CameraCharacteristics.SENSOR_ORIENTATION);
        c.sensorDeg = s == null ? 90 : s;
        Integer f = ch.get(CameraCharacteristics.LENS_FACING);
        c.front = f != null && f == CameraCharacteristics.LENS_FACING_FRONT;
    }

    // How much to turn the video so it is upright for the way the phone is held.
    private static int rotationFor(Cam c, int displayDeg) {
        return c.front ? (c.sensorDeg + displayDeg) % 360 : (c.sensorDeg - displayDeg + 360) % 360;
    }

    @SuppressLint("MissingPermission")   // the plugin checks the camera permission first
    private void openDevice(Cam c, Runnable ok, Runnable fail) {
        try {
            mgr.openCamera(c.id, new CameraDevice.StateCallback() {
                @Override public void onOpened(CameraDevice d) { c.device = d; if (closed) { d.close(); return; } ok.run(); }
                @Override public void onDisconnected(CameraDevice d) { d.close(); c.device = null; }
                @Override public void onError(CameraDevice d, int error) { d.close(); boolean first = c.device == null; c.device = null; if (first) fail.run(); }
            }, bg);
        } catch (Exception e) {
            fail.run();
        }
    }

    // ---- preview ------------------------------------------------------------------

    private void startPreview() {
        for (Cam c : new Cam[] { road, driver }) {
            if (c.device == null) continue;
            try {
                Size s = smallest(c, ImageFormat.YUV_420_888, 320, 240);
                c.reader = ImageReader.newInstance(s.getWidth(), s.getHeight(), ImageFormat.YUV_420_888, 2);
                c.reader.setOnImageAvailableListener(r -> onPreviewImage(c, r), bg);
                Surface target = c.reader.getSurface();
                c.device.createCaptureSession(Collections.singletonList(target), new CameraCaptureSession.StateCallback() {
                    @Override public void onConfigured(CameraCaptureSession session) {
                        c.session = session;
                        try {
                            CaptureRequest.Builder b = c.device.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW);
                            b.addTarget(target);
                            session.setRepeatingRequest(b.build(), null, bg);
                        } catch (Exception ignored) { }
                    }
                    @Override public void onConfigureFailed(CameraCaptureSession session) { }
                }, bg);
            } catch (Exception ignored) { }
        }
    }

    private void onPreviewImage(Cam c, ImageReader r) {
        Image img = r.acquireLatestImage();
        if (img == null) return;
        try {
            long now = SystemClock.elapsedRealtime();
            if (now - c.lastPreviewMs < 200) return;
            c.lastPreviewMs = now;
            int w = img.getWidth(), h = img.getHeight();
            YuvImage yuv = new YuvImage(toNv21(img), ImageFormat.NV21, w, h, null);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            yuv.compressToJpeg(new Rect(0, 0, w, h), 70, out);
            byte[] jpeg = out.toByteArray();
            if (c.rotation != 0) {
                Bitmap bmp = BitmapFactory.decodeByteArray(jpeg, 0, jpeg.length);
                Matrix m = new Matrix();
                m.postRotate(c.rotation);
                Bitmap turned = Bitmap.createBitmap(bmp, 0, 0, bmp.getWidth(), bmp.getHeight(), m, true);
                out.reset();
                turned.compress(Bitmap.CompressFormat.JPEG, 70, out);
                jpeg = out.toByteArray();
                bmp.recycle();
                turned.recycle();
            }
            byte[] done = jpeg;
            sink.frame(c.name, done);
        } catch (Exception ignored) {
        } finally {
            img.close();
        }
    }

    static byte[] toNv21(Image img) {
        int w = img.getWidth(), h = img.getHeight();
        byte[] out = new byte[w * h * 3 / 2];
        Image.Plane[] p = img.getPlanes();
        ByteBuffer y = p[0].getBuffer();
        int yRow = p[0].getRowStride(), pos = 0;
        for (int r = 0; r < h; r++) { y.position(r * yRow); y.get(out, pos, w); pos += w; }
        ByteBuffer u = p[1].getBuffer(), v = p[2].getBuffer();
        int uRow = p[1].getRowStride(), uPix = p[1].getPixelStride(), vRow = p[2].getRowStride(), vPix = p[2].getPixelStride();
        for (int r = 0; r < h / 2; r++) {
            for (int c = 0; c < w / 2; c++) {
                out[pos++] = v.get(r * vRow + c * vPix);
                out[pos++] = u.get(r * uRow + c * uPix);
            }
        }
        return out;
    }

    // ---- recording ----------------------------------------------------------------

    void startRecording(File dir, int displayDeg, StartDone done) {
        bg.post(() -> {
            try {
                for (Cam c : new Cam[] { road, driver }) {
                    if (c.device == null) continue;
                    c.rotation = rotationFor(c, displayDeg);
                    if (c.session != null) { c.session.close(); c.session = null; }
                    if (c.reader != null) { c.reader.close(); c.reader = null; }
                    c.file = new File(dir, c.name + ".mp4");
                    boolean isRoad = c == road;
                    Size s = isRoad ? videoSize(c, 1280, 720) : videoSize(c, 640, 480);
                    c.rec = newRecorder();
                    c.rec.setVideoSource(MediaRecorder.VideoSource.SURFACE);
                    c.rec.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
                    c.rec.setOutputFile(c.file.getAbsolutePath());
                    c.rec.setVideoEncoder(MediaRecorder.VideoEncoder.H264);
                    c.rec.setVideoEncodingBitRate(isRoad ? 2_000_000 : 600_000);
                    c.rec.setVideoFrameRate(FPS);
                    c.rec.setVideoSize(s.getWidth(), s.getHeight());
                    c.rec.setOrientationHint(c.rotation);
                    c.rec.prepare();
                }
                if (withAudio) {
                    try {
                        audioFile = new File(dir, "sound.m4a");
                        audioRec = newRecorder();
                        audioRec.setAudioSource(MediaRecorder.AudioSource.CAMCORDER);
                        audioRec.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
                        audioRec.setOutputFile(audioFile.getAbsolutePath());
                        audioRec.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
                        audioRec.setAudioChannels(1);
                        audioRec.setAudioSamplingRate(44100);
                        audioRec.setAudioEncodingBitRate(64000);
                        audioRec.prepare();
                    } catch (Exception e) { releaseAudio(); }
                }
                final int[] waiting = { (road.device != null ? 1 : 0) + (driver.device != null ? 1 : 0) };
                final boolean[] failed = { false };
                for (Cam c : new Cam[] { road, driver }) {
                    if (c.device == null) continue;
                    Surface target = c.rec.getSurface();
                    c.device.createCaptureSession(Collections.singletonList(target), new CameraCaptureSession.StateCallback() {
                        @Override public void onConfigured(CameraCaptureSession session) {
                            c.session = session;
                            try {
                                CaptureRequest.Builder b = c.device.createCaptureRequest(CameraDevice.TEMPLATE_RECORD);
                                b.addTarget(target);
                                Range<Integer> fps = fpsRange(c);
                                if (fps != null) b.set(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, fps);
                                session.setRepeatingRequest(b.build(), null, bg);
                            } catch (Exception e) { failed[0] = c == road || failed[0]; dropCam(c); }
                            if (--waiting[0] == 0) beginAll(failed[0], done);
                        }
                        @Override public void onConfigureFailed(CameraCaptureSession session) {
                            failed[0] = c == road || failed[0];
                            dropCam(c);
                            if (--waiting[0] == 0) beginAll(failed[0], done);
                        }
                    }, bg);
                }
            } catch (Exception e) {
                reply(() -> done.done("Could not start recording: " + e.getMessage()));
            }
        });
    }

    // Start every recorder back to back, so the files line up; the small gap
    // between them is measured and passed on to the web app.
    private void beginAll(boolean roadFailed, StartDone done) {
        if (roadFailed || road.rec == null) { reply(() -> done.done("The road camera could not record")); return; }
        try {
            road.rec.start(); road.startedNs = SystemClock.elapsedRealtimeNanos();
            if (driver.rec != null) {
                try { driver.rec.start(); driver.startedNs = SystemClock.elapsedRealtimeNanos(); } catch (Exception e) { dropCam(driver); }
            }
            if (audioRec != null) {
                try { audioRec.start(); } catch (Exception e) { releaseAudio(); }
            }
            reply(() -> done.done(null));
        } catch (Exception e) {
            reply(() -> done.done("Could not start recording: " + e.getMessage()));
        }
    }

    void stopRecording(StopDone done) {
        bg.post(() -> {
            Files f = new Files();
            f.road = finish(road);
            f.driver = finish(driver);
            if (f.driver != null) f.driverOffsetSec = (driver.startedNs - road.startedNs) / 1e9;
            if (audioRec != null) {
                try { audioRec.stop(); if (audioFile.length() > 0) f.audio = audioFile.getAbsolutePath(); } catch (Exception e) { audioFile.delete(); }
                releaseAudio();
            }
            reply(() -> done.done(f));
        });
    }

    private String finish(Cam c) {
        if (c.rec == null) return null;
        String path = null;
        try { if (c.session != null) c.session.stopRepeating(); } catch (Exception ignored) { }
        try { c.rec.stop(); if (c.file.length() > 0) path = c.file.getAbsolutePath(); }
        catch (Exception e) { c.file.delete(); }   // nothing was recorded
        c.rec.release();
        c.rec = null;
        if (c.session != null) { c.session.close(); c.session = null; }
        return path;
    }

    private void dropCam(Cam c) {
        if (c.session != null) { try { c.session.close(); } catch (Exception ignored) { } c.session = null; }
        if (c.rec != null) { c.rec.release(); c.rec = null; }
        if (c.file != null) c.file.delete();
    }

    private void releaseAudio() {
        if (audioRec != null) { audioRec.release(); audioRec = null; }
    }

    void close() {
        bg.post(() -> {
            closed = true;
            for (Cam c : new Cam[] { road, driver }) {
                if (c.session != null) { try { c.session.close(); } catch (Exception ignored) { } c.session = null; }
                if (c.rec != null) { try { c.rec.stop(); } catch (Exception ignored) { } c.rec.release(); c.rec = null; }
                if (c.reader != null) { c.reader.close(); c.reader = null; }
                if (c.device != null) { c.device.close(); c.device = null; }
            }
            if (audioRec != null) { try { audioRec.stop(); } catch (Exception ignored) { } releaseAudio(); }
            thread.quitSafely();
        });
    }

    // ---- helpers ------------------------------------------------------------------

    private MediaRecorder newRecorder() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? new MediaRecorder(ctx) : new MediaRecorder();
    }

    private void reply(Runnable r) { main.post(r); }

    private StreamConfigurationMap map(Cam c) throws CameraAccessException {
        return mgr.getCameraCharacteristics(c.id).get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);
    }

    private Size smallest(Cam c, int format, int minW, int minH) throws CameraAccessException {
        Size best = null;
        for (Size s : map(c).getOutputSizes(format)) {
            if (s.getWidth() < minW || s.getHeight() < minH) continue;
            if (best == null || (long) s.getWidth() * s.getHeight() < (long) best.getWidth() * best.getHeight()) best = s;
        }
        return best != null ? best : new Size(minW, minH);
    }

    // The wanted size if the camera has it, else the smallest bigger one (never above 1080p).
    private Size videoSize(Cam c, int w, int h) throws CameraAccessException {
        Size best = null;
        for (Size s : map(c).getOutputSizes(MediaRecorder.class)) {
            if (s.getWidth() == w && s.getHeight() == h) return s;
            if (s.getWidth() < w || s.getHeight() < h || s.getWidth() > 1920) continue;
            if (best == null || (long) s.getWidth() * s.getHeight() < (long) best.getWidth() * best.getHeight()) best = s;
        }
        return best != null ? best : new Size(w, h);
    }

    private Range<Integer> fpsRange(Cam c) throws CameraAccessException {
        Range<Integer>[] ranges = mgr.getCameraCharacteristics(c.id).get(CameraCharacteristics.CONTROL_AE_AVAILABLE_TARGET_FPS_RANGES);
        Range<Integer> best = null;
        if (ranges != null) for (Range<Integer> r : ranges) {
            if (!r.contains(FPS)) continue;
            if (best == null || r.getUpper() - r.getLower() < best.getUpper() - best.getLower()) best = r;
        }
        return best;
    }
}
