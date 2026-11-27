const express = require("express");
const router = express.Router();
const { authenticate, requirePermission } = require("../middleware/auth");
const upload = require("../middleware/upload");
const documentController = require("../controllers/documentController");

router.use(authenticate, requirePermission("nav.documents.view"));

router.post("/", upload.single("file"), documentController.upload);
router.get("/", documentController.list);
router.get("/:id", documentController.getOne);
router.get("/:id/download", documentController.download);
router.patch("/:id/read", documentController.markRead);
router.delete("/:id", documentController.remove);

module.exports = router;
