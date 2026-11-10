const express = require("express");
const router = express.Router();
const boardAuthController = require("../controllers/boardAuthController");
const { validate } = require("../middleware/validate");
const rateLimit = require("express-rate-limit");

// Same brute-force protection pattern as /auth/login
const boardLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: { error: "Too many login attempts. Please try again later." },
});

router.post("/login", boardLoginLimiter, validate("boardLogin"), boardAuthController.login);

// /auth/refresh and /auth/logout already work for board principals too —
// authService.refresh()/logout() branch on whichever field the stored
// RefreshToken record has set, so no separate board-specific routes needed.

module.exports = router;