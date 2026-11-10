const security2faService = require("../services/security2faService");

async function sendOtp(req, res) {
  try {
    const purpose = req.body.purpose || "FINANCIAL_2FA";
    const result = await security2faService.generateAndSendOtp(req.user.id, purpose);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function verifyOtp(req, res) {
  try {
    const purpose = req.body.purpose || "FINANCIAL_2FA";
    const result = await security2faService.verifyOtp(req.user.id, req.body.code, purpose);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function getStatus(req, res) {
  try {
    const token =
      req.headers["x-security-2fa-token"] ||
      req.headers["x-2fa-token"] ||
      req.query.twoFactorToken;

    const verified = security2faService.verify2FaToken(token, req.user.id);
    if (!verified) {
      return res.json({ verified: false, message: "No active 2FA session" });
    }

    const elapsedSeconds = Math.floor((Date.now() - verified.verifiedAt) / 1000);
    const totalDurationSeconds = 30 * 60;
    const remainingSeconds = Math.max(0, totalDurationSeconds - elapsedSeconds);

    res.json({
      verified: true,
      remainingSeconds,
      expiresAt: new Date(verified.verifiedAt + totalDurationSeconds * 1000).toISOString(),
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

module.exports = {
  sendOtp,
  verifyOtp,
  getStatus,
};
