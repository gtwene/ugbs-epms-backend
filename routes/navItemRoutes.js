const express = require("express");
const router = express.Router();
const navItemController = require("../controllers/navItemController");
const { authenticate, requireRole } = require("../middleware/auth");
const { validate } = require("../middleware/validate");

router.use(authenticate);

// The Sidebar itself calls this — every authenticated user needs it to
// build their own nav, same as when the list was hardcoded in the
// frontend.
router.get("/enabled", navItemController.listEnabled);

// Managing nav items — Super Admin only.
router.use(requireRole("SUPER_ADMIN"));

router.get("/", navItemController.listAll);
router.post("/", validate("createNavItem"), navItemController.create);
router.put("/:id", validate("updateNavItem"), navItemController.update);
router.delete("/:id", navItemController.remove);

module.exports = router;