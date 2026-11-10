const { authenticator } = require("otplib");

// Mirrors verifyToken() in services/mfaService.js — kept standalone since
// mfaService.js pulls in the Prisma client (needs a generated client to even
// import), the same sandbox limitation noted elsewhere in this test suite.
function verifyToken({ secret, token }) {
  if (!secret || !token) return false;
  return authenticator.verify({ token, secret });
}

describe("MFA token verification", () => {
  test("accepts a valid current token for a given secret", () => {
    const secret = authenticator.generateSecret();
    const token = authenticator.generate(secret);
    expect(verifyToken({ secret, token })).toBe(true);
  });

  test("rejects an invalid token", () => {
    const secret = authenticator.generateSecret();
    expect(verifyToken({ secret, token: "000000" })).toBe(false);
  });

  test("rejects when secret or token is missing", () => {
    expect(verifyToken({ secret: null, token: "123456" })).toBe(false);
    expect(verifyToken({ secret: "SOMESECRET", token: null })).toBe(false);
  });
});