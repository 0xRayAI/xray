#!/usr/bin/env node

/**
 * Canonical 0xRay release script.
 *
 * 1. Bump version from npm registry baseline (reconcile-version writes package.json and package-lock.json)
 * 2. Release artifacts (CHANGELOG / README / AGENTS / docs) — before gate so docs tests pass
 * 3. Release gate (build + test + consumer smoke)
 * 4. Commit release artifacts → push
 * 5. Verify gate (reconcile + git + release docs + smoke)
 * 6. npm publish (idempotent — skip if version already on registry)
 * 7. Poll npm view until the registry lists that version
 * 8. Tag → push tag (only after the registry lists it)
 *
 * Usage:
 *   npx @0xray/foundry release [patch|minor|major] --dry-run
 *   npx @0xray/foundry release [patch|minor|major] --i-mean-it
 *   npx @0xray/foundry release --publish-only --dry-run
 *   npx @0xray/foundry release --publish-only --i-mean-it
 *
 * Live bump/commit/push/publish requires --i-mean-it or FOUNDRY_RELEASE=1.
 */

import { execSync } from "child_process";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { getReleaseArtifactPaths, kitReleaseTag } from "./version-manager.mjs";
import {
  isXrayExoRepo,
  millScript,
  readRootPackage,
  resolveMillRoot,
} from "./mill-root.mjs";

const rootDir = resolveMillRoot();
const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const publishOnly = args.includes("--publish-only");
const releaseType = args.find((a) => ["major", "minor", "patch"].includes(a));
const optedIn = args.includes("--i-mean-it") || process.env.FOUNDRY_RELEASE === "1";

function writeReleaseTrap() {
  process.stderr.write(
    "npx @0xray/foundry release bumps, commits, pushes, and publishes the milled cwd.\n" +
      "Pass --i-mean-it or set FOUNDRY_RELEASE=1. Preview with --dry-run.\n",
  );
}

function run(cmd, label) {
  console.log(`\n> ${cmd}`);
  if (dryRun) {
    console.log(`  (dry-run skip: ${label})`);
    return;
  }
  execSync(cmd, {
    cwd: rootDir,
    stdio: "inherit",
    encoding: "utf-8",
    env: { ...process.env, FOUNDRY_ROOT: rootDir, FOUNDRY_VIA_RELEASE: "1" },
  });
}

function runMill(script, extraArgs, label) {
  const quoted = [millScript(script), ...extraArgs].map((a) => JSON.stringify(a)).join(" ");
  run(`${JSON.stringify(process.execPath)} ${quoted}`, label);
}

function readVersion() {
  return JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf-8")).version;
}

function releaseTag(version) {
  return kitReleaseTag(packageName(), version);
}

function tagAndNote(version) {
  const tag = releaseTag(version);
  if (dryRun) {
    say(`  would: git tag -a ${tag} && git push origin ${tag} && gh release create ${tag}`);
    return;
  }
  try {
    execSync(`git tag -a ${tag} -m "Release ${tag}"`, { cwd: rootDir, stdio: "inherit" });
    say(`✅ Created tag ${tag}`);
  } catch (e) {
    const msg = String(e.stderr || e.message || "");
    if (!msg.includes("already exists")) throw e;
    say(`ℹ️  Tag ${tag} already exists`);
  }
  run(`git push origin ${tag}`, "push tag");
  const title = packageName() === "@0xray/grok-bot" ? `@0xray/grok-bot ${version}` : tag;
  try {
    execSync(`gh release view ${tag}`, { cwd: rootDir, stdio: "ignore" });
    say(`ℹ️  GitHub Release ${tag} already exists`);
  } catch {
    execSync(
      `gh release create ${tag} --title ${JSON.stringify(title)} --notes ${JSON.stringify(`Release ${tag}`)}`,
      { cwd: rootDir, stdio: "inherit" },
    );
    say(`✅ GitHub Release ${tag}`);
  }
}

function packageName() {
  const name = readRootPackage(rootDir).name;
  if (!name) {
    process.stderr.write("package.json name is required to mill publish\n");
    process.exit(1);
  }
  return name;
}

