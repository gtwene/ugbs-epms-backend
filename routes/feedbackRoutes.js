const express = require("express");
const router = express.Router();
const feedbackService = require("../services/feedbackService");
const { authenticate, requireRoleOrPermission } = require("../middleware/auth");
const upload = require("../middleware/upload");

router.use(authenticate);

const canUseFeedback = (req, res, next) => {
  if (!req.user) return res.status(401).json({ error: "Not authenticated" });
  const perms = req.user.permissions || [];
  if (
    ["SUPER_ADMIN", "SCHOOL_ADMIN", "COURSE_REP", "CEO", "DEPUTY_CEO", "HR"].includes(req.user.role) ||
    perms.includes("feedback.submit") ||
    perms.includes("feedback.manage")
  ) {
    return next();
  }
  return res.status(403).json({ error: "Insufficient permissions" });
};

const canManage = requireRoleOrPermission(["SCHOOL_ADMIN", "CEO", "DEPUTY_CEO", "HR"], "feedback.manage");

// Feedback tickets
router.get("/", canUseFeedback, async (req, res) => {
  try {
    const data = await feedbackService.listFeedback(req.query, req.user);
    res.json(data);
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

router.post("/", canUseFeedback, upload.single("photo"), async (req, res) => {
  try {
    const created = await feedbackService.createFeedback(req.body || {}, req.file, req.user);
    res.status(201).json(created);
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

router.put("/:id/decision", canManage, async (req, res) => {
  try {
    const updated = await feedbackService.updateFeedbackDecision(req.params.id, req.body || {}, req.user);
    res.json(updated);
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

router.delete("/:id", canUseFeedback, async (req, res) => {
  try {
    const result = await feedbackService.deleteFeedback(req.params.id, req.user);
    res.json(result);
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

// School Administrator / Receiver setup endpoints
router.get("/receivers", canUseFeedback, async (req, res) => {
  try {
    res.json(await feedbackService.listReceivers());
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

router.get("/staff-candidates", canManage, async (req, res) => {
  try {
    res.json(await feedbackService.listStaffCandidates());
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

router.post("/receivers", canManage, async (req, res) => {
  try {
    const saved = await feedbackService.upsertReceiver(req.body || {});
    res.status(201).json(saved);
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

router.delete("/receivers/:id", canManage, async (req, res) => {
  try {
    res.json(await feedbackService.removeReceiver(req.params.id));
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

module.exports = router;
