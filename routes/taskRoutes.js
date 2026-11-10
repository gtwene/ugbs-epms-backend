const express = require("express");
const router = express.Router();
const taskController = require("../controllers/taskController");
const { authenticate, requireSupervisorOf } = require("../middleware/auth");
const upload = require("../middleware/upload");
const { validate } = require("../middleware/validate");

router.use(authenticate);

router.post("/", validate("createTask"), taskController.create);
router.put("/:id", validate("updateTask"), taskController.update);
router.delete("/:id", taskController.remove);
router.post("/:id/start", taskController.start);
router.put("/:id/progress", validate("updateTaskProgress"), taskController.updateProgress);
router.put("/:id/execution-progress", validate("updateTaskProgress"), taskController.updateExecutionProgress);
router.post("/:id/complete", taskController.complete);
router.post("/evidence", taskController.addEvidence); // pass a fileUrl directly (already hosted elsewhere)
router.post("/evidence/upload", upload.single("file"), taskController.uploadEvidence); // multipart upload -> Cloudinary
router.post("/evidence/upload-multiple", upload.array("files", 10), taskController.uploadMultipleEvidence); // multiple files upload
router.delete("/evidence/:evidenceId", taskController.deleteEvidence);
router.post("/submit", validate("submitTask"), taskController.submit);
router.get("/me", taskController.myTasks);
// Employee detail page — same access rule as /reports/tasks/:employeeId:
// that employee's actual supervisor, or HR-tier and above.
router.get(
  "/employee/:employeeId",
  requireSupervisorOf("employeeId", "HR", "DEPUTY_CEO", "CEO", "SUPER_ADMIN"),
  taskController.tasksForEmployee
);
router.get("/project/:projectId", taskController.tasksForProject); // item 1 — membership checked in the service
router.get("/assigned-by-me", taskController.assignedByMe);
router.post("/:id/updates", validate("addTaskUpdate"), taskController.addUpdate);

module.exports = router;