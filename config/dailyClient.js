// Daily.co room provisioning. Requires DAILY_API_KEY in .env — get one free
// at https://dashboard.daily.co (Developers > API keys). Without it, room
// creation is skipped and meetings fall back to whatever meetingLink was
// manually provided (or none).

const DAILY_API_BASE = "https://api.daily.co/v1";

async function createRoom({ name, expiresAt }) {
  if (!process.env.DAILY_API_KEY) {
    console.warn("DAILY_API_KEY not configured; skipping Daily.co room creation");
    return null;
  }

  const response = await fetch(`${DAILY_API_BASE}/rooms`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.DAILY_API_KEY}`,
    },
    body: JSON.stringify({
      name, // must be URL-safe; caller is responsible for that
      privacy: "public", // anyone with the link can join — no separate Daily account needed
      properties: {
        exp: expiresAt ? Math.floor(expiresAt.getTime() / 1000) : undefined,
        enable_chat: true,
        enable_screenshare: true,
      },
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Daily.co room creation failed: ${response.status} ${errText}`);
  }

  return response.json(); // { name, url, ... }
}

async function deleteRoom(name) {
  if (!process.env.DAILY_API_KEY || !name) return null;

  const response = await fetch(`${DAILY_API_BASE}/rooms/${name}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${process.env.DAILY_API_KEY}` },
  });

  // 404 just means it's already gone — treat as success either way
  if (!response.ok && response.status !== 404) {
    const errText = await response.text();
    throw new Error(`Daily.co room deletion failed: ${response.status} ${errText}`);
  }
  return true;
}

module.exports = { createRoom, deleteRoom };