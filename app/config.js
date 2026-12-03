// Google Cloud (Firebase) settings for sign-in and syncing: project "dryv" (id dryv-ca),
// owned by the naijafitz technology Google account. These values are public by design;
// they only say which project the app talks to. Access is controlled by firestore.rules.
// Set to null to run the app on this phone only, with no account.
export const firebaseConfig = {
  apiKey: 'AIzaSyAxhfn-8IYlQVOl2jG0I3xdgAxh6-XM5kE',
  authDomain: 'dryv-ca.firebaseapp.com',
  projectId: 'dryv-ca',
  storageBucket: 'dryv-ca.firebasestorage.app',
  messagingSenderId: '536888353548',
  appId: '1:536888353548:web:aecf35a9f2810f4de1df29',
};

// Test Pass payments through RevenueCat (see docs/test-pass-setup.md). These keys
// are public by design. Leave a value null and that platform has no limits and
// no Test Pass: the app works as before.
export const billingConfig = {
  entitlement: 'test_pass',          // RevenueCat entitlement id
  productId: 'ca.dryv.testpass',     // App Store and Google Play product id
  iosKey: null,                      // RevenueCat public Apple API key, starts with appl_
  androidKey: null,                  // RevenueCat public Google API key, starts with goog_
  webLink: null,                     // RevenueCat Web Purchase Link, https://pay.rev.cat/...
};
