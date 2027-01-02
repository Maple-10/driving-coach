// Records the road (back camera), the driver (front camera) and the sound at the
// same time, for the Dryv web app running inside this phone app. Uses
// AVCaptureMultiCamSession (iPhone XS/XR and newer). On older iPhones only the
// road camera records, and the web app says so.
//
// Both videos and the sound share one capture clock and start at the same
// moment (the first frame after "start"), so they line up with no offset.
// Files are kept in the app's private storage and left out of iCloud backups:
// videos never leave the phone.

import AVFoundation
import Capacitor
import CoreImage
import ImageIO
import UIKit

@objc(DualCameraPlugin)
public class DualCameraPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "DualCameraPlugin"
    public let jsName = "DualCamera"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "open", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startRecording", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopRecording", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "close", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "deleteFiles", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "info", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "recover", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "keepAwake", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startLocation", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopLocation", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "shareText", returnType: CAPPluginReturnPromise),
    ]

    private var recorder: DualRecorder?
    private var location: DriveLocation?

    @objc func open(_ call: CAPPluginCall) {
        DualRecorder.askAccess { video, audio in
            guard video else {
                call.reject("Camera access is off for Dryv. Turn it on in Settings > Dryv > Camera.", "denied")
                return
            }
            self.recorder?.close()
            let rec = DualRecorder(withAudio: audio)
            rec.onPreview = { [weak self] cam, jpeg in
                self?.notifyListeners("preview", data: [cam: "data:image/jpeg;base64," + jpeg.base64EncodedString()])
            }
            self.recorder = rec
            rec.open { result in
                switch result {
                case .success(let driver):
                    var out: [String: Any] = ["driver": driver]
                    if !driver { out["reason"] = DualRecorder.multiCamSupported ? "front camera unavailable" : "this iPhone records one camera at a time" }
                    call.resolve(out)
                case .failure(let err):
                    call.reject(err.message, "open-failed")
                }
            }
        }
    }

    @objc func startRecording(_ call: CAPPluginCall) {
        guard let rec = recorder else { return call.reject("Cameras are not open", "not-open") }
        do {
            let dir = try DualRecorder.driveFolder()
            DispatchQueue.main.async { UIApplication.shared.isIdleTimerDisabled = true }
            rec.startRecording(into: dir) { ok in
                if ok { call.resolve(["folder": dir.lastPathComponent]) }
                else {
                    DispatchQueue.main.async { UIApplication.shared.isIdleTimerDisabled = false }
                    call.reject("The camera gave no picture, so nothing was recorded. Close Dryv, open it again and retry.", "no-picture")
                }
            }
        } catch {
            call.reject("Could not make a place to save the drive: \(error.localizedDescription)", "storage")
        }
    }

    @objc func stopRecording(_ call: CAPPluginCall) {
        guard let rec = recorder else { return call.reject("Not recording", "not-recording") }
        rec.stopRecording { parts, report in
            DispatchQueue.main.async { UIApplication.shared.isIdleTimerDisabled = false }
            guard !parts.isEmpty else { return call.reject("The road video could not be saved", "no-video") }
            call.resolve(["parts": parts, "capture": report])
        }
    }

    // What the web app needs to know after it (re)starts.
    @objc func info(_ call: CAPPluginCall) {
        var out: [String: Any] = [
            "root": (try? DualRecorder.rootFolder().path) ?? "",
            "freeMB": Int(min(DriveWriter.freeBytes(), 1 << 50) / 1_000_000),
            "testFlight": Bundle.main.appStoreReceiptURL?.lastPathComponent == "sandboxReceipt",
            "recording": false,
        ]
        guard let rec = recorder else { return call.resolve(out) }
        rec.status { folder, elapsed, driver in
            if let f = folder { out["recording"] = true; out["folder"] = f; out["elapsed"] = elapsed; out["driver"] = driver }
            call.resolve(out)
        }
    }

    // A drive the app never got to finish: whatever reached the phone's storage.
    @objc func recover(_ call: CAPPluginCall) {
        let name = call.getString("folder") ?? ""
        guard UUID(uuidString: name) != nil, let root = try? DualRecorder.rootFolder() else { return call.resolve(["parts": []]) }
        DispatchQueue.global(qos: .userInitiated).async {
            call.resolve(["parts": DriveWriter.readParts(root.appendingPathComponent(name, isDirectory: true))])
        }
    }

    // Keeps the screen on while a drive is being checked.
    @objc func keepAwake(_ call: CAPPluginCall) {
        let on = call.getBool("on") ?? false
        DispatchQueue.main.async { UIApplication.shared.isIdleTimerDisabled = on; call.resolve() }
    }

    @objc func startLocation(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.location?.stop()
            let l = DriveLocation()
            l.onFix = { [weak self] fix in self?.notifyListeners("location", data: fix) }
            self.location = l
            l.start()
            call.resolve()
        }
    }

    @objc func stopLocation(_ call: CAPPluginCall) {
        DispatchQueue.main.async { self.location?.stop(); self.location = nil; call.resolve() }
    }

    // The iPhone's share sheet with one small text file (a drive's numbers).
    @objc func shareText(_ call: CAPPluginCall) {
        let name = (call.getString("name") ?? "dryv.json").replacingOccurrences(of: "/", with: "-")
        guard let text = call.getString("text") else { return call.reject("Nothing to share") }
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(name)
        do { try text.write(to: url, atomically: true, encoding: .utf8) } catch { return call.reject(error.localizedDescription) }
        DispatchQueue.main.async {
            guard let vc = self.bridge?.viewController else { return call.reject("No screen") }
            let sheet = UIActivityViewController(activityItems: [url], applicationActivities: nil)
            // saving to Photos needs its own permission and makes no sense for numbers
            sheet.excludedActivityTypes = [.saveToCameraRoll, .assignToContact]
            sheet.popoverPresentationController?.sourceView = vc.view
            sheet.completionWithItemsHandler = { _, done, _, _ in call.resolve(["shared": done]) }
            vc.present(sheet, animated: true)
        }
    }

    @objc func close(_ call: CAPPluginCall) {
        recorder?.close()
        recorder = nil
        call.resolve()
    }

    @objc func deleteFiles(_ call: CAPPluginCall) {
        let paths = call.getArray("paths", String.self) ?? []
        let root = (try? DualRecorder.rootFolder().path) ?? "/nonexistent"
        for p in paths {
            // Only ever delete Dryv's own drive files: <root>/<drive id>/<file>. The
            // root is worked out again because iOS moves it when the app updates.
            let u = URL(fileURLWithPath: p), drive = u.deletingLastPathComponent().lastPathComponent
            guard UUID(uuidString: drive) != nil else { continue }
            let dir = URL(fileURLWithPath: root).appendingPathComponent(drive)
            try? FileManager.default.removeItem(at: dir.appendingPathComponent(u.lastPathComponent))
            let left = (try? FileManager.default.contentsOfDirectory(atPath: dir.path)) ?? []
            if left.allSatisfy({ $0 == "drive.json" }) { try? FileManager.default.removeItem(at: dir) }
        }
        call.resolve()
    }
}

