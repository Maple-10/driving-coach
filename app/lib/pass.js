// Dryv Test Pass: free to start, pay once to pass.
// Pure rules here (tested in Node). The account (Firebase) is the source of
// truth for who has the pass; this file only decides what the app shows.

export const PASS = {
  freeDrives: 3,   // practice drives and mock tests both count
  priceCad: 39,    // one payment, no subscription
};

// How many free drives are left. The sample drive and the 10-second
// shoulder check never count.
export function freeLeft(used, hasPass) {
  if (hasPass) return Infinity;
  return Math.max(0, PASS.freeDrives - Math.max(0, used | 0));
}

export const canStartDrive = (used, hasPass) => freeLeft(used, hasPass) > 0;

// Price in the reader's language format, e.g. "39 $" in French Canadian.
// In the phone apps the store's own price string replaces this.
export function priceText(locale = 'en-CA', amount = PASS.priceCad, currency = 'CAD') {
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency, minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(amount);
  } catch { return `CA$${amount}`; }
}
