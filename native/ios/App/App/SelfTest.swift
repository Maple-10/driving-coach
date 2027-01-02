// Simulator check, run by .github/workflows/phone-app.yml (debug builds only).
// The simulator has no cameras, so this writes a made-up drive through the same
// DriveWriter, breaks it off half way, then has the web app open and check
// the videos exactly as it does after a real drive. Prints SELFTEST lines.
#if DEBUG
import AVFoundation
import UIKit
import WebKit

enum SelfTest {
    static func say(_ s: String) {   // NSLog cuts long lines, so send them in pieces
        var rest = Substring(s)
        repeat { NSLog("SELFTEST %@", String(rest.prefix(800))); rest = rest.dropFirst(800) } while !rest.isEmpty
    }

    // what the video player asks for; "FILES" so it stays out of the short result
    static func note(_ s: String) {
        if ProcessInfo.processInfo.environment["DRYV_SELFTEST"] == "1" { NSLog("FILES %@", s) }
    }

    static func runIfAsked(_ webView: WKWebView?) {
        guard ProcessInfo.processInfo.environment["DRYV_SELFTEST"] == "1", let web = webView else { return }
        DispatchQueue.global().asyncAfter(deadline: .now() + 12) { run(web) }
    }

    private static func run(_ web: WKWebView) {
        do {
            let dir = try DualRecorder.driveFolder()
            let q = DispatchQueue(label: "selftest")
            let w = DriveWriter(folder: dir, queue: q)
            let fps = 24, firstPart = 60, second = 25
            say("writing")
            write(w, q, from: 0, seconds: firstPart, fps: fps)
            // what is on disk right now is what a crash would leave behind
            let crash = try DualRecorder.driveFolder()
            for f in try FileManager.default.contentsOfDirectory(atPath: dir.path) {
                try? FileManager.default.copyItem(at: dir.appendingPathComponent(f), to: crash.appendingPathComponent(f))
            }
            let left = DriveWriter.readParts(crash)
            say("crash parts=\(left.count) duration=\(left.first?["duration"] ?? 0) driver=\(left.first?["driver"] != nil) audio=\(left.first?["audio"] != nil)")
            let gate = DispatchSemaphore(value: 0)
            q.async { w.closePart { gate.signal() } }   // as when the phone is locked
            gate.wait()
            write(w, q, from: firstPart + 10, seconds: second, fps: fps)
            var parts: [[String: Any]] = []
            q.async { w.finish { parts = $0; gate.signal() } }
            gate.wait()
            say("parts=\(parts.count) " + parts.map { "start=\($0["start"]!) duration=\($0["duration"]!) driver=\($0["driver"] != nil) audio=\($0["audio"] != nil)" }.joined(separator: " | "))
            say("frames=\(w.frames) notReady=\(w.notReady) failures=\(w.failures)")
            guard parts.count == 2, left.count == 1 else { return say("DONE fail") }
            let size = (try? FileManager.default.attributesOfItem(atPath: parts[0]["road"] as! String)[.size] as? NSNumber)?.intValue ?? 0
            say("road file \(size / 1_000_000) MB")
            let args: [String: Any] = ["part": parts[0], "short": parts[1], "crash": left[0]]
            DispatchQueue.main.async {
                // how far it got, in case it never finishes
                Timer.scheduledTimer(withTimeInterval: 30, repeats: true) { _ in
                    web.evaluateJavaScript("window.selftestNow ? window.selftestNow() : 'not started'") { v, e in
                        say("so far \(v ?? e?.localizedDescription ?? "nothing")")
                    }
                }
                web.callAsyncJavaScript("return await (await import('/lib/selftest.js')).run(part, short, crash)",
                                        arguments: args, in: nil, in: .page) { r in
                    switch r {
                    case .success(let v): say("web \(v)"); say("DONE \(String(describing: v).contains("\"ok\":true") ? "pass" : "fail")")
                    case .failure(let e): say("web error \((e as NSError).userInfo)"); say("DONE fail")
                    }
                }
            }
        } catch { say("error \(error)"); say("DONE fail") }
    }

    // Each picture shows its own time as a white bar: bar width = (seconds % 20) / 20.
    private static func write(_ w: DriveWriter, _ q: DispatchQueue, from: Int, seconds: Int, fps: Int) {
        for i in 0..<(seconds * fps) {
            if stuck > 5 { return }
            if i % (fps * 10) == 0 { say("wrote \(i / fps) s of \(seconds), frames=\(w.frames) failures=\(w.failures)") }
            let t = Double(from) + Double(i) / Double(fps)
            let pts = CMTime(seconds: 1000 + t, preferredTimescale: 48000)
            autoreleasepool {
                let road = picture(1280, 720, t, pts), driver = picture(640, 480, t, pts)
                push(w, q, "road", road); push(w, q, "driver", driver)
                push(w, q, "audio", sound(t, 1 / Double(fps), pts))
            }
        }
    }

    private static func push(_ w: DriveWriter, _ q: DispatchQueue, _ cam: String, _ s: CMSampleBuffer?) {
        guard let s = s else { return say("no sample \(cam)") }
        for _ in 0..<3000 {   // the camera is real time; here we wait for the encoder instead
            var ok = false
            q.sync { ok = w.append(cam, s) }
            if ok { return }
            usleep(1000)
        }
        stuck += 1
        say("could not write \(cam), frames=\(w.frames) notReady=\(w.notReady) failures=\(w.failures)")
    }
    private static var stuck = 0

    private static func picture(_ width: Int, _ height: Int, _ t: Double, _ pts: CMTime) -> CMSampleBuffer? {
        var px: CVPixelBuffer?
        CVPixelBufferCreate(nil, width, height, kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange,
                            [kCVPixelBufferIOSurfacePropertiesKey: [:]] as CFDictionary, &px)
        guard let p = px else { return nil }
        CVPixelBufferLockBaseAddress(p, [])
        let y = CVPixelBufferGetBaseAddressOfPlane(p, 0)!, yr = CVPixelBufferGetBytesPerRowOfPlane(p, 0)
        let bar = Int(Double(width) * (t.truncatingRemainder(dividingBy: 20) / 20))
        for row in 0..<height {
            let line = y + row * yr
            memset(line, 40, width)
            if row < height / 2 { memset(line, 220, bar) }
            else if row % 2 == 0 { arc4random_buf(line, width / 4) }   // noise, so the file is a realistic size
        }
        memset(CVPixelBufferGetBaseAddressOfPlane(p, 1)!, 128, CVPixelBufferGetBytesPerRowOfPlane(p, 1) * height / 2)
        CVPixelBufferUnlockBaseAddress(p, [])
        var fmt: CMVideoFormatDescription?
        CMVideoFormatDescriptionCreateForImageBuffer(allocator: nil, imageBuffer: p, formatDescriptionOut: &fmt)
        var timing = CMSampleTimingInfo(duration: .invalid, presentationTimeStamp: pts, decodeTimeStamp: .invalid)
        var out: CMSampleBuffer?
        CMSampleBufferCreateReadyWithImageBuffer(allocator: nil, imageBuffer: p, formatDescription: fmt!, sampleTiming: &timing, sampleBufferOut: &out)
        return out
    }

    // 48 kHz like the real microphone; a click every 0.35 s between 20 and 35 s, like a turn signal
    private static func sound(_ t: Double, _ len: Double, _ pts: CMTime) -> CMSampleBuffer? {
        let rate = 48000.0, n = Int(rate * len)
        var pcm = [Int16](repeating: 0, count: n)
        for i in 0..<n {
            let s = t + Double(i) / rate
            var v = Double.random(in: -60...60)
            let c = s.truncatingRemainder(dividingBy: 0.35)
            if s > 20, s < 35, c < 0.01 { v += 9000 * sin(2 * .pi * 3000 * s) * (1 - c / 0.01) }
            pcm[i] = Int16(v)
        }
        var asbd = AudioStreamBasicDescription(mSampleRate: rate, mFormatID: kAudioFormatLinearPCM,
            mFormatFlags: kLinearPCMFormatFlagIsSignedInteger | kLinearPCMFormatFlagIsPacked, mBytesPerPacket: 2,
            mFramesPerPacket: 1, mBytesPerFrame: 2, mChannelsPerFrame: 1, mBitsPerChannel: 16, mReserved: 0)
        var fmt: CMAudioFormatDescription?
        CMAudioFormatDescriptionCreate(allocator: nil, asbd: &asbd, layoutSize: 0, layout: nil, magicCookieSize: 0, magicCookie: nil, extensions: nil, formatDescriptionOut: &fmt)
        var block: CMBlockBuffer?
        CMBlockBufferCreateWithMemoryBlock(allocator: nil, memoryBlock: nil, blockLength: n * 2, blockAllocator: nil, customBlockSource: nil, offsetToData: 0, dataLength: n * 2, flags: kCMBlockBufferAssureMemoryNowFlag, blockBufferOut: &block)
        guard let b = block, let f = fmt else { return nil }
        CMBlockBufferReplaceDataBytes(with: pcm, blockBuffer: b, offsetIntoDestination: 0, dataLength: n * 2)
        var out: CMSampleBuffer?
        CMAudioSampleBufferCreateReadyWithPacketDescriptions(allocator: nil, dataBuffer: b, formatDescription: f, sampleCount: n, presentationTimeStamp: pts, packetDescriptions: nil, sampleBufferOut: &out)
        return out
    }
}
#endif
