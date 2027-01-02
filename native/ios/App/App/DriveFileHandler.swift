// Serves drive videos to the web app in small pieces.
//
// The video player asks for "everything from here to the end" each time it
// jumps, and Capacitor's own handler answers by reading all of that into memory.
// A 30-minute drive is about 450 MB, so checking it could make iOS close the
// app. Here the file is read a little at a time and reading stops as soon as the
// player has what it needs. Everything else goes to Capacitor's handler unchanged.

import Capacitor
import UIKit
import WebKit

final class DriveFileHandler: NSObject, WKURLSchemeHandler {
    private let inner: WKURLSchemeHandler
    private var active: [ObjectIdentifier: FileHandle] = [:]   // main thread only
    private let reader = DispatchQueue(label: "ca.dryv.files", qos: .userInitiated)
    private static let prefix = "/_capacitor_file_"
    private static let piece = 256 * 1024
    private static let fastBytes = 2 * 1024 * 1024   // the first 2 MB go at full speed

    init(_ inner: WKURLSchemeHandler) { self.inner = inner }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, url.path.hasPrefix(Self.prefix),
              let range = task.request.value(forHTTPHeaderField: "Range"),
              let root = try? DualRecorder.rootFolder().standardizedFileURL.path else {
            return inner.webView(webView, start: task)
        }
        let file = URL(fileURLWithPath: String(url.path.dropFirst(Self.prefix.count))).standardizedFileURL
        guard file.path.hasPrefix(root + "/"),
              let size = (try? FileManager.default.attributesOfItem(atPath: file.path)[.size] as? NSNumber)?.intValue, size > 0,
              let (from, to) = Self.parse(range, size: size),
              let handle = try? FileHandle(forReadingFrom: file) else {
            return inner.webView(webView, start: task)
        }
        let headers = [
            "Content-Type": file.pathExtension == "m4a" ? "audio/mp4" : "video/mp4",
            "Accept-Ranges": "bytes",
            "Content-Range": "bytes \(from)-\(to)/\(size)",
            "Content-Length": String(to - from + 1),
            "Cache-Control": "no-cache",
            "Content-Security-Policy": "sandbox; frame-ancestors 'none'",
        ]
        guard let response = HTTPURLResponse(url: url, statusCode: 206, httpVersion: "HTTP/1.1", headerFields: headers) else {
            return inner.webView(webView, start: task)
        }
        #if DEBUG
        SelfTest.note("open \(file.lastPathComponent) \(from)-\(to) of \(size)")
        #endif
        active[ObjectIdentifier(task)] = handle
        task.didReceive(response)
        send(task, handle, at: from, to: to, sent: 0)
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {
        if active.removeValue(forKey: ObjectIdentifier(task)) == nil { inner.webView(webView, stop: task) }
    }

    private func send(_ task: WKURLSchemeTask, _ handle: FileHandle, at: Int, to: Int, sent: Int) {
        reader.async {
            var data: Data?
            do {
                try handle.seek(toOffset: UInt64(at))
                data = try handle.read(upToCount: min(Self.piece, to - at + 1))
            } catch { data = nil }
            DispatchQueue.main.asyncAfter(deadline: .now() + (sent < Self.fastBytes ? 0 : 0.004)) {
                let id = ObjectIdentifier(task)
                guard self.active[id] === handle else { return }   // the player has moved on
                guard let data = data, !data.isEmpty else {
                    self.active[id] = nil
                    task.didFailWithError(URLError(.cannotOpenFile))
                    return
                }
                task.didReceive(data)
                let next = at + data.count
                if next > to { self.active[id] = nil; task.didFinish(); return }
                self.send(task, handle, at: next, to: to, sent: sent + data.count)
            }
        }
    }

    /// "bytes=0-1", "bytes=500-" or "bytes=-500"
    static func parse(_ header: String, size: Int) -> (Int, Int)? {
        guard header.hasPrefix("bytes="), !header.contains(",") else { return nil }
        let p = header.dropFirst(6).split(separator: "-", omittingEmptySubsequences: false)
        guard p.count == 2 else { return nil }
        if p[0].isEmpty { guard let n = Int(p[1]), n > 0 else { return nil }; return (max(0, size - n), size - 1) }
        guard let from = Int(p[0]), from >= 0, from < size else { return nil }
        let to = min(Int(p[1]) ?? size - 1, size - 1)
        return to >= from ? (from, to) : nil
    }
}

// Capacitor sets its handler on the configuration itself; this puts ours in front of it.
final class DryvWebConfiguration: WKWebViewConfiguration {
    override func setURLSchemeHandler(_ handler: WKURLSchemeHandler?, forURLScheme scheme: String) {
        super.setURLSchemeHandler(handler.map { DriveFileHandler($0) }, forURLScheme: scheme)
    }
}
