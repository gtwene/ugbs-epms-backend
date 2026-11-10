const express = require("express");
const router = express.Router();
const setupController = require("../controllers/setupController");
const { authenticate, requirePermission } = require("../middleware/auth");

router.use(authenticate);

router.post("/departments", requirePermission("org.config.manage"), setupController.createDepartment);
router.get("/departments", setupController.listDepartments);

router.post("/office-locations", requirePermission("org.config.manage"), setupController.createOfficeLocation);
router.get("/office-locations", setupController.listOfficeLocations);
router.put("/office-locations/:id", requirePermission("org.config.manage"), setupController.updateOfficeLocation);
router.delete("/office-locations/:id", requirePermission("org.config.manage"), setupController.deleteOfficeLocation);

module.exports = router;