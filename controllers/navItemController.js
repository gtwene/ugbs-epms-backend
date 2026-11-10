const navItemService = require("../services/navItemService");

async function listAll(req, res) {
  try {
    const items = await navItemService.listAllNavItems();
    res.json(items);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

// What the Sidebar actually calls — any authenticated user, so it can
// build itself, same as it always could when the list was hardcoded.
async function listEnabled(req, res) {
  try {
    const items = await navItemService.listEnabledNavItems();
    res.json(items);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function create(req, res) {
  try {
    const item = await navItemService.createNavItem(req.body);
    res.status(201).json(item);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function update(req, res) {
  try {
    const item = await navItemService.updateNavItem(req.params.id, req.body);
    res.json(item);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function remove(req, res) {
  try {
    await navItemService.deleteNavItem(req.params.id);
    res.status(204).send();
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

module.exports = { listAll, listEnabled, create, update, remove };