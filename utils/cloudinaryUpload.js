const cloudinary = require("../config/cloudinary");
const streamifier = require("streamifier");

// Cloudinary's resource_type: "auto" classifies PDFs as "image" — and
// Cloudinary blocks direct delivery of PDF/ZIP files under the "image"
// delivery type by default (a 401 on the file URL, even though the
// upload itself succeeded), as an anti-abuse measure. Actual images
// aren't affected, which is why "images work but PDFs don't" was exactly
// the symptom. Deciding resource_type from the real mimetype instead of
// letting Cloudinary guess avoids this entirely, regardless of the
// account's delivery-security settings.
function resolveResourceType(mimetype) {
  if (mimetype && mimetype.startsWith("image/")) return "image";
  if (mimetype) return "raw"; // PDFs, Word docs, ZIPs, etc.
  return "auto"; // unknown — fall back to Cloudinary's own guess
}

// Without an explicit format, a "raw" upload has no file extension at
// all, and Cloudinary has nothing to base a correct Content-Type on when
// serving it back — the delivered file ends up served as something like
// text/plain regardless of what it actually is. That's what makes a PDF
// come back as literal garbled text in the browser instead of being
// recognized as a PDF. Passing the real extension explicitly is what
// fixes that.
const MIME_TO_EXTENSION = {
  "application/pdf": "pdf",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/zip": "zip",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/webp": "webp",
};

function resolveFormat(mimetype) {
  return MIME_TO_EXTENSION[mimetype];
}

// folder: Cloudinary folder path, e.g. "ugbs-eppms/task-evidence" or
// "ugbs-eppms/board-documents". Keeps different upload types organized
// without needing separate Cloudinary accounts/configs.
// mimetype: the uploaded file's real MIME type (e.g. req.file.mimetype
// from multer) — used to pick the correct resource_type AND file
// extension; safe to omit, but strongly recommended for anything that
// isn't a plain image.
function uploadBufferToCloudinary(buffer, { folder, mimetype, ...options } = {}) {
  const format = resolveFormat(mimetype);
  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder: folder || "ugbs-eppms/uploads",
        resource_type: resolveResourceType(mimetype),
        ...(format ? { format } : {}),
        ...options,
      },
      (error, result) => {
        if (error) return reject(error);
        resolve(result);
      }
    );
    streamifier.createReadStream(buffer).pipe(uploadStream);
  });
}

module.exports = { uploadBufferToCloudinary };