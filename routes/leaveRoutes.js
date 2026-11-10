const express = require("express");
const router = express.Router();
const leaveController = require("../controllers/leaveController");
const { authenticate, requireRole } = require("../middleware/auth");
const { validate } = require("../middleware/validate");
const upload = require("../middleware/upload");

router.use(authenticate);

router.post("/evidence/upload", upload.single("file"), leaveController.uploadEvidence); // item 8
router.post("/", validate("leaveRequest"), leaveController.requestLeave);
router.put("/:id", validate("updateLeaveRequest"), leaveController.updateLeaveRequest);
router.get("/me", leaveController.myLeaveRequests);
router.get("/me/balance", leaveController.myLeaveBalance); // item 7
router.get("/all", requireRole("CEO", "SUPER_ADMIN"), leaveController.allLeaveRequests); // item 7: CEO always sees everything
router.post("/approval/:approvalId/recommend", validate("recommendLeave"), leaveController.recommend); // item 7

module.exports = router;