const express = require("express");
const router = express.Router();
const kpiController = require("../controllers/kpiController");
const { authenticate, requirePermission, requireSupervisorOf } = require("../middleware/auth");
const { validate } = require("../middleware/validate");

router.use(authenticate);

// KRAs (Key Result Areas) — Performance Management Framework: Role ->
// KRA -> KPI -> Task. Gated by the same kpi.manage permission as
// defining KPIs/targets, since it's the same "configure someone's
// performance setup" activity.
router.post("/kras", requirePermission("kpi.manage"), validate("createKRA"), kpiController.createKRA);
router.get("/kras/me", kpiController.myKRAs);
router.get(
  "/kras/employee/:employeeId",
  requireSupervisorOf("employeeId", "HR", "DEPUTY_CEO", "CEO", "SUPER_ADMIN"),
  kpiController.krasForEmployee
);
router.put("/kras/:id", requirePermission("kpi.manage"), validate("updateKRA"), kpiController.updateKRA);
router.delete("/kras/:id", requirePermission("kpi.manage"), kpiController.deleteKRA);

// KPI definitions — kpi.manage covers both defining KPIs and setting/
// recording targets against them (matches the permission's own
// description). Supervisor now holds kpi.manage by default in the seed —
// preserves their existing ability to set targets/record actuals for
// their own reports, and makes it a real, delegable permission rather
// than a role name baked into the route.
router.post("/", requirePermission("kpi.manage"), validate("createKPI"), kpiController.createKPI);
router.put("/:id", requirePermission("kpi.manage"), validate("updateKPI"), kpiController.updateKPI);
router.get("/", kpiController.listKPIs);
router.delete("/:id", requirePermission("kpi.manage"), kpiController.deleteKPI);

router.post("/targets", requirePermission("kpi.manage"), validate("setTarget"), kpiController.setTarget);
router.post("/targets/actual", requirePermission("kpi.manage"), validate("recordActual"), kpiController.recordActual);
router.get("/targets/me", kpiController.myTargets);
router.get(
  "/targets/employee/:employeeId",
  requireSupervisorOf("employeeId", "HR", "DEPUTY_CEO", "CEO", "SUPER_ADMIN"),
  kpiController.targetsForEmployee
);
router.get("/targets/employee/:employeeId/:period/summary", kpiController.employeeScoreSummary);
router.delete("/targets/:id", requirePermission("kpi.manage"), kpiController.deleteTarget);

module.exports = router;