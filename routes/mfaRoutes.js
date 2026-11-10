const express = require("express");
const router = express.Router();
const mfaController = require("../controllers/mfaController");
const { authenticate, requireBoardMember } = require("../middleware/auth");
const { validate } = require("../middleware/validate");

router.use(authenticate, requireBoardMember);

router.post("/enroll/begin", mfaController.beginEnrollment);
router.post("/enroll/confirm", validate("mfaConfirm"), mfaController.confirmEnrollment);
router.post("/disable", mfaController.disable);

module.exports = router;