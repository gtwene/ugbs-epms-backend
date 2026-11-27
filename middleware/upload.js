const path = require("path");
const multer = require("multer");

const BLOCKED_EXTENSIONS = new Set([
  ".exe", ".bat", ".cmd", ".sh", ".bash", ".ps1", ".msi", ".dll", ".com", ".scr",
  ".vbs", ".vbe", ".js", ".mjs", ".cjs", ".jse", ".wsf", ".php", ".phtml", ".py",
  ".rb", ".pl", ".jar", ".apk", ".ipa", ".dmg", ".html", ".htm", ".xhtml", ".svg", ".swf",
]);

const BLOCKED_MIMETYPES = new Set([
  "text/html",
  "application/xhtml+xml",
  "image/svg+xml",
  "application/javascript",
  "text/javascript",
  "application/x-msdownload",
  "application/x-sh",
  "application/x-httpd-php",
]);

// Memory storage — file buffer is streamed straight to Cloudinary, never written to disk
const storage = multer.memoryStorage();

const upload = multer({
  storage,
  limits: {
    fileSize: 25 * 1024 * 1024, // 25 MB safety limit
    files: 10,
  },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    const mime = (file.mimetype || "").toLowerCase();
    if (BLOCKED_EXTENSIONS.has(ext) || BLOCKED_MIMETYPES.has(mime)) {
      const err = new Error(`Unsupported or unsafe file type (${ext || mime}).`);
      err.status = 400;
      return cb(err, false);
    }
    cb(null, true);
  },
});

module.exports = upload;
