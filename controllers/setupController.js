const setupService = require("../services/setupService");

async function createDepartment(req, res) {
  try {
    const department = await setupService.createDepartment(req.body);
    res.status(201).json(department);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function listDepartments(req, res) {
  try {
    const departments = await setupService.listDepartments();
    res.json(departments);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function createOfficeLocation(req, res) {
  try {
    const location = await setupService.createOfficeLocation(req.body);
    res.status(201).json(location);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function listOfficeLocations(req, res) {
  try {
    const locations = await setupService.listOfficeLocations();
    res.json(locations);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function updateOfficeLocation(req, res) {
  try {
    const location = await setupService.updateOfficeLocation(req.params.id, req.body);
    res.json(location);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function deleteOfficeLocation(req, res) {
  try {
    const result = await setupService.deleteOfficeLocation(req.params.id);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

module.exports = {
  createDepartment,
  listDepartments,
  createOfficeLocation,
  listOfficeLocations,
  updateOfficeLocation,
  deleteOfficeLocation,
};
