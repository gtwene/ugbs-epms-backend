const express = require("express");
const router = express.Router();
const security2faController = require("../controllers/security2faController");
const { authenticate } = require("../middleware/auth");

router.use(authenticate);

router.post("/send-otp", security2faController.sendOtp);
router.post("/verify-otp", security2faController.verifyOtp);
router.get("/status", security2faController.getStatus);

module.exports = router;