struct RecorderError: Error { let message: String }

final class DualRecorder: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate, AVCaptureAudioDataOutputSampleBufferDelegate {
    static var multiCamSupported: Bool { AVCaptureMultiCamSession.isMultiCamSupported }

    var onPreview: ((String, Data) -> Void)?

    private let queue = DispatchQueue(label: "ca.dryv.capture")
    private let withAudio: Bool
    private var session: AVCaptureSession?
    private let roadOut = AVCaptureVideoDataOutput()
    private let driverOut = AVCaptureVideoDataOutput()
    private let audioOut = AVCaptureAudioDataOutput()
    private var hasDriver = false
    private var driverInput: AVCaptureDeviceInput?
    private let ci = CIContext(options: [.useSoftwareRenderer: false])
    private var lastPreview: [String: CFTimeInterval] = [:]

    // recording state, only touched on `queue`
    private var recording = false
    private var writer: DriveWriter?
    private var startedAt: CFTimeInterval?
    private var onStarted: ((Bool) -> Void)?

    // what happened during the drive, for the test report
    private var interruptions: [[String: Any]] = []
    private var dropped = ["road": 0, "driver": 0]
    private var hottest = 0
    private var fps: Int32 = 24
    private var observers: [NSObjectProtocol] = []
    private var pressure: NSKeyValueObservation?
    private var devices: [AVCaptureDevice] = []
    private var wantRunning = false

