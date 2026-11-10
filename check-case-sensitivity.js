// Run this from your project root: node check-case-sensitivity.js
//
// Cross-checks every require("./...") / require("../...") in the codebase
// against the actual filenames on disk, byte-for-byte. Catches exactly the
// bug that's hit twice now: a file that works fine on Windows (case-
// insensitive) but breaks on Heroku's Linux dynos (case-sensitive).

const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const SKIP_DIRS = new Set(["node_modules", ".git", "__tests__"]);

function walk(dir, files = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    if (entry.name === "check-case-sensitivity.js") continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(fullPath, files);
    } else if (entry.name.endsWith(".js")) {
      files.push(fullPath);
    }
  }
  return files;
}

function getActualCasing(targetPath) {
  const dir = path.dirname(targetPath);
  const base = path.basename(targetPath);
  if (!fs.existsSync(dir)) return null;
  const entries = fs.readdirSync(dir);
  return entries.find((e) => e.toLowerCase() === base.toLowerCase()) || null;
}

const jsFiles = walk(ROOT);
let problems = 0;

for (const file of jsFiles) {
  const content = fs.readFileSync(file, "utf8");
  const requireRegex = /require\(\s*["'](\.[^"']+)["']\s*\)/g;
  let match;

  while ((match = requireRegex.exec(content)) !== null) {
    const importPath = match[1];
    const resolvedBase = path.resolve(path.dirname(file), importPath);

    // These are all plain .js files (no directory/index imports in this
    // codebase), so the real target is always resolvedBase + ".js".
    const targetPath = resolvedBase.endsWith(".js") ? resolvedBase : resolvedBase + ".js";

    if (fs.existsSync(targetPath)) continue; // exact case matches — fine

    const actual = getActualCasing(targetPath);
    if (actual) {
      const expected = path.basename(targetPath);
      console.log(`CASE MISMATCH in ${path.relative(ROOT, file)}:`);
      console.log(`  requires: "${importPath}"`);
      console.log(`  expects filename: ${expected}`);
      console.log(`  actual filename on disk: ${actual}`);
      console.log("");
      problems++;
    } else {
      console.log(`MISSING FILE required by ${path.relative(ROOT, file)}:`);
      console.log(`  requires: "${importPath}" — no matching file found at all`);
      console.log("");
      problems++;
    }
  }
}

if (problems === 0) {
  console.log("No case mismatches or missing files found. ✅");
} else {
  console.log(`Found ${problems} problem(s) — fix these before deploying.`);
}