const express = require("express");
const router = express.Router();
const approvalController = require("../controllers/approvalController");
const { authenticate } = require("../middleware/auth");
const { validate } = require("../middleware/validate");

router.use(authenticate);

router.get("/pending", approvalController.pending);
router.get("/history", approvalController.history);
router.post("/act", validate("approvalAct"), approvalController.act);

module.exports = router;