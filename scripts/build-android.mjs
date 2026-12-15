import { spawn } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const isWindows = process.platform === "win32";
const command = isWindows ? process.env.ComSpec ?? "cmd.exe" : "./gradlew";
const args = isWindows ? ["/d", "/s", "/c", "gradlew.bat assembleDebug"] : ["assembleDebug"];
const build = spawn(command, args, {
  cwd: resolve(root, "android"),
  stdio: "inherit",
});

build.on("error", (error) => {
  console.error("Android-Debug-Build konnte nicht gestartet werden:", error.message);
  process.exitCode = 1;
});
build.on("close", (code) => {
  if (code === 0) console.log("APK: android/app/build/outputs/apk/debug/app-debug.apk");
  process.exitCode = code ?? 1;
});
