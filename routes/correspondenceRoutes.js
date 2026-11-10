const express = require("express");
const router = express.Router();
const correspondenceController = require("../controllers/correspondenceController");
const { authenticate, requirePermission } = require("../middleware/auth");
const { validate } = require("../middleware/validate");
const upload = require("../middleware/upload");

router.use(authenticate);

// Shared list — anyone who can log or assign correspondence sees it all;
// the two permissions are checked together so either side of the
// workflow (Exec Sec or CEO) can open the same view.
router.get(
  "/",
  (req, res, next) => {
    const perms = req.user.permissions || [];
    if (req.user.role === "SUPER_ADMIN" || perms.includes("correspondence.manage") || perms.includes("correspondence.assign")) {
      return next();
    }
    return res.status(403).json({ error: "You don't have access to correspondence" });
  },
  correspondenceController.list
);

router.post("/", requirePermission("correspondence.manage"), upload.single("file"), validate("logCorrespondence"), correspondenceController.log);
router.put("/:id", requirePermission("correspondence.manage"), validate("updateCorrespondence"), correspondenceController.update);
router.post("/:id/submit", requirePermission("correspondence.manage"), correspondenceController.submit);
router.post("/:id/assign", requirePermission("correspondence.assign"), validate("assignCorrespondence"), correspondenceController.assign);

module.exports = router;