    init(withAudio: Bool) {
        self.withAudio = withAudio
        super.init()
    }

    deinit { observers.forEach { NotificationCenter.default.removeObserver($0) } }

    static func askAccess(_ done: @escaping (Bool, Bool) -> Void) {
        AVCaptureDevice.requestAccess(for: .video) { video in
            AVCaptureDevice.requestAccess(for: .audio) { audio in
                DispatchQueue.main.async { done(video, audio) }
            }
        }
    }

    static func rootFolder() throws -> URL {
        var url = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
            .appendingPathComponent("drives", isDirectory: true)
        try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try url.setResourceValues(values)
        return url
    }

    static func driveFolder() throws -> URL {
        let url = try rootFolder().appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }

    // MARK: open / close

    func open(_ done: @escaping (Result<Bool, RecorderError>) -> Void) {
        let orientation = DualRecorder.currentOrientation()
        queue.async {
            do {
                self.useSharedAudio()
                let driver = try self.configure(orientation: orientation)
                self.watch()
                self.wantRunning = true
                self.session?.startRunning()
                DispatchQueue.main.async { done(.success(driver)) }
            } catch let e as RecorderError {
                DispatchQueue.main.async { done(.failure(e)) }
            } catch {
                DispatchQueue.main.async { done(.failure(RecorderError(message: error.localizedDescription))) }
            }
        }
    }

