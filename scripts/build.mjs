import { mkdir, copyFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const webDir = resolve(root, "www");
const files = [
  "index.html",
  "style.css",
  "rules.js",
  "app.js",
  "manifest.webmanifest",
  "sw.js",
  "assets/app-icon.svg",
  "assets/beyer-ludo-icon.svg",
  "assets/beyer-ludo-lockup.svg",
  "assets/app-icon.png",
  "assets/app-icon-512.png",
  "assets/app-icon-1024.png",
  "assets/apple-touch-icon.png",
];

await mkdir(webDir, { recursive: true });
for (const relativePath of files) {
  const destination = resolve(webDir, relativePath);
  await mkdir(dirname(destination), { recursive: true });
  await copyFile(resolve(root, relativePath), destination);
}
console.log("BEYER LUDO web bundle ready: " + webDir);
