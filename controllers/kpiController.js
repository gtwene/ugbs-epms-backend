const kpiService = require("../services/kpiService");

async function createKRA(req, res) {
  try {
    const kra = await kpiService.createKRA(req.body);
    res.status(201).json(kra);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function updateKRA(req, res) {
  try {
    const kra = await kpiService.updateKRA({ kraId: req.params.id, ...req.body });
    res.json(kra);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function deleteKRA(req, res) {
  try {
    await kpiService.deleteKRA(req.params.id);
    res.status(204).end();
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function myKRAs(req, res) {
  try {
    const kras = await kpiService.getKRAsForEmployee(req.user.id);
    res.json(kras);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function krasForEmployee(req, res) {
  try {
    const kras = await kpiService.getKRAsForEmployee(req.params.employeeId);
    res.json(kras);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function createKPI(req, res) {
  try {
    const kpi = await kpiService.createKPI(req.body);
    res.status(201).json(kpi);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function updateKPI(req, res) {
  try {
    const kpi = await kpiService.updateKPI({ kpiId: req.params.id, ...req.body });
    res.json(kpi);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function listKPIs(req, res) {
  try {
    const kpis = await kpiService.listKPIs();
    res.json(kpis);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function deleteKPI(req, res) {
  try {
    await kpiService.deleteKPI(req.params.id);
    res.status(204).end();
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function deleteTarget(req, res) {
  try {
    await kpiService.deleteTarget(req.params.id);
    res.status(204).end();
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function setTarget(req, res) {
  try {
    const target = await kpiService.setTarget(req.body);
    res.status(201).json(target);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function recordActual(req, res) {
  try {
    const target = await kpiService.recordActual(req.body);
    res.json(target);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function myTargets(req, res) {
  try {
    const targets = await kpiService.getTargetsForEmployee(req.user.id, req.query);
    res.json(targets);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function targetsForEmployee(req, res) {
  try {
    const targets = await kpiService.getTargetsForEmployee(req.params.employeeId, req.query);
    res.json(targets);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function employeeScoreSummary(req, res) {
  try {
    const { employeeId, period } = req.params;
    const summary = await kpiService.getEmployeeScoreSummary(employeeId, period);
    res.json(summary);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

module.exports = {
  createKRA,
  updateKRA,
  deleteKRA,
  myKRAs,
  krasForEmployee,
  createKPI,
  updateKPI,
  listKPIs,
  deleteKPI,
  setTarget,
  deleteTarget,
  recordActual,
  myTargets,
  targetsForEmployee,
  employeeScoreSummary,
};
