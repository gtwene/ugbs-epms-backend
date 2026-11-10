const express = require("express");
const router = express.Router();
const boardDocumentController = require("../controllers/boardDocumentController");
const { authenticate, requirePermission, requireBoardOversight } = require("../middleware/auth");
const upload = require("../middleware/upload");

router.use(authenticate);

router.post(
  "/upload",
  upload.single("file"),
  boardDocumentController.upload
);
router.get("/", requireBoardOversight("board.view", "HR", "DEPUTY_CEO", "CEO", "SUPER_ADMIN"), boardDocumentController.list);
router.delete("/:id", requirePermission("board.manage"), boardDocumentController.remove);

module.exports = router;