import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { notarize, selectIdentity, signApp, verifyImage, verifySignature } from "../scripts/macos-release.mjs";

const team = "TEAM000001";
const hash = "A".repeat(40);
const identity = '  1) ' + hash + ' "Developer ID Application: Example (' + team + ')"';
const details = "CodeDirectory flags=0x10000(runtime)\nTimestamp=fixture\n";

test("only a unique Developer ID Application identity for the intended team can sign", () => {
  const other = identity.replace(team, "TEAM000002");
  assert.throws(() => selectIdentity("0 valid identities found"), /No valid/);
  assert.throws(() => selectIdentity(identity.replace("Application", "Installer")), /No valid/);
  assert.throws(() => selectIdentity(identity.replace("Developer ID Application", "Apple Development")), /No valid/);
  assert.throws(() => selectIdentity(identity, "TEAM000002"), /No valid/);
  assert.throws(() => selectIdentity(identity + "\n" + other), /Multiple/);
  assert.deepEqual(selectIdentity(identity + "\n" + other, team), { hash, team });
});

test("signs the backup binary before the app with timestamps and hardened runtime", () => {
  const calls = [];
  signApp("/Anamnesis.app", { hash, team }, (_, args) => {
    calls.push(args);
    return details;
  });
  const signed = calls.filter(args => args.includes("--sign"));
  assert.deepEqual(signed.map(args => args.at(-1)), ["/Anamnesis.app/Contents/MacOS/restic", "/Anamnesis.app"]);
  for (const args of signed) {
    assert.ok(args.includes("--timestamp") && args.includes("runtime") && args.includes(hash));
    assert.ok(!args.includes("--deep"));
  }
  assert.equal(calls.filter(args => args.some(arg => arg.startsWith("-R=") && arg.includes(team))).length, 2);
});

test("a missing secure timestamp or hardened runtime stops verification", () => {
  for (const invalid of ["flags=0x10000(runtime)", "Timestamp=fixture\nflags=0x0(none)"]) {
    assert.throws(() => verifySignature("app", team, true, () => invalid), /timestamp or hardened/);
  }
  assert.throws(() => verifySignature("app", "-", true, () => details), /Team ID/);
});

test("a rejection, pending status or incomplete reply cannot lead to stapling", () => {
  for (const result of [{ status: "Invalid", id: "1" }, { status: "In Progress", id: "2" }, { status: "Accepted" }]) {
    const calls = [];
    assert.throws(() => notarize("a.zip", "a.app", [], (_, args) => {
      calls.push(args);
      return JSON.stringify(result);
    }), /did not accept/);
    assert.equal(calls.length, 1);
  }
});

test("staples and validates the app after Apple accepts its ZIP", () => {
  const calls = [];
  notarize("a.zip", "a.app", ["--keychain-profile", "fixture"], (_, args) => {
    calls.push(args);
    return JSON.stringify({ id: "fixture", status: "Accepted" });
  });
  assert.deepEqual(calls[0].slice(0, 3), ["notarytool", "submit", "a.zip"]);
  assert.ok(calls[0].includes("--wait"));
  assert.deepEqual(calls.slice(1), [["stapler", "staple", "a.app"], ["stapler", "validate", "a.app"]]);
});

test("verification checks both tickets and rejects a failed Gatekeeper assessment", t => {
  const mount = mkdtempSync(join(tmpdir(), "anamnesis-mount-"));
  t.after(() => rmSync(mount, { recursive: true, force: true }));
  symlinkSync("/Applications", join(mount, "Applications"));
  for (const failure of ["disk-ticket", "app-ticket", "gatekeeper", null]) {
    const events = [];
    const run = (tool, args) => {
      if (args.includes("stapler")) {
        const ticket = args.at(-1).endsWith(".app") ? "app-ticket" : "disk-ticket";
        events.push(ticket);
        if (failure === ticket) throw Error("missing ticket");
      }
      if (tool.endsWith("/spctl") && args.includes("execute")) {
        events.push("gatekeeper");
        if (failure === "gatekeeper") throw Error("blocked");
      }
      if (args.includes("attach")) assert.ok(args.includes("-readonly"));
      if (args.includes("detach")) events.push("detach");
      if (tool.endsWith("/verify-bundle.sh")) {
        assert.equal(args[0], "--inspect-only");
        events.push("inspected");
      }
      return details;
    };
    const check = () => verifyImage("a.dmg", team, mount, run);
    if (failure) {
      assert.throws(check, /missing ticket|blocked/);
      assert.ok(!events.includes("inspected"));
      assert.equal(events.includes("detach"), failure !== "disk-ticket");
    } else {
      check();
      assert.deepEqual(events, ["disk-ticket", "app-ticket", "gatekeeper", "inspected", "detach"]);
    }
  }
});

test("an unconfigured CI signer stops before accessing any credentials", () => {
  const result = spawnSync("bash", ["scripts/sign-macos-ci.sh"], {
    encoding: "utf8", env: { GITHUB_ACTIONS: "true", RUNNER_OS: "macOS", RUNNER_ENVIRONMENT: "github-hosted" },
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Missing APPLE_CERTIFICATE /);
});
