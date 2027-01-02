// The iPhone's navigation-grade location feed: the accuracy level and "driving"
// setting Apple makes for turn-by-turn apps. It blends GPS with the phone's
// motion sensors and gives its own error estimate for speed and direction,
// which the web view's location does not. The position only goes to the Dryv
// web app on this phone.

import CoreLocation

final class DriveLocation: NSObject, CLLocationManagerDelegate {
    private let manager = CLLocationManager()
    var onFix: (([String: Any]) -> Void)?

    // make and use this on the main thread
    override init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyBestForNavigation
        manager.activityType = .automotiveNavigation
        manager.distanceFilter = kCLDistanceFilterNone
        manager.pausesLocationUpdatesAutomatically = false
    }

    func start() {
        if manager.authorizationStatus == .notDetermined { manager.requestWhenInUseAuthorization() }
        manager.startUpdatingLocation()
    }

    func stop() { manager.stopUpdatingLocation(); onFix = nil }

    func locationManager(_ m: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        for l in locations where l.horizontalAccuracy >= 0 {
            var out: [String: Any] = [
                "ms": l.timestamp.timeIntervalSince1970 * 1000,
                "lat": l.coordinate.latitude, "lng": l.coordinate.longitude, "acc": l.horizontalAccuracy,
                "precise": m.accuracyAuthorization == .fullAccuracy,
            ]
            if l.speed >= 0 { out["speed"] = l.speed; if l.speedAccuracy >= 0 { out["speedAcc"] = l.speedAccuracy } }
            if l.course >= 0 && l.courseAccuracy >= 0 { out["heading"] = l.course; out["headingAcc"] = l.courseAccuracy }
            onFix?(out)
        }
    }

    func locationManager(_ m: CLLocationManager, didFailWithError error: Error) { /* it keeps trying; the web feed covers gaps */ }
    func locationManagerDidChangeAuthorization(_ m: CLLocationManager) {
        if m.authorizationStatus == .authorizedWhenInUse || m.authorizationStatus == .authorizedAlways { m.startUpdatingLocation() }
    }
}
