const crypto = require("crypto");

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 16; // 128-bit IV for AES-GCM
const PREFIX = "enc:gcm:";

// Derive a consistent 32-byte key from environment or fallback
function getMasterKey() {
  const secret =
    process.env.ENCRYPTION_KEY ||
    process.env.JWT_SECRET ||
    "gtdc-financial-voucher-encryption-master-secret-key-32b";
  return crypto.scryptSync(secret, "gtdc-vault-salt", 32);
}

/**
 * Encrypt a plaintext string using AES-256-GCM.
 * Safe against double-encryption.
 */
function encrypt(plainText) {
  if (plainText === null || plainText === undefined || plainText === "") {
    return plainText;
  }
  const str = String(plainText).trim();
  if (str.startsWith(PREFIX)) {
    return str; // already encrypted
  }

  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, getMasterKey(), iv);

  let encrypted = cipher.update(str, "utf8", "hex");
  encrypted += cipher.final("hex");
  const authTag = cipher.getAuthTag().toString("hex");

  return `${PREFIX}${iv.toString("hex")}:${authTag}:${encrypted}`;
}

/**
 * Decrypt an AES-256-GCM ciphertext.
 * Gracefully returns original string if not encrypted (backward compatibility).
 */
function decrypt(cipherText) {
  if (cipherText === null || cipherText === undefined || cipherText === "") {
    return cipherText;
  }
  const str = String(cipherText).trim();
  if (!str.startsWith(PREFIX)) {
    return str; // not encrypted, return plain text
  }

  try {
    const raw = str.slice(PREFIX.length);
    const [ivHex, authTagHex, encryptedHex] = raw.split(":");
    if (!ivHex || !authTagHex || !encryptedHex) {
      return str;
    }

    const iv = Buffer.from(ivHex, "hex");
    const authTag = Buffer.from(authTagHex, "hex");
    const decipher = crypto.createDecipheriv(ALGORITHM, getMasterKey(), iv);
    decipher.setAuthTag(authTag);

    let decrypted = decipher.update(encryptedHex, "hex", "utf8");
    decrypted += decipher.final("utf8");
    return decrypted;
  } catch (err) {
    console.error("Decryption failed for ciphertext:", err.message);
    return "[Encrypted Information]";
  }
}

/**
 * Mask account number for safe display when unauthorized:
 * e.g., "0123456789" -> "•••• •••• 6789"
 */
function maskAccountNumber(acc) {
  if (!acc) return "N/A";
  const decrypted = decrypt(acc);
  if (!decrypted) return "N/A";
  const clean = String(decrypted).trim();
  if (clean.length <= 4) return "•••• " + clean;
  const last4 = clean.slice(-4);
  return `•••• •••• ${last4}`;
}

/**
 * Mask cheque number:
 * e.g., "CHQ-987654" -> "•••• 7654"
 */
function maskChequeNumber(cheque) {
  if (!cheque) return "N/A";
  const decrypted = decrypt(cheque);
  if (!decrypted) return "N/A";
  const clean = String(decrypted).trim();
  if (clean.length <= 4) return "•••• " + clean;
  const last4 = clean.slice(-4);
  return `•••• ${last4}`;
}

module.exports = {
  encrypt,
  decrypt,
  maskAccountNumber,
  maskChequeNumber,
};
