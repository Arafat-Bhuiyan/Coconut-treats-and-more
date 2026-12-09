// SHA-256 Hashing helper using Web Crypto API
async function sha256(message) {
  if (!message) return null;
  try {
    const cleaned = message.trim().toLowerCase();
    const msgBuffer = new TextEncoder().encode(cleaned);
    const hashBuffer = await crypto.subtle.digest('SHA-256', msgBuffer);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
  } catch (e) {
    console.warn("Cryptography API fallback used for hashing:", e);
    // Simple fallback if Crypto API is not available (e.g., non-HTTPS dev sites)
    return null;
  }
}

let lastInitUserKey = null;
let hasFiredAddToCart = false;
let hasFiredInitiateCheckout = false;
const sentBrowserPurchaseIds = new Set();

function getSessionFlag(key) {
  if (typeof window === "undefined") return false;
  try {
    return sessionStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

function setSessionFlag(key, value) {
  if (typeof window === "undefined") return;
  try {
    if (value) {
      sessionStorage.setItem(key, "1");
    } else {
      sessionStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors
  }
}

/**
 * Fires AddToCart strictly ONCE per order session — ONLY on real "Order / Add to Cart" CTA button clicks.
 * Never fires on +/- quantity buttons or page reload.
 * Sends identical event_id to both Meta Pixel (eventID) and Conversions API (event_id) for 100% deduplication.
 */
export function trackAddToCartOnce(eventParams = {}, rawUserData = {}) {
  if (hasFiredAddToCart || getSessionFlag("cc_atc_fired")) {
    return false;
  }
  hasFiredAddToCart = true;
  setSessionFlag("cc_atc_fired", true);

  const eventId = `atc_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  trackFacebookEvent(
    "AddToCart",
    {
      content_name: "Premium Coconut Pudding (6pc Box)",
      content_ids: ["coconut-pudding-6pc"],
      content_type: "product",
      currency: "BDT",
      value: 1500,
      num_items: 2,
      ...eventParams,
    },
    rawUserData,
    { eventId }
  );
  return true;
}

/**
 * Fires InitiateCheckout strictly ONCE per order session (survives page reloads until order completes).
 * Sends identical event_id to both Meta Pixel (eventID) and Conversions API (event_id) for 100% deduplication.
 */
export function trackInitiateCheckoutOnce(eventParams = {}, rawUserData = {}) {
  if (hasFiredInitiateCheckout || getSessionFlag("cc_ic_fired")) {
    return false;
  }
  hasFiredInitiateCheckout = true;
  setSessionFlag("cc_ic_fired", true);

  const eventId = `ic_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  trackFacebookEvent(
    "InitiateCheckout",
    {
      content_name: "Premium Coconut Pudding (6pc Box)",
      content_ids: ["coconut-pudding-6pc"],
      content_type: "product",
      currency: "BDT",
      value: 1500,
      num_items: 2,
      ...eventParams,
    },
    rawUserData,
    { eventId }
  );
  return true;
}

/**
 * Resets per-order funnel guards after a Purchase completes so a subsequent new order is tracked cleanly.
 */
export function resetOrderFunnelTracking() {
  hasFiredAddToCart = false;
  hasFiredInitiateCheckout = false;
  setSessionFlag("cc_atc_fired", false);
  setSessionFlag("cc_ic_fired", false);
}

// Clean and format Bangladeshi phone numbers to international standard
function formatPhoneForMeta(phone) {
  if (!phone) return null;
  const bnToEnMap = { '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4', '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9' };
  const normalized = String(phone).replace(/[০-৯]/g, (d) => bnToEnMap[d] || d);
  let clean = normalized.replace(/[^0-9]/g, '');
  // Handle various formats: 01XXXXXXXXX, 8801XXXXXXXXX, +8801XXXXXXXXX
  if (clean.length === 11 && clean.startsWith('0')) {
    clean = '880' + clean.slice(1); // Replace leading 0 with 880
  } else if (clean.length === 10 && !clean.startsWith('880')) {
    clean = '880' + clean; // Add full BD country code
  } else if (clean.startsWith('88') && clean.length === 13) {
    // Already correct format: 8801XXXXXXXXX
  }
  return clean.length >= 12 ? clean : null; // Only return valid numbers
}

// Helper to read a cookie value by name
function getCookie(name) {
  if (typeof document === "undefined") return null;
  const value = `; ${document.cookie}`;
  const parts = value.split(`; ${name}=`);
  if (parts.length === 2) return parts.pop().split(';').shift();
  return null;
}

// Helper to read _fbp and _fbc cookies (with localStorage & ?fbclid= fallback)
export function getMetaBrowserIds() {
  let fbp = getCookie('_fbp');
  let fbc = getCookie('_fbc');
  if (typeof window !== "undefined") {
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const fbclid = urlParams.get('fbclid');
      if (fbclid && !fbc) {
        fbc = `fb.1.${Date.now()}.${fbclid}`;
        localStorage.setItem("cc_fbc", fbc);
      } else if (!fbc) {
        fbc = localStorage.getItem("cc_fbc") || null;
      }
      if (!fbp) {
        fbp = localStorage.getItem("cc_fbp");
        if (!fbp) {
          fbp = `fb.1.${Date.now()}.${Math.floor(1000000000 + Math.random() * 9000000000)}`;
          localStorage.setItem("cc_fbp", fbp);
        }
      }
    } catch {
      // Ignore storage/URL parsing errors
    }
  }
  return { fbp: fbp || null, fbc: fbc || null };
}

// Check if current URL is in test mode (?test=1) or has a Meta Events Manager test_event_code (?test_event_code=TEST12345)
export function getTrackingTestFlags() {
  if (typeof window === "undefined") return { isTestUrl: false, testEventCode: null };
  try {
    const params = new URLSearchParams(window.location.search);
    const isTestUrl = params.get('test') === '1' || params.get('test') === 'true';
    const testEventCode = params.get('test_event_code')?.trim() || null;
    return { isTestUrl, testEventCode };
  } catch {
    return { isTestUrl: false, testEventCode: null };
  }
}

// Check if order note/address/name indicates a test order (never counted as real Purchase)
// Tightened so real customer notes like "test kore dekhte chai" are NEVER falsely excluded.
export function isTestOrderInput(note = "", address = "", name = "") {
  const { isTestUrl } = getTrackingTestFlags();
  if (isTestUrl) return true;
  const trimmedName = String(name || "").trim();
  const addressStr = String(address || "");
  if (
    /^test(\b|\s|-|_|:)/i.test(trimmedName) ||
    addressStr.includes("সিস্টেম লাইভ টেস্ট") ||
    /\blive audit\b/i.test(`${trimmedName} ${addressStr}`)
  ) {
    return true;
  }
  const trimmedNote = String(note || "").trim();
  if (/^(\[?test\]?|টেস্ট|test order)$/i.test(trimmedNote)) return true;
  return false;
}

/**
 * Universal Meta Pixel and Conversions API Event Tracker
 * Sends the event to the browser-side Pixel and concurrently proxies to Conversions API
 * Pass { browserOnly: true, eventId } when server CAPI is sent authoritatively by /api/submit-order
 */
export async function trackFacebookEvent(eventName, eventParams = {}, rawUserData = {}, options = {}) {
  // Never pollute Meta Pixel or CAPI when URL has ?test=1 (unless explicit test_event_code is given for Events Manager Test Events)
  const { isTestUrl, testEventCode } = getTrackingTestFlags();
  if (isTestUrl && !testEventCode) {
    console.info(`[Meta Tracking] Skipped '${eventName}' because ?test=1 is active.`);
    return;
  }

  // 1. Use provided eventId (e.g. orderId for Purchase deduplication) or generate unique event ID
  const eventId = options?.eventId || `evt_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;

  // Hard guard: never fire Browser Purchase twice for the same order_id
  if (String(eventName || "").toLowerCase() === "purchase") {
    if (sentBrowserPurchaseIds.has(eventId)) {
      console.info(`[Meta Tracking] Duplicate Purchase skipped for ID: ${eventId}`);
      return;
    }
    sentBrowserPurchaseIds.add(eventId);
  }

  // 2. Load and cache user data for Advanced Matching
  let finalUserData = { ...rawUserData };

  // If name/phone/email are missing, try loading from localStorage (highly boosts returning visitor PageView match quality)
  if (typeof window !== "undefined") {
    try {
      const cached = localStorage.getItem("cc_user_data");
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed.phone && !finalUserData.phone) finalUserData.phone = parsed.phone;
        if (parsed.name && !finalUserData.name) finalUserData.name = parsed.name;
        if (parsed.email && !finalUserData.email) finalUserData.email = parsed.email;
      }
    } catch (e) {
      console.debug("Failed to read user data cache:", e);
    }

    // Persist new user data if provided
    if (rawUserData.phone || rawUserData.name || rawUserData.email) {
      try {
        const cached = localStorage.getItem("cc_user_data");
        const existing = cached ? JSON.parse(cached) : {};
        localStorage.setItem("cc_user_data", JSON.stringify({
          phone: rawUserData.phone || existing.phone || "",
          name: rawUserData.name || existing.name || "",
          email: rawUserData.email || existing.email || "",
        }));
      } catch (e) {
        console.debug("Failed to write user data cache:", e);
      }
    }
  }

  // 3. Prepare hashed user details for Advanced Matching
  const userData = {};
  
  if (finalUserData.phone) {
    const formattedPhone = formatPhoneForMeta(finalUserData.phone);
    if (formattedPhone) {
      const hashedPhone = await sha256(formattedPhone);
      if (hashedPhone) {
        userData.ph = hashedPhone;
        // Send SHA-256 hashed phone number as external_id for high Event Match Quality (EMQ)
        userData.external_id = hashedPhone;
      }
    }
  }

  if (finalUserData.email) {
    userData.em = await sha256(finalUserData.email);
  }

  if (finalUserData.name) {
    const trimmedName = finalUserData.name.trim().toLowerCase();
    const nameParts = trimmedName.split(/\s+/);
    if (nameParts.length > 0) {
      userData.fn = await sha256(nameParts[0]); // First name
      if (nameParts.length > 1) {
        userData.ln = await sha256(nameParts[nameParts.length - 1]); // Last name
      }
    }
  }

  // Automatically attach City, State, Zip and Country parameters (delivery is in Dhaka, BD)
  // These geo-parameters significantly boost Event Match Quality score
  userData.ct = await sha256("dhaka");         // city: dhaka
  userData.st = await sha256("dhaka");          // state: dhaka division
  userData.zp = await sha256("1000");           // zip: Dhaka central postal code
  userData.country = await sha256("bd");        // country: bangladesh

  // Retrieve Browser ID (_fbp) and Click ID (_fbc) cookies (with URL ?fbclid= fallback for 100% Facebook Ad attribution)
  let fbp = getCookie('_fbp');
  let fbc = getCookie('_fbc');
  if (typeof window !== "undefined") {
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const fbclid = urlParams.get('fbclid');
      if (fbclid && !fbc) {
        fbc = `fb.1.${Date.now()}.${fbclid}`;
        localStorage.setItem("cc_fbc", fbc);
      } else if (!fbc) {
        fbc = localStorage.getItem("cc_fbc") || null;
      }
      if (!fbp) {
        fbp = localStorage.getItem("cc_fbp");
        if (!fbp) {
          fbp = `fb.1.${Date.now()}.${Math.floor(1000000000 + Math.random() * 9000000000)}`;
          localStorage.setItem("cc_fbp", fbp);
        }
      }
    } catch {
      // Ignore storage/URL parsing errors
    }
  }
  if (fbp) userData.fbp = fbp;
  if (fbc) userData.fbc = fbc;

  // 4. Fire Client-side Meta Pixel Event (Browser)
  if (typeof window !== "undefined" && window.fbq) {
    try {
      // Initialize with Hashed Advanced Matching parameters only once or when user identity changes
      const currentKey = JSON.stringify(userData || {});
      if (lastInitUserKey !== currentKey) {
        window.fbq('init', '939507308912648', userData);
        lastInitUserKey = currentKey;
      }
      
      window.fbq('track', eventName, {
        ...eventParams,
      }, {
        eventID: eventId
      });
      console.log(`[Meta Pixel] Sent '${eventName}' with Advanced Matching. ID: ${eventId}`);
    } catch (err) {
      console.error("[Meta Pixel] Failed to track browser-side event:", err);
    }
  } else {
    console.warn("[Meta Pixel] window.fbq is not loaded. Skipping browser track.");
  }

  // 5. Fire Server-side Conversions API Event (skipped when browserOnly=true, e.g. Purchase sent from /api/submit-order)
  if (options?.browserOnly) {
    return;
  }
  try {
    const payload = {
      eventName,
      eventTime: Math.floor(Date.now() / 1000),
      eventId,
      eventParams,
      ...(testEventCode ? { test_event_code: testEventCode } : {}),
      userData: {
        ...userData,
        sourceUrl: typeof window !== "undefined" ? window.location.href : "https://coconuttreatsmore.com/",
        userAgent: typeof navigator !== "undefined" ? navigator.userAgent : '',
      }
    };

    fetch('/api/track', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload),
      keepalive: true
    })
    .then(async (res) => {
      if (res.ok) {
        console.log(`[Meta Conversions API] Event '${eventName}' sent to proxy successfully. ID: ${eventId}`);
      } else {
        const errData = await res.json().catch(() => ({}));
        console.debug("[Meta Conversions API] Server response warning:", errData);
      }
    })
    .catch((err) => {
      // Catch network-level issues silently so the app behavior remains smooth
      console.debug("[Meta Conversions API] API track proxy request deferred:", err.message);
    });
  } catch (err) {
    console.debug("[Meta Conversions API] Failed to invoke track proxy:", err);
  }
}
