const express = require("express");
const router = express.Router();
const scheduleController = require("../controllers/scheduleController");
const { authenticate, requirePermission, requireRole } = require("../middleware/auth");
const { validate } = require("../middleware/validate");
const upload = require("../middleware/upload");

router.use(authenticate);
router.use(requirePermission("ceo-schedule.manage")); // whole feature — Rachel and the CEO, nobody else by default

router.get("/settings", scheduleController.getSettings);
router.put("/settings", requireRole("SUPER_ADMIN", "CEO"), scheduleController.updateSettings);

router.get("/", scheduleController.list);
router.post("/", upload.single("file"), validate("createScheduleItem"), scheduleController.create);
router.put("/:id", upload.single("file"), validate("updateScheduleItem"), scheduleController.update);
router.delete("/:id", scheduleController.remove);

module.exports = router;