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
    ]

    private var recorder: DualRecorder?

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
            rec.startRecording(into: dir) { call.resolve() }
        } catch {
            call.reject("Could not make a place to save the drive: \(error.localizedDescription)", "storage")
        }
    }

    @objc func stopRecording(_ call: CAPPluginCall) {
        guard let rec = recorder else { return call.reject("Not recording", "not-recording") }
        rec.stopRecording { files in
            DispatchQueue.main.async { UIApplication.shared.isIdleTimerDisabled = false }
            guard let road = files["road"] else { return call.reject("The road video could not be saved", "no-video") }
            var out: [String: Any] = ["road": road, "driverOffsetSec": 0]
            if let d = files["driver"] { out["driver"] = d }
            if let a = files["audio"] { out["audio"] = a }
            call.resolve(out)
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
        for p in paths where p.hasPrefix(root) {   // only ever delete Dryv's own drive files
            try? FileManager.default.removeItem(atPath: p)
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
    private var folder: URL?
    private var startTime: CMTime?
    private var onStarted: (() -> Void)?
    private var writers: [String: AVAssetWriter] = [:]
    private var inputs: [String: AVAssetWriterInput] = [:]

    init(withAudio: Bool) { self.withAudio = withAudio }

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
                let driver = try self.configure(orientation: orientation)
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
            self.session?.stopRunning()
            self.session = nil
        }
    }

    private func configure(orientation: AVCaptureVideoOrientation) throws -> Bool {
        guard let back = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back) else {
            throw RecorderError(message: "No back camera on this phone")
        }
        let front = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .front)
        let multi = DualRecorder.multiCamSupported && front != nil
        let s: AVCaptureSession = multi ? AVCaptureMultiCamSession() : AVCaptureSession()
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
        try device.lockForConfiguration()
        device.activeVideoMinFrameDuration = CMTime(value: 1, timescale: fps)
        device.activeVideoMaxFrameDuration = CMTime(value: 1, timescale: fps)
        device.unlockForConfiguration()
    }

    static func currentOrientation() -> AVCaptureVideoOrientation {
        let scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
        switch scene?.interfaceOrientation ?? .portrait {
        case .landscapeLeft: return .landscapeLeft
        case .landscapeRight: return .landscapeRight
        case .portraitUpsideDown: return .portraitUpsideDown
        default: return .portrait
        }
    }

    // MARK: recording

    func startRecording(into dir: URL, started: @escaping () -> Void) {
        let orientation = DualRecorder.currentOrientation()
        queue.async {
            // the phone may have been turned since the cameras opened
            for out in [self.roadOut, self.driverOut] {
                if let c = out.connection(with: .video), c.isVideoOrientationSupported { c.videoOrientation = orientation }
            }
            self.folder = dir
            self.writers = [:]
            self.inputs = [:]
            self.startTime = nil
            self.onStarted = started
            self.recording = true
        }
    }

    func stopRecording(_ done: @escaping ([String: String]) -> Void) {
        queue.async {
            self.recording = false
            self.onStarted?()   // never leave the start call hanging
            self.onStarted = nil
            let group = DispatchGroup()
            var files: [String: String] = [:]
            let lock = NSLock()
            for (cam, w) in self.writers {
                guard w.status == .writing else { continue }
                self.inputs[cam]?.markAsFinished()
                group.enter()
                w.finishWriting {
                    if w.status == .completed { lock.lock(); files[cam] = w.outputURL.path; lock.unlock() }
                    group.leave()
                }
            }
            group.notify(queue: self.queue) {
                self.writers = [:]
                self.inputs = [:]
                DispatchQueue.main.async { done(files) }
            }
        }
    }

    private func writer(for cam: String, sample: CMSampleBuffer) -> AVAssetWriterInput? {
        if let i = inputs[cam] { return i }
        guard let dir = folder, let start = startTime else { return nil }
        let isAudio = cam == "audio"
        let url = dir.appendingPathComponent(isAudio ? "sound.m4a" : "\(cam).mp4")
        guard let w = try? AVAssetWriter(outputURL: url, fileType: isAudio ? .m4a : .mp4) else { return nil }
        // write the file in pieces, so a crash or a dead battery keeps most of the drive
        w.movieFragmentInterval = CMTime(seconds: 4, preferredTimescale: 600)
        let input: AVAssetWriterInput
        if isAudio {
            input = AVAssetWriterInput(mediaType: .audio, outputSettings: [
                AVFormatIDKey: kAudioFormatMPEG4AAC, AVNumberOfChannelsKey: 1, AVSampleRateKey: 44100, AVEncoderBitRateKey: 64000,
            ])
        } else {
            guard let fmt = CMSampleBufferGetFormatDescription(sample) else { return nil }
            let d = CMVideoFormatDescriptionGetDimensions(fmt)
            input = AVAssetWriterInput(mediaType: .video, outputSettings: [
                AVVideoCodecKey: AVVideoCodecType.h264,
                AVVideoWidthKey: d.width, AVVideoHeightKey: d.height,
                AVVideoCompressionPropertiesKey: [
                    AVVideoAverageBitRateKey: cam == "road" ? 2_000_000 : 600_000,
                    AVVideoExpectedSourceFrameRateKey: 24,
                    AVVideoMaxKeyFrameIntervalKey: 24,   // a key frame every second: fast seeking for the coach
                ],
            ])
        }
        input.expectsMediaDataInRealTime = true
        guard w.canAdd(input) else { return nil }
        w.add(input)
        guard w.startWriting() else { return nil }
        w.startSession(atSourceTime: start)   // every file starts at the same instant
        writers[cam] = w
        inputs[cam] = input
        return input
    }

    func captureOutput(_ output: AVCaptureOutput, didOutput sample: CMSampleBuffer, from connection: AVCaptureConnection) {
        let cam = output === roadOut ? "road" : output === driverOut ? "driver" : "audio"
        if recording {
            let pts = CMSampleBufferGetPresentationTimeStamp(sample)
            if startTime == nil {
                guard cam != "audio" else { return }   // start on a picture, not on sound
                startTime = pts
                let cb = onStarted
                onStarted = nil
                DispatchQueue.main.async { cb?() }
            }
            guard let start = startTime, pts >= start, let input = writer(for: cam, sample: sample),
                  input.isReadyForMoreMediaData else { return }
            input.append(sample)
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
