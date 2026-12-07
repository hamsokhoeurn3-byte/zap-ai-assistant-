const fs = require("fs");
const path = require("path");

const root = process.cwd();
const standalone = path.join(root, ".next", "standalone");
const destination = path.join(root, "desktop-server");

if (!fs.existsSync(path.join(standalone, "server.js"))) {
  throw new Error("Next.js standalone server was not generated. Check next.config.ts and run npm run build.");
}

fs.rmSync(destination, { recursive: true, force: true });
fs.cpSync(standalone, destination, { recursive: true });

const staticSource = path.join(root, ".next", "static");
const staticDestination = path.join(destination, ".next", "static");
fs.mkdirSync(path.dirname(staticDestination), { recursive: true });
if (fs.existsSync(staticSource)) fs.cpSync(staticSource, staticDestination, { recursive: true });

const publicSource = path.join(root, "public");
const publicDestination = path.join(destination, "public");
if (fs.existsSync(publicSource)) fs.cpSync(publicSource, publicDestination, { recursive: true });

console.log("Prepared standalone desktop server.");