function npmPublishCmd() {
  const pkg = readRootPackage(rootDir);
  if (isXrayExoRepo(rootDir) || pkg.name === "@0xray/foundry") {
    return "npm publish --access public";
  }
  return "npm publish";
}

function currentBranch() {
  return execSync("git rev-parse --abbrev-ref HEAD", { cwd: rootDir, encoding: "utf-8" }).trim();
}

function say(line) {
  process.stdout.write(`${line}\n`);
}

function npmVersionPublished(version) {
  try {
    const out = execSync(`npm view ${packageName()}@${version} version --prefer-online`, {
      cwd: rootDir,
      encoding: "utf-8",
      stdio: ["pipe", "pipe", "pipe"],
    }).trim();
    return out === version;
  } catch {
    return false;
  }
}

function sleepMs(ms) {
  const seconds = Math.max(1, Math.round(Number(ms) / 1000));
  execSync(`sleep ${seconds}`, { stdio: "ignore" });
}

/**
 * npm publish exits 0 while the registry still says the version is processing.
 * Tag only after npm view lists it. Returns false when the wait runs out.
 * @param {string} version
 * @param {object} [hooks]
 */
export function waitUntilListed(version, hooks = {}) {
  const name = hooks.name ?? packageName();
  const listed = hooks.listed ?? (() => npmVersionPublished(version));
  const sleep = hooks.sleep ?? sleepMs;
  const now = hooks.now ?? Date.now;
  const log = hooks.log ?? say;
  const fail = hooks.fail ?? ((line) => {
    process.stderr.write(`${line}\n`);
    process.exit(1);
  });
  const intervalMs = hooks.intervalMs ?? Number(process.env.FOUNDRY_PUBLISH_POLL_MS || 15000);
  const timeoutMs = hooks.timeoutMs ?? Number(process.env.FOUNDRY_PUBLISH_TIMEOUT_MS || 20 * 60 * 1000);
  const started = now();
  let attempt = 0;
  while (!listed()) {
    if (now() - started >= timeoutMs) {
      fail(`❌ ${name}@${version} was uploaded but the registry has not listed it. Tag not pushed.`);
      return false;
    }
    attempt += 1;
    log(`… registry has not listed ${name}@${version} yet (try ${attempt})`);
    sleep(intervalMs);
  }
  return true;
}

function publishIdempotent(version) {
  if (dryRun) {
    say(`  would: ${npmPublishCmd()} then poll npm view ${packageName()}@${version} until listed`);
    return;
  }
  if (npmVersionPublished(version)) {
    say(`ℹ️  ${packageName()}@${version} already on npm — skipping publish`);
    return;
  }
  if (isXrayExoRepo(rootDir)) {
    runMill("assert-packed-dist-cli.mjs", [], "packed dist/cli");
  }
  execSync(npmPublishCmd(), { cwd: rootDir, stdio: "inherit", encoding: "utf-8" });
  if (!waitUntilListed(version)) process.exit(1);
  say(`✅ Published ${packageName()}@${version}`);
}

