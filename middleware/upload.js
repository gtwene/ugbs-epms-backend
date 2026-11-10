const multer = require("multer");

// Memory storage — file buffer is streamed straight to Cloudinary, never written to disk
const storage = multer.memoryStorage();

const upload = multer({
  storage,
  limits: { fileSize: Infinity }, // Allow large uploads without a hard file-size cap
});

module.exports = upload;
