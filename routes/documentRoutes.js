const express = require("express");
const router = express.Router();
const { authenticate } = require("../middleware/auth");
const upload = require("../middleware/upload");
const documentController = require("../controllers/documentController");

router.post("/", authenticate, upload.single("file"), documentController.upload);
router.get("/", authenticate, documentController.list);
router.get("/:id", authenticate, documentController.getOne);
router.get("/:id/download", authenticate, documentController.download);
router.patch("/:id/read", authenticate, documentController.markRead);
router.delete("/:id", authenticate, documentController.remove);

module.exports = router;
