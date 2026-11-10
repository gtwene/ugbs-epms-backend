const express = require("express");
const router = express.Router();
const notificationController = require("../controllers/notificationController");
const { authenticate } = require("../middleware/auth");

router.use(authenticate);

router.get("/me", notificationController.myNotifications);
router.put("/:id/read", notificationController.markRead);

module.exports = router;
