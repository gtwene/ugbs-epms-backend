const { authenticator } = require("otplib");
const QRCode = require("qrcode");
const prisma = require("../config/prisma");

// Step 1 of enrollment: generate a secret and a QR code the board member
// scans with an authenticator app (Google Authenticator, Authy, 1Password, etc.)
async function beginEnrollment(boardMemberId) {
  const boardMember = await prisma.boardMember.findUnique({ where: { id: Number(boardMemberId) } });
  if (!boardMember) throw new Error("Board member not found");

  const secret = authenticator.generateSecret();
  const otpauthUrl = authenticator.keyuri(boardMember.email, "UGBS Board", secret);
  const qrCodeDataUrl = await QRCode.toDataURL(otpauthUrl);

  // Store the secret now, but mfaEnabled stays false until they confirm
  // with a real code from their app (see confirmEnrollment).
  await prisma.boardMember.update({ where: { id: boardMember.id }, data: { mfaSecret: secret } });

  return { qrCodeDataUrl, secret }; // secret also returned for manual entry if QR scanning isn't possible
}

// Step 2: board member enters a code from their app to prove enrollment worked
async function confirmEnrollment({ boardMemberId, token }) {
  const boardMember = await prisma.boardMember.findUnique({ where: { id: Number(boardMemberId) } });
  if (!boardMember || !boardMember.mfaSecret) throw new Error("No MFA enrollment in progress");

  const valid = authenticator.verify({ token, secret: boardMember.mfaSecret });
  if (!valid) throw new Error("Invalid code — check your authenticator app and try again");

  return prisma.boardMember.update({ where: { id: boardMember.id }, data: { mfaEnabled: true } });
}

async function disableMfa(boardMemberId) {
  return prisma.boardMember.update({
    where: { id: Number(boardMemberId) },
    data: { mfaEnabled: false, mfaSecret: null },
  });
}

// Used during login — verifies a code against an already-enrolled secret.
function verifyToken({ secret, token }) {
  if (!secret || !token) return false;
  return authenticator.verify({ token, secret });
}

module.exports = { beginEnrollment, confirmEnrollment, disableMfa, verifyToken };