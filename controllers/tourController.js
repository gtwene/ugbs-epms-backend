const tourService = require("../services/tourService");

async function list(req, res) {
  try {
    const result = await tourService.listBookings(req.query);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function getById(req, res) {
  try {
    const result = await tourService.getBookingById(req.params.id);
    res.json(result);
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
}

async function create(req, res) {
  try {
    const result = await tourService.createBooking(req.body, req.user?.id);
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function update(req, res) {
  try {
    const result = await tourService.updateBooking(req.params.id, req.body);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function remove(req, res) {
  try {
    await tourService.deleteBooking(req.params.id);
    res.json({ message: "Tour booking deleted successfully" });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function getFleetAndDrivers(req, res) {
  try {
    const result = await tourService.getFleetAndDrivers();
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function uploadMedia(req, res) {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "No file uploaded" });
    }
    const folder = req.body.folder || "tours";
    const url = await tourService.uploadMedia(req.file.buffer, req.file.mimetype, folder);
    res.json({ url });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

async function getMetrics(req, res) {
  try {
    const result = await tourService.getTourMetrics();
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

module.exports = {
  list,
  getById,
  create,
  update,
  remove,
  getFleetAndDrivers,
  getMetrics,
  uploadMedia,
};
