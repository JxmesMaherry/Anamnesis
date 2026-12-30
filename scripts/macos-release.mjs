// Developer ID distribution only. Local development DMGs use a separate path.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync,
  renameSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const { version } = JSON.parse(readFileSync(join(root, "package.json")));
const bundle = join(root, "apps/desktop/src-tauri/target/aarch64-apple-darwin/release/bundle");
const name = "Anamnesis_" + version + "_aarch64.dmg";
const destination = join(root, ".artifacts/signed", version);
const identifier = "com.jxmesmaherry.hermesllm";

function command(tool, args, stderr = false) {
  const result = spawnSync(tool, args, { encoding: "utf8", cwd: root, maxBuffer: 8 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(tool + " failed. " + (result.stderr || result.stdout).trim().slice(-1500));
  }
  return stderr ? result.stderr : result.stdout;
}

export function selectIdentity(list, expectedTeam) {
  const matches = [...list.matchAll(/^\s*\d+\)\s+([0-9a-f]{40})\s+"Developer ID Application: .+ \(([A-Z0-9]{10})\)"\s*$/gim)]
    .map(([, hash, team]) => ({ hash, team }))
    .filter(({ team }) => !expectedTeam || expectedTeam === team);
  if (!matches.length) {
    throw new Error("No valid Developer ID Application certificate with its private key. See docs/APPLE-SIGNING.md.");
  }
  if (matches.length !== 1) {
    throw new Error("Multiple signing identities match. Set APPLE_TEAM_ID or select a keychain with only the intended identity.");
  }
  return matches[0];
}

function credentials(env) {
  const chain = env.ANAMNESIS_SIGNING_KEYCHAIN;
  const found = command("/usr/bin/security", ["find-identity", "-v", "-p", "codesigning", ...(chain ? [chain] : [])]);
  const identity = selectIdentity(found, env.APPLE_TEAM_ID);
  const auth = env.ANAMNESIS_NOTARY_KEY
    ? ["--key", env.ANAMNESIS_NOTARY_KEY, "--key-id", env.APPLE_API_KEY_ID, "--issuer", env.APPLE_API_ISSUER]
    : ["--keychain-profile", env.ANAMNESIS_NOTARY_PROFILE || "Anamnesis"];
  if (auth.some(value => !value)) throw new Error("Incomplete App Store Connect team key configuration.");
  return { ...identity, auth, chain };
}

// The requirement checks Apple's Developer ID intermediate and Application leaf.
// A valid ad-hoc signature or an Apple Development certificate is insufficient.
export function verifySignature(path, team, runtime, run = command) {
  if (!/^[A-Z0-9]{10}$/.test(team)) throw new Error("A valid Apple Team ID is required.");
  const requirement = "anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.6] exists" +
    " and certificate leaf[field.1.2.840.113635.100.6.1.13] exists" +
    ' and certificate leaf[subject.OU] = "' + team + '"';
  run("/usr/bin/codesign", ["--verify", "--strict", "-R=" + requirement, path]);
  // codesign emits its human-readable signature details on stderr.
  const details = run("/usr/bin/codesign", ["--display", "--verbose=4", path], true);
  if (!/^Timestamp=.+/m.test(details) || (runtime && !/flags=.*\bruntime\b/.test(details))) {
    throw new Error("Missing secure timestamp or hardened runtime on " + path);
  }
}

function verifyApp(app, team, run) {
  verifySignature(join(app, "Contents/MacOS/restic"), team, true, run);
  verifySignature(app, team, true, run);
  run("/usr/bin/codesign", ["--verify", "--deep", "--strict", app]);
}

export function notarize(archive, target, auth, run = command) {
  if (run === command) console.log("Submitting " + archive.split("/").pop() + " to the Apple notary service…");
  const reply = JSON.parse(run("/usr/bin/xcrun", [
    "notarytool", "submit", archive, ...auth, "--wait", "--timeout", "45m", "--output-format", "json",
  ]));
  if (!reply.id || reply.status !== "Accepted") {
    throw new Error("Apple did not accept the submission. Status " + (reply.status || "unknown") +
      ", submission " + (reply.id || "unknown") + ". Review the notarytool log.");
  }
  if (run === command) console.log("Apple accepted submission " + reply.id);
  run("/usr/bin/xcrun", ["stapler", "staple", target]);
  run("/usr/bin/xcrun", ["stapler", "validate", target]);
}

export function signApp(app, identity, run = command) {
  const args = ["--force", "--sign", identity.hash, "--timestamp", "--options", "runtime"];
  if (identity.chain) args.push("--keychain", identity.chain);
  run("/usr/bin/codesign", [...args, "--identifier", identifier + ".restic", join(app, "Contents/MacOS/restic")]);
  run("/usr/bin/codesign", [...args, app]);
  verifyApp(app, identity.team, run);
}

