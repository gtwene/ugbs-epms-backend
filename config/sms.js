// mNotify SMS Service
// Sends SMS via the modern mNotify v2 REST API (https://api.mnotify.com/api/sms/quick).
//
// Required env vars:
//   MNOTIFY_API_KEY   — your mNotify API v2.0 key
//   MNOTIFY_SENDER_ID — your approved sender ID (e.g. "GTDC-EPMS")
//                       defaults to "GTDC-EPMS" if not set
//
// If MNOTIFY_API_KEY is not set the function skips silently so the app
// works normally before you add the key.

const MNOTIFY_API_URL = "https://api.mnotify.com/api/sms/quick";

/**
 * Send an SMS via mNotify v2 API.
 * @param {object} opts
 * @param {string} opts.to             - Recipient phone number (Ghana local or international format)
 * @param {string} [opts.msg]          - Message text
 * @param {string} [opts.message]      - Alternative message text field
 * @param {string} [opts.sender]       - Optional custom sender ID
 */
async function sendSms({ to, msg, message, sender }) {
  const key = process.env.MNOTIFY_API_KEY;
  const senderId = sender || process.env.MNOTIFY_SENDER_ID || "GTDC-EPMS";
  const messageText = msg || message;

  if (!key) {
    console.warn("MNOTIFY_API_KEY not set; skipping SMS to", to);
    return null;
  }

  if (!to) {
    console.warn("sendSms: no phone number provided, skipping.");
    return null;
  }

  if (!messageText) {
    console.warn("sendSms: no message text provided, skipping.");
    return null;
  }

  const normalised = normaliseGhanaPhone(to);
  if (!normalised) {
    console.warn("sendSms: could not normalise phone number:", to);
    return null;
  }

  const url = `${MNOTIFY_API_URL}?key=${encodeURIComponent(key)}`;

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      recipient: [normalised],
      sender: senderId,
      message: messageText,
      is_schedule: false,
    }),
  });

  const data = await res.json().catch(() => null);

  if (!res.ok) {
    const errMsg = data?.error || data?.message || (data?.errors ? JSON.stringify(data.errors) : `HTTP ${res.status}`);
    throw new Error(`mNotify error: ${errMsg}`);
  }

  if (data && data.status && data.status !== "success") {
    throw new Error(`mNotify error: ${data.message || data.error || JSON.stringify(data)}`);
  }

  return data;
}

/**
 * Convert a local Ghana number (0244...) to international format (233244...).
 * Passes through numbers already in international format.
 * Returns null if the number looks invalid.
 */
function normaliseGhanaPhone(phone) {
  if (!phone) return null;
  const digits = String(phone).replace(/\D/g, ""); // strip non-digits

  if (digits.startsWith("233") && digits.length === 12) return digits; // already 233XXXXXXXXX
  if (digits.startsWith("0")   && digits.length === 10) return "233" + digits.slice(1); // 0XXXXXXXXX → 233XXXXXXXXX
  if (digits.length === 9)                               return "233" + digits; // XXXXXXXXX (no leading 0)
  if (digits.length >= 10 && digits.length <= 15)        return digits; // other international formats

  return null; // unrecognised format
}

module.exports = {
  sendSms,
  sendSMS: sendSms,
  normaliseGhanaPhone,
};
