const express = require("express");
const router = express.Router();
const projectController = require("../controllers/projectController");
const { authenticate } = require("../middleware/auth");
const { validate } = require("../middleware/validate");

router.use(authenticate);

router.post("/", validate("createProject"), projectController.create);
router.put("/:id", validate("updateProject"), projectController.update);
router.get("/", projectController.listMine); // "My Team" -> projects I lead/belong to, or all for CEO/Super Admin
router.get("/:id", projectController.getOne);
router.post("/:id/members", validate("addProjectMember"), projectController.addMember);
router.delete("/:id/members/:employeeId", projectController.removeMember);
router.put("/:id/leader", validate("reassignLeader"), projectController.reassignLeader); // item 3
router.post("/:id/archive", projectController.archive);
router.post("/:id/activate", projectController.activate); // item 4

// Fundraising contributions — any authenticated employee or board member
// can pledge; only a project leader/CEO/Super Admin/Board Chairman marks
// a pledge as paid.
router.post("/:id/contributions", validate("pledgeContribution"), projectController.pledge);
router.get("/:id/contributions", projectController.listContributions);
router.post("/contributions/:contributionId/paid", projectController.markPaid);

module.exports = router;