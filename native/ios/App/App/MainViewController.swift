import Capacitor
import UIKit

// The app's screen: the Dryv web app, plus Dryv's own two-camera recorder.
class MainViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(DualCameraPlugin())
    }
}