async function main() {
  const live = (publishOnly || Boolean(releaseType)) && !dryRun;
  if (live && !optedIn) {
    writeReleaseTrap();
    process.exit(1);
  }

  if (publishOnly) {
    packageName();
    const version = readVersion();
    runMill("release-gate.mjs", [], "release gate");
    if (isXrayExoRepo(rootDir)) {
      run("npm run prepare-consumer && npm run build", "safe-publish");
    } else if (readRootPackage(rootDir).scripts.build) {
      run("npm run build", "build");
    }
    publishIdempotent(version);
    tagAndNote(version);
    say("Step 8: Gate D");
    runMill("release-gate.mjs", ["--prove-published"], "gate D");
    return;
  }

  if (!releaseType || !["major", "minor", "patch"].includes(releaseType)) {
    process.stderr.write(
      "Usage: npx @0xray/foundry release [patch|minor|major] [--dry-run|--i-mean-it]\n",
    );
    process.stderr.write(
      "       npx @0xray/foundry release --publish-only [--dry-run|--i-mean-it]\n",
    );
    process.exit(1);
  }

  console.log("╔════════════════════════════════════════════════════════╗");
  console.log("║        🚀 0xRay Release (canonical)                   ║");
  console.log("╚════════════════════════════════════════════════════════╝");
  if (dryRun) console.log("\n⚠️  DRY RUN — no writes, commits, tags, or publish\n");

  // 1. Version bump from npm SSOT
  console.log(`\n📦 Step 1: Bump ${releaseType} from npm baseline`);
  if (dryRun) {
    runMill("reconcile-version.mjs", [releaseType], "version bump (dry)");
  } else {
    runMill("reconcile-version.mjs", [releaseType, "--apply"], "version bump");
  }
  const newVersion = dryRun
    ? execSync(
        `${JSON.stringify(process.execPath)} ${JSON.stringify(millScript("reconcile-version.mjs"))} ${JSON.stringify(releaseType)} --print-target`,
        {
          cwd: rootDir,
          encoding: "utf-8",
          env: { ...process.env, FOUNDRY_ROOT: rootDir },
        },
      ).trim()
    : readVersion();
  console.log(`📌 Release version: ${newVersion}`);

  // 2. Artifacts BEFORE gate (docs vitest matches package.json version)
  console.log("\n📦 Step 2: Release artifacts (CHANGELOG, README, AGENTS, docs)");
  runMill("version-manager.mjs", ["--artifacts-only"], "release artifacts");

  // 3. Gate
  console.log("\n📦 Step 3: Release gate (build + test + smoke)");
  runMill("release-gate.mjs", [], "release gate");

  // 4. Commit + push
  console.log("\n📦 Step 4: Commit & push");
  const releaseFiles = getReleaseArtifactPaths();
  if (!dryRun) {
    run(`git add ${releaseFiles.join(" ")}`, "git add");
    try {
      execSync(`git commit --no-verify -m "release: v${newVersion}"`, { cwd: rootDir, stdio: "inherit" });
    } catch (e) {
      const out = String(e.stdout || e.stderr || "");
      if (!out.includes("nothing to commit")) throw e;
      console.log("ℹ️  Nothing to commit (release files unchanged)");
    }
  } else {
    console.log(`  would: git add ${releaseFiles.join(" ")} && git commit -m "release: v${newVersion}"`);
  }

  const branch = currentBranch();
  run(`git push origin ${branch}`, "git push");

  // 5. Post-push verify before publish
  console.log("\n📦 Step 5: Verify gate (reconcile + git + docs + smoke)");
  runMill("release-gate.mjs", ["--verify-only"], "verify gate");

  // 6. Publish (idempotent)
  console.log("\n📦 Step 6: npm publish");
  publishIdempotent(newVersion); // name from package.json via packageName()

  // 7. Tag after publish
  console.log("\n📦 Step 7: Tag");
  tagAndNote(newVersion);
  say("Step 8: Gate D");
  runMill("release-gate.mjs", ["--prove-published"], "gate D");
  if (dryRun) {
    say("Dry run did not prove Gate D.");
    return;
  }

  console.log("\n╔════════════════════════════════════════════════════════╗");
  console.log("║        ✅ Release Complete!                            ║");
  console.log("╚════════════════════════════════════════════════════════╝");
  if (!dryRun) {
    process.stdout.write(`\n📦 ${packageName()}@${newVersion}  🏷  ${releaseTag(newVersion)}\n`);
    if (isXrayExoRepo(rootDir)) {
      const tweetPath = path.join(rootDir, "tweets", `v${newVersion}.md`);
      if (!fs.existsSync(tweetPath)) {
        fs.mkdirSync(path.join(rootDir, "tweets"), { recursive: true });
        fs.writeFileSync(
          tweetPath,
          `🎉 0xRay v${newVersion} is LIVE - consumer-safe upgrades!\n...\n\`\`\`\nnpm install 0xray@latest\n\`\`\`\n`,
        );
        process.stdout.write(`📝 Tweet template: tweets/v${newVersion}.md\n`);
      }
    }
  }
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  main().catch((err) => {
    process.stderr.write(`\n❌ Release failed: ${err.message}\n`);
    process.exit(1);
  });
}