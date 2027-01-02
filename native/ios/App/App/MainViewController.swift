import Capacitor
import UIKit
import WebKit

// The app's screen: the Dryv web app, plus Dryv's own two-camera recorder.
class MainViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(DualCameraPlugin())
        #if DEBUG
        SelfTest.runIfAsked(webView)
        #endif
    }

    // The same settings as Capacitor's own (8.3.7), on a configuration that
    // serves drive videos in small pieces (see DriveFileHandler).
    override open func webViewConfiguration(for instanceConfiguration: InstanceConfiguration) -> WKWebViewConfiguration {
        let base = super.webViewConfiguration(for: instanceConfiguration)
        let c = DryvWebConfiguration()
        c.websiteDataStore = base.websiteDataStore
        c.allowsInlineMediaPlayback = base.allowsInlineMediaPlayback
        c.suppressesIncrementalRendering = base.suppressesIncrementalRendering
        c.allowsAirPlayForMediaPlayback = base.allowsAirPlayForMediaPlayback
        c.mediaTypesRequiringUserActionForPlayback = base.mediaTypesRequiringUserActionForPlayback
        c.limitsNavigationsToAppBoundDomains = base.limitsNavigationsToAppBoundDomains
        c.preferences = base.preferences
        c.applicationNameForUserAgent = base.applicationNameForUserAgent
        c.defaultWebpagePreferences = base.defaultWebpagePreferences
        return c
    }
}