export function createImage(folder, dmg, run = command) {
  symlinkSync("/Applications", join(folder, "Applications"));
  run("/usr/bin/hdiutil", ["create", "-volname", "Anamnesis", "-srcfolder", folder, "-fs", "HFS+", "-format", "UDZO", dmg]);
}

export function verifyImage(dmg, team, mount, run = command) {
  verifySignature(dmg, team, false, run);
  run("/usr/bin/xcrun", ["stapler", "validate", dmg]);
  run("/usr/sbin/spctl", ["--assess", "--type", "open", "--context", "context:primary-signature", "--verbose=2", dmg]);
  run("/usr/bin/hdiutil", ["attach", "-readonly", "-nobrowse", "-noautoopen", "-mountpoint", mount, dmg]);
  try {
    if (readlinkSync(join(mount, "Applications")) !== "/Applications") throw new Error("Missing Applications shortcut.");
    const app = join(mount, "Anamnesis.app");
    verifyApp(app, team, run);
    run("/usr/bin/xcrun", ["stapler", "validate", app]);
    run("/usr/sbin/spctl", ["--assess", "--type", "execute", "--verbose=2", app]);
    if (existsSync("/usr/bin/syspolicy_check")) run("/usr/bin/syspolicy_check", ["distribution", app]);
    // Verification never runs a downloaded executable or exposes signing credentials to it.
    run(join(root, "scripts/verify-bundle.sh"), ["--inspect-only", app, dmg]);
  } finally {
    run("/usr/bin/hdiutil", ["detach", mount]);
  }
}

function sign(work, identity) {
  const source = join(bundle, "macos/Anamnesis.app");
  const volume = join(work, "volume");
  const app = join(volume, "Anamnesis.app");
  const archive = join(work, "Anamnesis.zip");
  const dmg = join(work, name);
  if (existsSync(destination)) throw new Error("Move the previous signed output before retrying: " + destination);
  const plist = join(source, "Contents/Info.plist");
  for (const [key, expected] of Object.entries({
    CFBundleIdentifier: identifier, CFBundleShortVersionString: version, CFBundleExecutable: "anamnesis",
  })) {
    if (command("/usr/libexec/PlistBuddy", ["-c", "Print " + key, plist]).trim() !== expected) {
      throw new Error("Wrong application or version. Rebuild the app first.");
    }
  }
  mkdirSync(volume);
  command("/usr/bin/ditto", [source, app]);
  signApp(app, identity);
  // Staple the app before packaging so it keeps its ticket when copied off the DMG.
  command("/usr/bin/ditto", ["-c", "-k", "--keepParent", app, archive]);
  notarize(archive, app, identity.auth);
  createImage(volume, dmg);
  const args = ["--force", "--sign", identity.hash, "--timestamp", "--identifier", identifier + ".dmg"];
  if (identity.chain) args.push("--keychain", identity.chain);
  command("/usr/bin/codesign", [...args, dmg]);
  verifySignature(dmg, identity.team, false, command);
  notarize(dmg, dmg, identity.auth);
  const mount = join(work, "mounted");
  mkdirSync(mount);
  verifyImage(dmg, identity.team, mount);
  // Stapling modifies the file. Only the final, verified DMG gets a checksum.
  const digest = createHash("sha256").update(readFileSync(dmg)).digest("hex");
  const parent = join(root, ".artifacts/signed");
  mkdirSync(parent, { recursive: true });
  const stage = mkdtempSync(join(parent, ".staging-"));
  try {
    copyFileSync(dmg, join(stage, name));
    writeFileSync(join(stage, "SHA256SUMS.txt"), digest + "  " + name + "\n");
    renameSync(stage, destination);
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
  console.log("Verified Developer ID distribution: " + destination);
}

function main([mode, path]) {
  if (process.platform !== "darwin") throw new Error("Run this on macOS.");
  if (mode === "check") {
    const identity = credentials(process.env);
    command("/usr/bin/xcrun", ["notarytool", "history", ...identity.auth, "--output-format", "json"]);
    console.log("Developer ID identity found. Apple accepted the notary credentials.");
    return;
  }
  const work = mkdtempSync(join(tmpdir(), "anamnesis-distribution-"));
  try {
    if (mode === "sign") sign(work, credentials(process.env));
    else if (mode === "verify" && path) {
      const dmg = resolve(path);
      const team = process.env.APPLE_TEAM_ID ||
        command("/usr/bin/codesign", ["--display", "--verbose=4", dmg], true).match(/^TeamIdentifier=([A-Z0-9]{10})$/m)?.[1];
      const mount = join(work, "mounted");
      mkdirSync(mount);
      verifyImage(dmg, team, mount);
      console.log("Verified the DMG and the mounted, notarised app.");
    } else throw new Error("Usage: macos-release.mjs check | sign | verify FILE.dmg");
  } finally {
    // A failed detach must never cause recursive deletion inside a mounted volume.
    if (!existsSync(join(work, "mounted/Anamnesis.app"))) rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
