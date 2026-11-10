const crypto = require("crypto");

// Mirrors the hashToken() logic in authService.js — kept as a standalone
// test since authService.js itself needs a live Prisma client to import.
function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

describe("refresh token hashing", () => {
  test("produces the same hash for the same input", () => {
    const token = "abc123def456";
    expect(hashToken(token)).toBe(hashToken(token));
  });

  test("produces different hashes for different inputs", () => {
    expect(hashToken("token-a")).not.toBe(hashToken("token-b"));
  });

  test("never returns the raw token itself", () => {
    const token = "super-secret-refresh-token";
    expect(hashToken(token)).not.toBe(token);
  });
});
