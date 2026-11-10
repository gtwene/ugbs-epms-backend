const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const prisma = require("../config/prisma");
const { sendEmail } = require("../config/mailer");
const { sendSMS } = require("../config/smsGateway");

const JWT_SECRET = process.env.JWT_SECRET || "ugbs-jwt-secret-key-change-in-production";
const OTP_EXPIRY_MINUTES = 10;
const TOKEN_EXPIRY_MINUTES = 30; // 30 minutes active 2FA session

function maskEmail(email) {
  if (!email || !email.includes("@")) return "registered email";
  const [user, domain] = email.split("@");
  if (user.length <= 2) return `${user[0]}***@${domain}`;
  return `${user.slice(0, 2)}***${user.slice(-1)}@${domain}`;
}

function maskPhone(phone) {
  if (!phone) return "registered phone";
  const clean = String(phone).trim();
  if (clean.length <= 4) return "••• " + clean;
  return `••• ••• ${clean.slice(-4)}`;
}

/**
 * Generate a 6-digit OTP, persist it, and dispatch via Email, SMS, and in-app Notification
 */
async function generateAndSendOtp(employeeId, purpose = "FINANCIAL_2FA") {
  const employee = await prisma.employee.findUnique({
    where: { id: Number(employeeId) },
    select: { id: true, firstName: true, lastName: true, email: true, phone: true },
  });
  if (!employee) throw new Error("Employee not found");

  // Invalidate any existing unused OTPs for this employee & purpose
  await prisma.securityOtp.updateMany({
    where: {
      employeeId: employee.id,
      purpose,
      used: false,
    },
    data: { used: true },
  });

  // Generate 6-digit numeric code
  const code = String(crypto.randomInt(100000, 999999));
  const expiresAt = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000);

  // Save new OTP
  await prisma.securityOtp.create({
    data: {
      employeeId: employee.id,
      purpose,
      code,
      expiresAt,
      used: false,
    },
  });

  const subject = "UGBS Security Verification Code (2FA)";
  const textMessage = `Hello ${employee.firstName},\n\nYour UGBS Two-Factor Authentication (2FA) verification code for accessing financial vouchers and confidential payslips is: ${code}\n\nThis code will expire in ${OTP_EXPIRY_MINUTES} minutes. Do not share this code with anyone.`;
  const htmlMessage = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 12px; background-color: #ffffff;">
      <div style="text-align: center; margin-bottom: 20px;">
        <h2 style="color: #3b2a6e; margin: 0; text-transform: uppercase; font-size: 20px; letter-spacing: 1px;">University of Ghana Business School</h2>
        <p style="color: #6b7280; font-size: 13px; margin-top: 4px;">Security &amp; Financial Access Control (2FA)</p>
      </div>
      <div style="background-color: #f9fafb; border: 1px dashed #3b2a6e; border-radius: 8px; padding: 20px; text-align: center; margin: 24px 0;">
        <span style="display: block; font-size: 12px; color: #4b5563; font-weight: bold; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 8px;">Your One-Time Passcode (OTP)</span>
        <span style="display: block; font-size: 32px; font-weight: 800; letter-spacing: 6px; color: #281c4f; font-family: monospace;">${code}</span>
        <span style="display: block; font-size: 12px; color: #9ca3af; margin-top: 8px;">Valid for ${OTP_EXPIRY_MINUTES} minutes</span>
      </div>
      <p style="font-size: 14px; color: #374151; line-height: 1.5;">
        This code was requested to authenticate access to <strong>Payment Vouchers</strong> and <strong>Confidential Payslips</strong>.
      </p>
      <p style="font-size: 13px; color: #6b7280; line-height: 1.4;">
        If you did not request this verification code, please inform the IT / Systems Administrator immediately.
      </p>
      <div style="margin-top: 24px; padding-top: 16px; border-top: 1px solid #e5e7eb; font-size: 11px; color: #9ca3af; text-align: center;">
        &copy; ${new Date().getFullYear()} UGBS EPPMS Enterprise Portal. All rights reserved.
      </div>
    </div>
  `;

  // Dispatch via all active notification channels concurrently
  const tasks = [];

  if (employee.email) {
    tasks.push(
      sendEmail({
        to: employee.email,
        subject,
        text: textMessage,
        html: htmlMessage,
      }).catch((err) => console.warn("2FA Email dispatch warning:", err.message))
    );
  }

  if (employee.phone) {
    tasks.push(
      sendSMS({
        to: employee.phone,
        message: `UGBS 2FA Code: ${code}. Valid for ${OTP_EXPIRY_MINUTES}m for Voucher & Payslip access. Do not share.`,
      }).catch((err) => console.warn("2FA SMS dispatch warning:", err.message))
    );
  }

  // Also create an in-app notification so user can see it in portal
  tasks.push(
    prisma.notification
      .create({
        data: {
          employeeId: employee.id,
          title: "Security Verification Code (2FA)",
          message: `Your one-time code for Voucher and Payslip access is ${code}. Valid for ${OTP_EXPIRY_MINUTES} minutes.`,
        },
      })
      .catch((err) => console.warn("In-app 2FA notification error:", err.message))
  );

  await Promise.allSettled(tasks);

  return {
    success: true,
    message: `Security code sent to your registered contact channels (${maskEmail(employee.email)} and ${maskPhone(employee.phone)}).`,
    maskedEmail: maskEmail(employee.email),
    maskedPhone: maskPhone(employee.phone),
    // Expose debugCode in non-production environments for automated testing & development convenience
    debugCode: process.env.NODE_ENV !== "production" ? code : undefined,
  };
}

/**
 * Verify submitted OTP and generate a signed 2FA session token
 */
async function verifyOtp(employeeId, code, purpose = "FINANCIAL_2FA") {
  if (!code || String(code).trim().length === 0) {
    throw new Error("Please enter the 6-digit verification code");
  }

  const cleanCode = String(code).trim();

  // Find valid OTP
  const otpRecord = await prisma.securityOtp.findFirst({
    where: {
      employeeId: Number(employeeId),
      purpose,
      code: cleanCode,
      used: false,
      expiresAt: { gt: new Date() },
    },
    orderBy: { createdAt: "desc" },
  });

  if (!otpRecord) {
    throw new Error("Invalid or expired verification code. Please request a new code.");
  }

  // Mark OTP as used
  await prisma.securityOtp.update({
    where: { id: otpRecord.id },
    data: { used: true },
  });

  // Issue 2FA JWT session token
  const token = jwt.sign(
    {
      employeeId: Number(employeeId),
      purpose,
      verifiedAt: Date.now(),
    },
    JWT_SECRET,
    { expiresIn: `${TOKEN_EXPIRY_MINUTES}m` }
  );

  return {
    verified: true,
    token,
    expiresInSeconds: TOKEN_EXPIRY_MINUTES * 60,
    expiresAt: new Date(Date.now() + TOKEN_EXPIRY_MINUTES * 60 * 1000).toISOString(),
  };
}

/**
 * Verify whether an incoming 2FA token is valid for the given employee
 */
function verify2FaToken(token, employeeId) {
  if (!token) return null;
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    if (decoded && Number(decoded.employeeId) === Number(employeeId)) {
      return decoded;
    }
    return null;
  } catch (err) {
    return null;
  }
}

module.exports = {
  generateAndSendOtp,
  verifyOtp,
  verify2FaToken,
};
