const express = require("express");
const router = express.Router();
const tourController = require("../controllers/tourController");
const { authenticate } = require("../middleware/auth");
const upload = require("../middleware/upload");

router.use(authenticate);

// Fleet & Drivers lookup (for creating/editing tours)
router.get("/fleet-drivers", tourController.getFleetAndDrivers);

// Media upload for driver / vehicle image
router.post("/upload-media", upload.single("file"), tourController.uploadMedia);

// Metrics & Aggregations
router.get("/metrics", tourController.getMetrics);

// Booking CRUD
router.get("/", tourController.list);
router.get("/:id", tourController.getById);
router.post("/", tourController.create);
router.put("/:id", tourController.update);
router.delete("/:id", tourController.remove);

module.exports = router;