    func close() {
        queue.async {
            self.wantRunning = false
            if let w = self.writer {   // closed in the middle of a drive: keep what was filmed
                self.recording = false
                self.writer = nil
                w.finish { _ in }
            }
            self.pressure = nil
            self.observers.forEach { NotificationCenter.default.removeObserver($0) }
            self.observers = []
            self.session?.stopRunning()
            self.session = nil
            if self.withAudio { try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation) }
        }
    }

    // Record the turn-signal click without cutting off directions or music, and
    // without their sound cutting off the recording.
    private var sharedAudio = false
    private func useSharedAudio() {
        guard withAudio else { return }
        let a = AVAudioSession.sharedInstance()
        do {
            try a.setCategory(.playAndRecord, mode: .default, options: [.mixWithOthers, .defaultToSpeaker, .allowBluetoothA2DP])
            try a.setActive(true)
            sharedAudio = true
        } catch { sharedAudio = false }   // the camera session sets up sound itself
    }

    // Keep the cameras going whatever happens around them.
    private func watch() {
        guard let s = session else { return }
        let nc = NotificationCenter.default
        func on(_ name: Notification.Name, _ object: Any?, _ fn: @escaping (Notification) -> Void) {
            observers.append(nc.addObserver(forName: name, object: object, queue: nil) { [weak self] n in self?.queue.async { fn(n) } })
        }
        on(.AVCaptureSessionWasInterrupted, s) { [weak self] n in
            self?.note("interrupted", (n.userInfo?[AVCaptureSessionInterruptionReasonKey] as? NSNumber)?.intValue ?? 0)
        }
        on(.AVCaptureSessionInterruptionEnded, s) { [weak self] _ in self?.note("resumed", 0); self?.restartIfNeeded() }
        on(.AVCaptureSessionRuntimeError, s) { [weak self] n in
            self?.note("error", (n.userInfo?[AVCaptureSessionErrorKey] as? NSError)?.code ?? 0)
            self?.queue.asyncAfter(deadline: .now() + 0.5) { self?.restartIfNeeded() }
        }
        on(UIApplication.didBecomeActiveNotification, nil) { [weak self] _ in self?.restartIfNeeded() }
        // iOS stops the video encoder in the background: close the files properly first
        observers.append(nc.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { [weak self] _ in
            guard let self = self else { return }
            var task = UIBackgroundTaskIdentifier.invalid
            let end = { if task != .invalid { UIApplication.shared.endBackgroundTask(task); task = .invalid } }
            task = UIApplication.shared.beginBackgroundTask(expirationHandler: end)
            self.queue.async {
                guard self.recording, let w = self.writer else { return DispatchQueue.main.async(execute: end) }
                self.note("background", 0)
                w.closePart { DispatchQueue.main.async(execute: end) }
            }
        })
        // the phone may be turned in its mount while the cameras are open
        observers.append(nc.addObserver(forName: UIDevice.orientationDidChangeNotification, object: nil, queue: .main) { [weak self] _ in
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
                let o = DualRecorder.currentOrientation()
                self?.queue.async { if self?.recording == false { self?.turn(to: o) } }
            }
        })
        DispatchQueue.main.async { UIDevice.current.beginGeneratingDeviceOrientationNotifications() }
        // a hot phone: fewer pictures a second instead of iOS switching the cameras off
        pressure = devices.first?.observe(\.systemPressureState, options: [.initial, .new]) { [weak self] d, _ in
            let level = d.systemPressureState.level
            self?.queue.async { self?.handle(level) }
        }
    }

    private func note(_ what: String, _ code: Int) {
        guard recording, interruptions.count < 50 else { return }
        interruptions.append(["t": elapsed(), "what": what, "code": code])
    }

    private func restartIfNeeded() {
        guard wantRunning, let s = session, !s.isRunning else { return }
        if sharedAudio { try? AVAudioSession.sharedInstance().setActive(true) }
        s.startRunning()
    }

    private func handle(_ level: AVCaptureDevice.SystemPressureState.Level) {
        let heat = level == .nominal ? 0 : level == .fair ? 1 : level == .serious ? 2 : 3
        hottest = max(hottest, heat)
        let want: Int32 = heat >= 3 ? 12 : heat == 2 ? 15 : 24
        guard want != fps else { return }
        fps = want
        for d in devices { try? setFrameRate(d, fps: want) }
    }

    private func turn(to o: AVCaptureVideoOrientation) {
        for out in [roadOut, driverOut] {
            if let c = out.connection(with: .video), c.isVideoOrientationSupported, c.videoOrientation != o { c.videoOrientation = o }
        }
    }

    private func elapsed() -> Double { startedAt.map { CACurrentMediaTime() - $0 } ?? 0 }

    /// The folder being recorded into (nil when not recording), seconds so far, and whether the driver is filmed.
    func status(_ done: @escaping (String?, Double, Bool) -> Void) {
        queue.async { done(self.recording ? self.writer?.folder.lastPathComponent : nil, self.elapsed(), self.hasDriver) }
    }

    private func configure(orientation: AVCaptureVideoOrientation) throws -> Bool {
        guard let back = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back) else {
            throw RecorderError(message: "No back camera on this phone")
        }
        let front = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .front)
        let multi = DualRecorder.multiCamSupported && front != nil
        let s: AVCaptureSession = multi ? AVCaptureMultiCamSession() : AVCaptureSession()
        if sharedAudio { s.automaticallyConfiguresApplicationAudioSession = false }
        s.beginConfiguration()
        defer { s.commitConfiguration() }
        if !multi { s.sessionPreset = .hd1280x720 }

        for out in [roadOut, driverOut] {
            out.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange]
            out.alwaysDiscardsLateVideoFrames = true
            out.setSampleBufferDelegate(self, queue: queue)
        }
        audioOut.setSampleBufferDelegate(self, queue: queue)

        if multi {
            try pickFormat(back, width: 1280, height: 720)
            _ = try connect(back, to: roadOut, in: s, orientation: orientation, mirrored: false)
            if let front = front {
                do {
                    try pickFormat(front, width: 640, height: 480)
                    driverInput = try connect(front, to: driverOut, in: s, orientation: orientation, mirrored: false)
                    hasDriver = true
                } catch { hasDriver = false }
            }
            // too much for this phone's camera hardware: road only
            if let m = s as? AVCaptureMultiCamSession, m.hardwareCost > 1.0 || m.systemPressureCost > 1.0 { hasDriver = false }
            if !hasDriver {
                if s.outputs.contains(driverOut) { s.removeOutput(driverOut) }
                if let i = driverInput { s.removeInput(i) }
                driverInput = nil
            }
        } else {
            let input = try AVCaptureDeviceInput(device: back)
            guard s.canAddInput(input), s.canAddOutput(roadOut) else { throw RecorderError(message: "Could not open the back camera") }
            s.addInput(input)
            s.addOutput(roadOut)
            if let c = roadOut.connection(with: .video), c.isVideoOrientationSupported { c.videoOrientation = orientation }
            try? setFrameRate(back, fps: 24)
        }

        if withAudio, let mic = AVCaptureDevice.default(for: .audio), let micIn = try? AVCaptureDeviceInput(device: mic) {
            if multi {
                if s.canAddInput(micIn) { s.addInputWithNoConnections(micIn) }
                if s.canAddOutput(audioOut) { s.addOutputWithNoConnections(audioOut) }
                let ports = micIn.ports(for: .audio, sourceDeviceType: mic.deviceType, sourceDevicePosition: .back)
                let port = ports.first ?? micIn.ports.first { $0.mediaType == .audio }
                if let port = port {
                    let c = AVCaptureConnection(inputPorts: [port], output: audioOut)
                    if s.canAddConnection(c) { s.addConnection(c) }
                }
            } else if s.canAddInput(micIn), s.canAddOutput(audioOut) {
                s.addInput(micIn)
                s.addOutput(audioOut)
            }
        }
        devices = [back] + (hasDriver ? [front].compactMap { $0 } : [])
        session = s
        return hasDriver
    }

    private func connect(_ device: AVCaptureDevice, to out: AVCaptureVideoDataOutput, in s: AVCaptureSession,
                         orientation: AVCaptureVideoOrientation, mirrored: Bool) throws -> AVCaptureDeviceInput {
        let input = try AVCaptureDeviceInput(device: device)
        guard s.canAddInput(input) else { throw RecorderError(message: "Could not add camera") }
        s.addInputWithNoConnections(input)
        guard s.canAddOutput(out) else { throw RecorderError(message: "Could not add camera output") }
        s.addOutputWithNoConnections(out)
        guard let port = input.ports(for: .video, sourceDeviceType: device.deviceType, sourceDevicePosition: device.position).first else {
            throw RecorderError(message: "Camera has no video port")
        }
        let c = AVCaptureConnection(inputPorts: [port], output: out)
        guard s.canAddConnection(c) else { throw RecorderError(message: "Could not connect camera") }
        s.addConnection(c)
        if c.isVideoOrientationSupported { c.videoOrientation = orientation }
        if c.isVideoMirroringSupported { c.automaticallyAdjustsVideoMirroring = false; c.isVideoMirrored = mirrored }
        return input
    }

    // The smallest multi-camera format at least this big, at 24 frames a second
    // (enough for coaching, and kinder to battery and heat on a long drive).
    private func pickFormat(_ device: AVCaptureDevice, width: Int32, height: Int32) throws {
        let ok = device.formats.filter { f in
            let d = CMVideoFormatDescriptionGetDimensions(f.formatDescription)
            return f.isMultiCamSupported && d.width >= width && d.height >= height &&
                f.videoSupportedFrameRateRanges.contains { $0.minFrameRate <= 24 && $0.maxFrameRate >= 24 }
        }
        guard let best = ok.min(by: { a, b in
            let da = CMVideoFormatDescriptionGetDimensions(a.formatDescription), db = CMVideoFormatDescriptionGetDimensions(b.formatDescription)
            return da.width * da.height < db.width * db.height
        }) else { throw RecorderError(message: "No camera format for two cameras") }
        try device.lockForConfiguration()
        device.activeFormat = best
        device.activeVideoMinFrameDuration = CMTime(value: 1, timescale: 24)
        device.activeVideoMaxFrameDuration = CMTime(value: 1, timescale: 24)
        device.unlockForConfiguration()
    }

    private func setFrameRate(_ device: AVCaptureDevice, fps: Int32) throws {
        // asking for a rate the format doesn't have would crash the app
        guard device.activeFormat.videoSupportedFrameRateRanges.contains(where: { $0.minFrameRate <= Double(fps) && $0.maxFrameRate >= Double(fps) }) else { return }
        try device.lockForConfiguration()
        device.activeVideoMinFrameDuration = CMTime(value: 1, timescale: fps)
        device.activeVideoMaxFrameDuration = CMTime(value: 1, timescale: fps)
        device.unlockForConfiguration()
    }

    static func currentOrientation() -> AVCaptureVideoOrientation {
        if !Thread.isMainThread { return DispatchQueue.main.sync { currentOrientation() } }
        let scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
        switch scene?.interfaceOrientation ?? .portrait {
        case .landscapeLeft: return .landscapeLeft
        case .landscapeRight: return .landscapeRight
        case .portraitUpsideDown: return .portraitUpsideDown
        default: return .portrait
        }
    }

    // MARK: recording

    /// started(true) on the first picture; started(false) if none came within 8 seconds.
    func startRecording(into dir: URL, started: @escaping (Bool) -> Void) {
        let orientation = DualRecorder.currentOrientation()
        queue.async {
            self.turn(to: orientation)   // the phone may have been turned since the cameras opened
            self.writer = DriveWriter(folder: dir, queue: self.queue)
            self.startedAt = nil
            self.interruptions = []
            self.dropped = ["road": 0, "driver": 0]
            self.onStarted = started
            self.recording = true
            self.restartIfNeeded()
            self.queue.asyncAfter(deadline: .now() + 8) {
                guard let cb = self.onStarted, self.writer?.folder == dir else { return }
                self.onStarted = nil
                self.recording = false
                self.writer = nil
                DispatchQueue.main.async { cb(false) }
            }
        }
    }

    func stopRecording(_ done: @escaping ([[String: Any]], [String: Any]) -> Void) {
        queue.async {
            let length = self.elapsed()
            self.recording = false
            let waiting = self.onStarted   // never leave the start call hanging
            self.onStarted = nil
            waiting?(false)
            guard let w = self.writer else { return DispatchQueue.main.async { done([], [:]) } }
            w.finish { parts in
                let report: [String: Any] = [
                    "seconds": length, "frames": w.frames, "encoderBusy": w.notReady, "dropped": self.dropped,
                    "interruptions": self.interruptions, "failures": w.failures, "heat": self.hottest, "fps": self.fps,
                    "parts": parts.count, "freeMB": Int(min(DriveWriter.freeBytes(), 1 << 50) / 1_000_000),
                    "model": DualRecorder.model(), "ios": ProcessInfo.processInfo.operatingSystemVersionString,
                ]
                self.writer = nil
                DispatchQueue.main.async { done(parts, report) }
            }
        }
    }

    static func model() -> String {
        var u = utsname()
        uname(&u)
        return withUnsafeBytes(of: &u.machine) { String(decoding: $0.prefix { $0 != 0 }, as: UTF8.self) }
    }

    func captureOutput(_ output: AVCaptureOutput, didDrop sample: CMSampleBuffer, from connection: AVCaptureConnection) {
        guard recording, output !== audioOut else { return }
        dropped[output === roadOut ? "road" : "driver", default: 0] += 1
    }

    func captureOutput(_ output: AVCaptureOutput, didOutput sample: CMSampleBuffer, from connection: AVCaptureConnection) {
        let cam = output === roadOut ? "road" : output === driverOut ? "driver" : "audio"
        if recording {
            guard let w = writer, w.append(cam, sample) else { return }
            if startedAt == nil {
                startedAt = CACurrentMediaTime()
                let cb = onStarted
                onStarted = nil
                DispatchQueue.main.async { cb?(true) }
            }
        } else if cam != "audio" {
            preview(cam, sample)
        }
    }

    // Small pictures for the "check your view" screen, five a second.
    private func preview(_ cam: String, _ sample: CMSampleBuffer) {
        let now = CACurrentMediaTime()
        if let last = lastPreview[cam], now - last < 0.2 { return }
        lastPreview[cam] = now
        guard let px = CMSampleBufferGetImageBuffer(sample) else { return }
        let img = CIImage(cvPixelBuffer: px)
        let scale = 320 / max(img.extent.width, 1)
        let small = img.transformed(by: CGAffineTransform(scaleX: scale, y: scale))
        guard let space = CGColorSpace(name: CGColorSpace.sRGB),
              let jpeg = ci.jpegRepresentation(of: small, colorSpace: space,
                                               options: [kCGImageDestinationLossyCompressionQuality as CIImageRepresentationOption: 0.6])
        else { return }
        onPreview?(cam, jpeg)
    }
}
