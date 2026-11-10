// Uses Mailtrap's HTTP Sending API instead of SMTP.
// SMTP (port 587/465) is blocked on many hosted platforms including Render's
// free/starter tiers. The HTTP API runs over HTTPS (port 443) which is never
// blocked, making it reliable anywhere.
//
// Required env vars:
//   MAILTRAP_API_TOKEN   — your Mailtrap API token (same value as SMTP_PASS)
//   EMAIL_FROM           — sender address  e.g. no-reply@gtdc.gov.gh
//   EMAIL_FROM_NAME      — display name    e.g. "GTDC EPPMS"  (optional)
//
// Legacy SMTP vars (SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS) are no
// longer used — you can remove them from Render's env, but leaving them
// won't cause any harm.

const MAILTRAP_API_URL = "https://send.api.mailtrap.io/api/send";

function resolveFromAddress() {
  const email = process.env.EMAIL_FROM || "no-reply@gtdc.gov.gh";
  const name  = process.env.EMAIL_FROM_NAME || "GTDC EPPMS";
  return { email, name };
}

async function sendEmail({ to, subject, text, html }) {
  const token = process.env.MAILTRAP_API_TOKEN;

  if (!token) {
    console.warn("MAILTRAP_API_TOKEN not set; skipping email to", to);
    return null;
  }

  const from = resolveFromAddress();

  const payload = {
    from,
    to: [{ email: to }],
    subject,
    text,
    ...(html ? { html } : {}),
  };

  const res = await fetch(MAILTRAP_API_URL, {
    method:  "POST",
    headers: {
      "Authorization": `Bearer ${token}`,
      "Content-Type":  "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "(no body)");
    throw new Error(`Mailtrap API error ${res.status}: ${body}`);
  }

  return res.json();
}

module.exports = { sendEmail };