const express = require("express");
const router = express.Router();
const authController = require("../controllers/authController");
const { validate } = require("../middleware/validate");
const { authenticate, requirePermission } = require("../middleware/auth");
const rateLimit = require("express-rate-limit");

// Basic brute-force protection on login
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10,
  message: { error: "Too many login attempts. Please try again later." },
});

// Onboarding is Super Admin only by default — Super Admin can delegate this
// specific right by granting the "employees.manage" permission to another
// role via /admin/roles/:id/permissions. requirePermission() always lets
// SUPER_ADMIN through regardless of assigned permissions.
router.post(
  "/register",
  authenticate,
  requirePermission("employees.manage"),
  validate("register"),
  authController.register
);
router.post("/login", loginLimiter, validate("login"), authController.login);
router.post("/refresh", validate("refreshToken"), authController.refresh);
router.post("/logout", validate("refreshToken"), authController.logout);
router.post("/change-password", authenticate, validate("changePassword"), authController.changePassword);

module.exports = router;