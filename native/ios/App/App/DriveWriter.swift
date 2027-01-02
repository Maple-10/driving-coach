// Writes one drive to the phone: road video, driver video and sound.
//
// A drive is normally one "part". If iOS breaks the recording off (the phone is
// locked, another app is opened, the video encoder fails), the files written so
// far are closed and a new part starts as soon as pictures arrive again. So an
// interruption costs the seconds it lasted, never the drive.
//
// Every part has a start time in seconds since the first picture of the drive.
// The list of parts is kept in drive.json beside the videos, so a drive can be
// put back together even if the app was closed half way.

import AVFoundation

final class DriveWriter {
    struct PartInfo: Codable { var index: Int; var start: Double }
    private struct Manifest: Codable { var parts: [PartInfo] }

    private final class Part {
        let info: PartInfo
        let start: CMTime
        var writers: [String: AVAssetWriter] = [:]
        var inputs: [String: AVAssetWriterInput] = [:]
        init(info: PartInfo, start: CMTime) { self.info = info; self.start = start }
    }

    static let minFreeBytes: Int64 = 300_000_000   // stop before the phone is completely full

    let folder: URL
    private let queue: DispatchQueue          // everything here runs on this queue
    private(set) var firstPts: CMTime?
    private(set) var full = false
    private var parts: [PartInfo] = []
    private var current: Part?
    private var broken: [String: Bool] = [:]
    private var lastFailure: CFTimeInterval = 0
    private var lastSpaceCheck: CFTimeInterval = 0
    private let finishing = DispatchGroup()

    // numbers for the test report
    private(set) var frames: [String: Int] = ["road": 0, "driver": 0, "audio": 0]
    private(set) var notReady: [String: Int] = ["road": 0, "driver": 0, "audio": 0]
    private(set) var failures: [String] = []

    init(folder: URL, queue: DispatchQueue) { self.folder = folder; self.queue = queue }

    static func fileName(_ cam: String, _ index: Int) -> String {
        let n = index == 0 ? "" : "-\(index)"
        return cam == "audio" ? "sound\(n).m4a" : "\(cam)\(n).mp4"
    }

    /// Returns true when the sample was written.
    @discardableResult
    func append(_ cam: String, _ sample: CMSampleBuffer) -> Bool {
        guard !full else { return false }
        let pts = CMSampleBufferGetPresentationTimeStamp(sample)
        let now = CACurrentMediaTime()
        if now - lastSpaceCheck > 10 {
            lastSpaceCheck = now
            if DriveWriter.freeBytes() < DriveWriter.minFreeBytes { full = true; failures.append("storage full"); closePart(); return false }
        }
        if let p = current, p.writers.values.contains(where: { $0.status == .failed || $0.status == .cancelled }) {
            let why = p.writers.values.compactMap { $0.error as NSError? }.first
            failures.append("\(why?.domain ?? "writer") \(why?.code ?? 0)")
            lastFailure = now
            closePart()
        }
        if current == nil {
            guard cam == "road" else { return false }                 // a part starts on a road picture
            if !failures.isEmpty && now - lastFailure < 1 { return false }   // don't hammer a failing encoder
            if firstPts == nil { firstPts = pts }
            let info = PartInfo(index: parts.count, start: CMTimeGetSeconds(CMTimeSubtract(pts, firstPts ?? pts)))
            parts.append(info)
            current = Part(info: info, start: pts)
            saveManifest()
        }
        guard let part = current, pts >= part.start, let input = input(cam, part, sample) else { return false }
        guard input.isReadyForMoreMediaData else { notReady[cam, default: 0] += 1; return false }
        guard input.append(sample) else { return false }
        frames[cam, default: 0] += 1
        return true
    }

    /// Close the files being written. The next road picture starts a new part.
    func closePart(_ done: (() -> Void)? = nil) {
        guard let p = current else { done?(); return }
        current = nil
        let group = DispatchGroup()
        for (cam, w) in p.writers where w.status == .writing {
            p.inputs[cam]?.markAsFinished()
            group.enter(); finishing.enter()
            w.finishWriting { [finishing] in group.leave(); finishing.leave() }
        }
        // the writers stay alive until they have finished
        group.notify(queue: queue) { _ = p; done?() }
    }

    func finish(_ done: @escaping ([[String: Any]]) -> Void) {
        closePart()
        finishing.notify(queue: queue) { done(DriveWriter.readParts(self.folder)) }
    }

    private func input(_ cam: String, _ part: Part, _ sample: CMSampleBuffer) -> AVAssetWriterInput? {
        if let i = part.inputs[cam] { return i }
        let isAudio = cam == "audio"
        let url = folder.appendingPathComponent(DriveWriter.fileName(cam, part.info.index))
        guard let w = try? AVAssetWriter(outputURL: url, fileType: isAudio ? .m4a : .mp4) else { return nil }
        // write the file in pieces, so a crash or a dead battery keeps most of the drive
        w.movieFragmentInterval = CMTime(seconds: 4, preferredTimescale: 600)
        let input: AVAssetWriterInput
        if isAudio {
            // 16 kHz keeps the turn-signal click (1.5 to 8 kHz) and a long drive small enough to check on the phone
            input = AVAssetWriterInput(mediaType: .audio, outputSettings: [
                AVFormatIDKey: kAudioFormatMPEG4AAC, AVNumberOfChannelsKey: 1, AVSampleRateKey: 16000,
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
        part.writers[cam] = w
        part.inputs[cam] = input
        guard w.startWriting() else { return nil }   // now .failed: the next sample opens a new part
        w.startSession(atSourceTime: part.start)     // every file of a part starts at the same instant
        return input
    }

    private func saveManifest() {
        if let d = try? JSONEncoder().encode(Manifest(parts: parts)) {
            try? d.write(to: folder.appendingPathComponent("drive.json"), options: .atomic)
        }
    }

    /// The playable parts of a drive, from what is on disk.
    static func readParts(_ folder: URL) -> [[String: Any]] {
        guard let d = try? Data(contentsOf: folder.appendingPathComponent("drive.json")),
              let m = try? JSONDecoder().decode(Manifest.self, from: d) else { return [] }
        return m.parts.compactMap { p in
            func file(_ cam: String) -> (String, Double)? {
                let u = folder.appendingPathComponent(fileName(cam, p.index))
                guard FileManager.default.fileExists(atPath: u.path) else { return nil }
                let asset = AVURLAsset(url: u)
                let sec = CMTimeGetSeconds(asset.duration)
                guard sec.isFinite, sec > 0.5, !asset.tracks.isEmpty else { return nil }
                return (u.path, sec)
            }
            guard let road = file("road") else { return nil }
            var out: [String: Any] = ["road": road.0, "start": p.start, "duration": road.1]
            if let x = file("driver") { out["driver"] = x.0; out["driverDuration"] = x.1 }
            if let x = file("audio") { out["audio"] = x.0 }
            return out
        }
    }

    static func freeBytes() -> Int64 {
        let home = URL(fileURLWithPath: NSHomeDirectory())
        let v = try? home.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey])
        return v?.volumeAvailableCapacityForImportantUsage ?? Int64.max
    }
}
