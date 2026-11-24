import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

// Admin chrome uses one type scale: 12/14/16/20/24/32 px. Customer-authored portal/CMS
// content and topology canvas labels (which scale with zoom) are exempt.
const exemptDirectories = new Set(["src/components/cms", "src/components/renderer", "src/components/builder", "src/components/portal"]);
const exemptFiles = /(?:ParticipantAttendanceDialog|DeviceNode|TrafficEdge|TrafficParticles)\.tsx$/;
const arbitrary = /\btext-\[(\d+(?:\.\d+)?)px\]/g;
const inline = /fontSize:\s*['"]?(\d+(?:\.\d+)?)(?:px)?['"]?/g;
const allowed = new Set([12, 14, 16, 20, 24, 32]);
let violations = 0;
async function scan(directory) {
  if (exemptDirectories.has(directory)) return;
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) await scan(path);
    else if (/\.[jt]sx$/.test(path) && !exemptFiles.test(path)) {
      (await readFile(path, "utf8")).split("\n").forEach((line, index) => {
        for (const re of [arbitrary, inline]) {
          for (const match of line.matchAll(re)) {
            const size = Number(match[1]);
            if (size < 12 || (size < 40 && !allowed.has(size))) {
              violations++;
              console.error(`${path}:${index + 1}: cỡ chữ ${size}px ngoài thang 12/14/16/20/24/32`);
            }
          }
        }
      });
    }
  }
}
await scan("src/app/admin");
await scan("src/components");
if (violations) {
  console.error(`${violations} vi phạm thang chữ quản trị.`);
  process.exitCode = 1;
} else console.log("Thang chữ quản trị hợp lệ: 0 vi phạm.");
