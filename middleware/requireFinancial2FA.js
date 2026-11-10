const { verify2FaToken } = require("../services/security2faService");

/**
 * Middleware that gates access to sensitive financial records (Vouchers & Payslips).
 * Requires a valid 2FA token issued via /api/security-2fa/verify-otp.
 */
function requireFinancial2FA(req, res, next) {
  if (!req.user || !req.user.id) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  const token =
    req.headers["x-security-2fa-token"] ||
    req.headers["x-2fa-token"] ||
    req.query.twoFactorToken;

  const verifiedPayload = verify2FaToken(token, req.user.id);

  if (!verifiedPayload) {
    return res.status(403).json({
      error: "Two-factor authentication (OTP) is required to access financial vouchers and payslips.",
      twoFactorRequired: true,
      code: "2FA_REQUIRED",
    });
  }

  req.isTwoFactorVerified = true;
  req.twoFactorPayload = verifiedPayload;
  next();
}

/**
 * Optional 2FA middleware — checks if 2FA token is present and valid,
 * setting req.isTwoFactorVerified without immediately blocking the request.
 * Useful for list endpoints where partial/masked data might be shown if unverified.
 */
function checkFinancial2FA(req, res, next) {
  if (!req.user || !req.user.id) {
    req.isTwoFactorVerified = false;
    return next();
  }

  const token =
    req.headers["x-security-2fa-token"] ||
    req.headers["x-2fa-token"] ||
    req.query.twoFactorToken;

  const verifiedPayload = verify2FaToken(token, req.user.id);
  req.isTwoFactorVerified = !!verifiedPayload;
  req.twoFactorPayload = verifiedPayload;
  next();
}

module.exports = {
  requireFinancial2FA,
  checkFinancial2FA,
};
