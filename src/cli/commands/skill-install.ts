import { existsSync, readdirSync, readFileSync, mkdirSync, writeFileSync, cpSync, rmSync, statSync, unlinkSync, copyFileSync, lstatSync, realpathSync, readlinkSync, type Stats } from "fs";
import { join, basename, dirname, resolve, relative, isAbsolute, sep, posix, win32 } from "path";
import { fileURLToPath } from "url";
import { createHash, timingSafeEqual } from "crypto";
import { execFileSync } from "child_process";
import { buildMcpServerEnv } from "../../mcps/connection/process-spawner.js";
import { getConfigDir } from "../../core/config-paths.js";

interface RegistrySource {
  name: string;
  url: string;
  description?: string | undefined;
  license?: string | undefined;
  sha256?: string | undefined;
}

interface LocalRegistry {
  sources: RegistrySource[];
}

function getLocalRegistryPath(): string {
  return join(process.cwd(), ".xray", "skill-registry.json");
}

function getBundledRegistry(): LocalRegistry | null {
  const paths = [
    join(process.cwd(), "src", "skills", "registry.json"),
    join(process.cwd(), "node_modules", "0xray", "dist", "skills", "registry.json"),
    join(process.cwd(), "node_modules", "0xray", "src", "skills", "registry.json"),
  ];
  for (const p of paths) {
    if (existsSync(p)) {
      return JSON.parse(readFileSync(p, "utf-8"));
    }
  }
  return null;
}

function getRegistry(): LocalRegistry {
  const bundled = getBundledRegistry();
  const localPath = getLocalRegistryPath();

  if (existsSync(localPath)) {
    const local = JSON.parse(readFileSync(localPath, "utf-8")) as LocalRegistry;
    if (bundled) {
      const names = new Set(bundled.sources.map((s) => s.name));
      for (const s of local.sources) {
        if (!names.has(s.name)) bundled.sources.push(s);
      }
      return bundled;
    }
    return local;
  }

  return bundled ?? { sources: [] };
}

function findSource(name: string): RegistrySource | undefined {
  return getRegistry().sources.find((s) => s.name === name || s.url === name);
}

function resolveSourcePrefix(sourceArg: string, source?: RegistrySource): string {
  if (source?.name) return source.name;
  const slug = extractRepoSlug(sourceArg);
  if (slug) return slug.repo;
  return sourceArg.replace(/[^a-zA-Z0-9-]/g, "-");
}

function cleanSourceSkills(skillsDir: string, sourcePrefix: string): number {
  let removed = 0;
  const prefix = sourcePrefix + "--";
  if (!existsSync(skillsDir)) return 0;
  for (const entry of readdirSync(skillsDir, { withFileTypes: true })) {
    if (entry.isDirectory() && entry.name.startsWith(prefix)) {
      containedPath(skillsDir, entry.name, "Skill destination");
      rmSync(join(skillsDir, entry.name), { recursive: true });
      removed++;
    }
  }
  return removed;
}

function isWithin(root: string, candidate: string): boolean {
  const rel = relative(root, candidate);
  return rel === "" || (rel !== ".." && !rel.startsWith(".." + sep) && !isAbsolute(rel));
}

function lstatIfExists(file: string): Stats | undefined {
  try {
    return lstatSync(file);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return undefined;
    throw error;
  }
}

/** Resolve existing symlinks, including dangling ones (which fail closed), and missing children. */
function realPathAllowMissing(file: string): string {
  let current = resolve(file);
  const missing: string[] = [];
  while (!lstatIfExists(current)) {
    const parent = dirname(current);
    if (parent === current) throw new Error("Unable to resolve skill installation path.");
    missing.unshift(basename(current));
    current = parent;
  }
  try {
    return join(realpathSync(current), ...missing);
  } catch {
    throw new Error("Skill installation path contains an unresolved symbolic link.");
  }
}

function containedPath(root: string, input: string, label = "Skill path"): string {
  const base = resolve(root);
  const candidate = resolve(base, input);
  if (!isWithin(base, candidate)) {
    throw new Error(label + " must stay inside its allowed directory.");
  }
  const realBase = realPathAllowMissing(base);
  const realCandidate = realPathAllowMissing(candidate);
  if (!isWithin(realBase, realCandidate)) {
    throw new Error(label + " must stay inside its allowed directory.");
  }
  return realCandidate;
}

function validateSubpath(subpath: unknown): asserts subpath is string | undefined {
  if (subpath === undefined || subpath === "") return;
  if (
    typeof subpath !== "string" ||
    subpath.includes("\0") ||
    posix.isAbsolute(subpath) ||
    win32.isAbsolute(subpath) ||
    /^[A-Za-z]:/.test(subpath) ||
    subpath.split(/[\\/]/).includes("..")
  ) {
    throw new Error("Skill path must be a relative subdirectory inside the downloaded repository.");
  }
}

function validateDirectoryName(name: unknown, label: string): asserts name is string {
  if (
    typeof name !== "string" ||
    name.length === 0 ||
    name === "." ||
    name === ".." ||
    name.startsWith("-") ||
    /[\\/]/.test(name) ||
    /^[A-Za-z]:/.test(name) ||
    Array.from(name).some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127)
  ) {
    throw new Error("Invalid " + label + ": expected a single safe directory name.");
  }
}

/** Check every entry before format detection or copying can read through a symlink. */
function assertTreeContained(root: string, start: string, label = "Skill path"): void {
  const visited = new Set<string>();
  const initial = containedPath(root, relative(resolve(root), resolve(start)), label);
  if (!existsSync(initial)) return;
  const realRoot = realpathSync(root);
  const pending = [initial];
  while (pending.length > 0) {
    const current = pending.pop()!;
    const real = containedPath(realRoot, relative(realRoot, resolve(current)), label);
    const st = lstatIfExists(real);
    if (!st || !st.isDirectory() || visited.has(real)) continue;
    visited.add(real);
    for (const entry of readdirSync(real)) pending.push(join(real, entry));
  }
}

/** Reject symlinks in installer-owned paths below the current project. */
function assertProjectInstallPath(target: string): void {
  const root = realpathSync(process.cwd());
  const rel = relative(resolve(process.cwd()), resolve(target));
  if (!isWithin(resolve(process.cwd()), resolve(target))) {
    throw new Error("Skill installation path must stay inside the project.");
  }
  let current = root;
  for (const part of rel ? rel.split(sep) : []) {
    current = join(current, part);
    const st = lstatIfExists(current);
    if (!st) break;
    if (st.isSymbolicLink()) {
      throw new Error("Skill installation path must not contain symbolic links.");
    }
    if (st.isFile() && st.nlink > 1) {
      throw new Error("Skill installation path must not contain hard-linked files.");
    }
  }
}

function validateSha256(value: unknown): asserts value is string | undefined {
  if (value === undefined) return;
  if (typeof value !== "string" || !/^[a-fA-F0-9]{64}$/.test(value)) {
    throw new Error("Skill content hash must be a 64-character SHA-256 hex digest.");
  }
}

/** Deterministic hash of the selected skill tree, excluding Git metadata. */
function hashSkillTree(root: string): string {
  const hash = createHash("sha256");
  const visit = (dir: string): void => {
    for (const name of readdirSync(dir).sort()) {
      if (name === ".git") continue;
      const file = join(dir, name);
      const st = lstatSync(file);
      const rel = relative(root, file).split(sep).join("/");
      if (st.isDirectory()) {
        hash.update(JSON.stringify(["directory", rel]) + "\n");
        visit(file);
      } else if (st.isFile()) {
        const digest = createHash("sha256").update(readFileSync(file)).digest("hex");
        hash.update(JSON.stringify(["file", rel, digest]) + "\n");
      } else if (st.isSymbolicLink()) {
        hash.update(JSON.stringify(["symlink", rel, readlinkSync(file)]) + "\n");
      } else {
        throw new Error("Skill content contains an unsupported file type.");
      }
    }
  };
  visit(root);
  return hash.digest("hex");
}

function skillDestination(skillsDir: string, sourcePrefix: string, name: string): string {
  validateDirectoryName(sourcePrefix, "skill source name");
  validateDirectoryName(name, "skill name");
  const dirName = sourcePrefix + "--" + name;
  const dest = join(skillsDir, dirName);
  containedPath(skillsDir, dirName, "Skill destination");
  assertTreeContained(skillsDir, dest, "Skill destination");
  return dest;
}

function isSafeRepoComponent(value: string): boolean {
  return /^[a-zA-Z0-9_.-]+$/.test(value) &&
    !value.startsWith("-") &&
    value !== "." &&
    !value.includes("..");
}

export function extractRepoSlug(input: string): { owner: string; repo: string } | null {
  if (typeof input !== "string") return null;
  let owner: string;
  let repo: string;

  const https = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/?$/.exec(input);
  if (https) {
    owner = https[1]!;
    repo = https[2]!;
  } else {
    const bare = /^([^/]+)\/([^/]+)$/.exec(input);
    if (bare) {
      owner = bare[1]!;
      repo = bare[2]!;
    } else if (isSafeRepoComponent(input)) {
      // Single word — assume it's a repo under the htafolla org
      owner = "htafolla";
      repo = input;
    } else {
      return null;
    }
  }

  if (!isSafeRepoComponent(owner) || !isSafeRepoComponent(repo)) return null;
  if (repo.endsWith(".git")) repo = repo.slice(0, -4);
  if (!isSafeRepoComponent(repo)) return null;
  return { owner, repo };
}

function requireRepoSlug(input: string): { owner: string; repo: string } {
  const slug = extractRepoSlug(input);
  if (!slug) {
    throw new Error("Invalid skill source. Use owner/repo or https://github.com/owner/repo.");
  }
  return slug;
}

/** Validate MCP input types before delegating to the shared installer checks. */
export function validateSkillInstallInput(source: unknown, options?: { path?: unknown }): void {
  if (typeof source !== "string" || source.length === 0) {
    throw new Error("Skill source must be a non-empty string.");
  }
  validateSubpath(options?.path);
  const registered = findSource(source);
  requireRepoSlug(registered?.url || source);
  validateDirectoryName(resolveSourcePrefix(source, registered), "skill source name");
}

const INSTALLER_HOST_ENV_KEYS = new Set([
  "PATH", "HOME", "TMPDIR", "TEMP", "TMP", "LANG", "LC_ALL",
]);

function buildInstallerEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(buildMcpServerEnv(process.env))) {
    if (INSTALLER_HOST_ENV_KEYS.has(key.toUpperCase())) env[key] = value;
  }
  for (const [key, value] of Object.entries(process.env)) {
    if (!value) continue;
    const upper = key.toUpperCase();
    if (upper === "USER" || /^LC_[A-Z]+$/.test(upper)) env[key] = value;
  }
  env.GIT_TERMINAL_PROMPT = "0";
  env.GIT_ALLOW_PROTOCOL = "https";
  env.GH_PROMPT_DISABLED = "1";
  return env;
}

function runInstallerProcess(file: "gh" | "git" | "curl" | "tar", args: string[], timeout?: number): void {
  execFileSync(file, args, {
    stdio: "pipe",
    shell: false,
    env: buildInstallerEnv(),
    ...(timeout !== undefined ? { timeout } : {}),
  });
}

function cloneRepo(url: string, targetDir: string): string {
  const slug = requireRepoSlug(url);
  if (existsSync(targetDir)) {
    rmSync(targetDir, { recursive: true });
  }
  mkdirSync(targetDir, { recursive: true });

  const tarPath = join(targetDir, "_repo.tar.gz");
  const extracted = join(targetDir, "_repo");

  // Always try gh first when authenticated (faster, handles auth seamlessly)
  const httpsUrl = "https://github.com/" + slug.owner + "/" + slug.repo + ".git";

  let hasGh = false;
  try {
    runInstallerProcess("gh", ["auth", "status", "--hostname", "github.com"], 5000);
    hasGh = true;
  } catch { /* gh not installed or not authenticated */ }

  if (hasGh) {
    try {
      console.log(`  Cloning via gh...`);
      // gh reserves "--" for flags forwarded to git; the preceding values are validated.
      runInstallerProcess("gh", ["repo", "clone", httpsUrl, extracted, "--", "--depth", "1"], 60000);
      return extracted;
    } catch (ghErr: unknown) {
      const stderr = (ghErr as { stderr?: Buffer })?.stderr?.toString("utf-8") || "";
      console.log(`  gh failed: ${stderr.split("\n")[0]}`);
    }
  }

  const errors: string[] = [];

  // Fallback: tarball download (public repos)
  for (const branch of ["main", "master"]) {
    const archiveUrl = `https://codeload.github.com/${slug.owner}/${slug.repo}/tar.gz/${branch}`;
    try {
      runInstallerProcess("curl", ["-fsSL", "--proto", "=https", "--proto-redir", "=https", "-o", tarPath, "--", archiveUrl], 30000);
      if (!existsSync(tarPath) || statSync(tarPath).size < 100) {
        if (existsSync(tarPath)) unlinkSync(tarPath);
        errors.push(`  ${branch}: downloaded empty file (repo may not exist)`);
        continue;
      }
      runInstallerProcess("tar", ["-xzf", tarPath, "-C", targetDir]);
      unlinkSync(tarPath);
      const dirName = `${slug.repo}-${branch}`;
      const repoDir = join(targetDir, dirName);
      if (existsSync(repoDir)) return repoDir;
      const dirs = readdirSync(targetDir).filter((f: string) =>
        f.startsWith(slug.repo + "-") && f !== "_repo.tar.gz"
      );
      if (dirs.length > 0) return join(targetDir, dirs[0]!);
      errors.push(`  ${branch}: archive extracted but repo directory not found`);
    } catch (tarErr: unknown) {
      if (existsSync(tarPath)) {
        try { unlinkSync(tarPath); } catch { /* ignore */ }
      }
      errors.push(`  tarball (${branch}): ${(tarErr as Error).message.split("\n")[0]}`);
    } finally {
      if (existsSync(tarPath)) {
        try { unlinkSync(tarPath); } catch { /* ignore */ }
      }
    }
  }

  // Last resort: git clone over HTTPS
  for (const [proto, gitUrl] of [["HTTPS", httpsUrl]] as const) {
    try {
      runInstallerProcess("git", ["clone", "--depth", "1", "--", gitUrl, extracted], 30000);
      return extracted;
    } catch (gitErr: unknown) {
      const stderr = (gitErr as { stderr?: Buffer })?.stderr?.toString("utf-8") || "";
      if (stderr.includes("Authentication failed") || stderr.includes("Invalid username")) {
        errors.push(`  git ${proto}: authentication failed — your GitHub token/credentials are expired or misconfigured`);
      } else if (stderr.includes("Permission denied")) {
        errors.push(`  git ${proto}: permission denied — repo may be private`);
      } else if (stderr.includes("not found")) {
        errors.push(`  git ${proto}: repository not found`);
      } else {
        errors.push(`  git ${proto}: ${stderr.split("\n").filter((l: string) => l.includes("fatal:"))[0]?.trim() || (gitErr as Error).message.split("\n")[0]}`);
      }
    }
  }

  console.log("");
  console.log("  Download failed after 4 attempts:");
  for (const e of errors) console.log(e);
  console.log("");
  console.log("  To fix git authentication:");
  console.log("    1. Run: gh auth login");
  console.log("    2. Or update your GitHub token: git credential-osxkeychain erase");
  console.log("    3. Or check that the GitHub repository is accessible over HTTPS");
  console.log("");

  throw new Error(`Failed to download ${url}. See errors above.`);
}

type RepoFormat = "skill-folders" | "flat-md" | "single-md" | "unknown";

const SKILL_PLATFORMS = [".opencode", ".claude", ".codex", ".cursor", ".gemini", ".kiro", ".pi", ".trae", ".trae-cn", ".agents", ".continue", ".factory", ".windsurf"];

function detectFormat(repoDir: string): { format: RepoFormat; root: string } {
  if (existsSync(join(repoDir, "skills"))) {
    const entries = readdirSync(join(repoDir, "skills"), { withFileTypes: true })
      .filter((d) => d.isDirectory());
    if (entries.some((d) => existsSync(join(repoDir, "skills", d.name, "SKILL.md")))) {
      return { format: "skill-folders", root: join(repoDir, "skills") };
    }
  }

  for (const platform of SKILL_PLATFORMS) {
    const platformSkillsDir = join(repoDir, platform, "skills");
    if (existsSync(platformSkillsDir)) {
      const entries = readdirSync(platformSkillsDir, { withFileTypes: true })
        .filter((d) => d.isDirectory());
      if (entries.some((d) => existsSync(join(platformSkillsDir, d.name, "SKILL.md")))) {
        return { format: "skill-folders", root: platformSkillsDir };
      }
    }
  }

  const entries = readdirSync(repoDir, { withFileTypes: true }).filter((d) => d.isDirectory());
  for (const entry of entries) {
    const nestedSkillsDir = join(repoDir, entry.name, "skills");
    if (existsSync(nestedSkillsDir)) {
      const nestedEntries = readdirSync(nestedSkillsDir, { withFileTypes: true })
        .filter((d) => d.isDirectory());
      if (nestedEntries.some((d) => existsSync(join(nestedSkillsDir, d.name, "SKILL.md")))) {
        return { format: "skill-folders", root: nestedSkillsDir };
      }
    }
  }

  const subdirs = readdirSync(repoDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith(".") && d.name !== "integrations" && d.name !== "examples" && d.name !== "scripts" && d.name !== "node_modules");

  for (const dir of subdirs) {
    const mdFiles = readdirSync(join(repoDir, dir.name))
      .filter((f) => f.endsWith(".md") && f !== "README.md" && f !== "CONTRIBUTING.md" && f !== "LICENSE");
    if (mdFiles.length > 0) {
      const sample = readFileSync(join(repoDir, dir.name, mdFiles[0]!), "utf-8");
      if (/^---\s*\n\s*name:/m.test(sample)) {
        return { format: "flat-md", root: repoDir };
      }
    }
  }

  const rootMds = readdirSync(repoDir)
    .filter((f) => f.endsWith(".md") && f !== "README.md" && f !== "CONTRIBUTING.md" && f !== "LICENSE");
  if (rootMds.length > 0) {
    const sample = readFileSync(join(repoDir, rootMds[0]!), "utf-8");
    if (/^---\s*\n\s*name:/m.test(sample)) {
      return { format: "flat-md", root: repoDir };
    }
  }

  if (existsSync(join(repoDir, "CLAUDE.md"))) {
    return { format: "single-md", root: repoDir };
  }

  return { format: "unknown", root: repoDir };
}

function extractFrontmatter(content: string): { name: string; description: string; body: string } {
  const nameMatch = content.match(/^name:\s*(.+)$/m);
  const descMatch = content.match(/^description:\s*(.+)$/m);
  const body = content.replace(/^---[\s\S]*?---\n?/, "").trim();
  return {
    name: nameMatch ? nameMatch[1]!.trim() : "",
    description: descMatch ? descMatch[1]!.trim() : "",
    body,
  };
}

function installSkillFolders(sourceRoot: string, skillsDir: string, sourcePrefix: string, sourceUrl: string, license: string): number {
  let count = 0;
  const dirs = readdirSync(sourceRoot, { withFileTypes: true }).filter((d) => d.isDirectory());

  for (const d of dirs) {
    const skillMd = join(sourceRoot, d.name, "SKILL.md");
    if (!existsSync(skillMd)) continue;

    const { name, description, body } = extractFrontmatter(readFileSync(skillMd, "utf-8"));
    const finalName = name || d.name;
    const finalDesc = description;

    const destDir = skillDestination(skillsDir, sourcePrefix, d.name);
    mkdirSync(destDir, { recursive: true });

    if (finalName && finalDesc) {
      writeFileSync(
        join(destDir, "SKILL.md"),
        `---\nname: ${finalName}\ndescription: ${finalDesc}\nsource: community\nsource_name: ${sourcePrefix}\nattribution: |\n  Originally from ${sourceUrl}\n  License: ${license || "unknown"}\n---\n\n${body}\n`,
      );
    } else {
      cpSync(skillMd, join(destDir, "SKILL.md"));
    }

    for (const f of readdirSync(join(sourceRoot, d.name))) {
      if (f !== "SKILL.md") {
        const src = join(sourceRoot, d.name, f);
        const dest = containedPath(destDir, f, "Skill destination");
        try { cpSync(src, dest, { recursive: true }); } catch { /* skip */ }
        try {
          assertTreeContained(skillsDir, destDir, "Skill destination");
        } catch (error) {
          rmSync(destDir, { recursive: true, force: true });
          throw error;
        }
      }
    }
    count++;
  }
  return count;
}

function installFlatMd(repoDir: string, skillsDir: string, sourcePrefix: string, sourceUrl: string, license: string): number {
  let count = 0;
  const subdirs = readdirSync(repoDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith(".") && d.name !== "integrations" && d.name !== "examples" && d.name !== "scripts" && d.name !== "node_modules");

  for (const cat of subdirs) {
    const catDir = join(repoDir, cat.name);
    const mdFiles = readdirSync(catDir).filter(
      (f) => f.endsWith(".md") && f !== "README.md" && f !== "CONTRIBUTING.md" && f !== "LICENSE",
    );

    for (const mdFile of mdFiles) {
      const content = readFileSync(join(catDir, mdFile), "utf-8");
      const { name, description, body } = extractFrontmatter(content);
      if (!name) continue;

      let slug = basename(mdFile, ".md");
      const prefixMatch = slug.match(new RegExp(`^${cat.name}-`));
      if (prefixMatch) slug = slug.slice(prefixMatch[0]!.length);
      if (!slug) continue;

      const destDir = skillDestination(skillsDir, sourcePrefix, slug);
      mkdirSync(destDir, { recursive: true });
      writeFileSync(
        join(destDir, "SKILL.md"),
        `---\nname: ${name}\ndescription: ${description}\nsource: community\nsource_name: ${sourcePrefix}\nattribution: |\n  Originally from ${sourceUrl}\n  License: ${license || "unknown"}\n---\n\n${body}\n`,
      );
      count++;
    }
  }
  return count;
}

export async function skillInstallCommand(
  sourceArg?: string,
  options?: { force?: boolean; path?: string; sha256?: string },
): Promise<void> {
  const registry = getRegistry();
  const skillsDir = join(process.cwd(), ".opencode", "skills");

  if (!sourceArg) {
    console.log("\n  Recommended Starter Packs");
    console.log("  ────────────────────────\n");
    console.log("  Minimal Viable Power (3 sources):");
    console.log("    npx 0xray skill:install superpowers");
    console.log("    npx 0xray skill:install anthropic-skills");
    console.log("    npx 0xray skill:install ui-ux-pro-max");
    console.log("    → 80% of daily gains for most devs\n");
    console.log("  Full Pro Setup (5 sources):");
    console.log("    npx 0xray skill:install superpowers");
    console.log("    npx 0xray skill:install anthropic-skills");
    console.log("    npx 0xray skill:install antigravity");
    console.log("    npx 0xray skill:install impeccable");
    console.log("    npx 0xray skill:install ui-ux-pro-max");
    console.log("    → The current meta for power users\n");
    console.log("  Agency / Team Mode (4 sources):");
    console.log("    npx 0xray skill:install agency-agents");
    console.log("    npx 0xray skill:install superpowers");
    console.log("    npx 0xray skill:install antigravity");
    console.log("    npx 0xray skill:install ui-ux-pro-max");
    console.log();
    console.log("  Add specialized sources as needed:");
    console.log("    Web3    → npx 0xray skill:install ai-web3-security");
    console.log("    Vue     → npx 0xray skill:install vuejs-nuxt");
    console.log("    Gemini  → npx 0xray skill:install gemini-skills");
    console.log("    MiniMax → npx 0xray skill:install minimax");
    console.log();
    console.log("  Re-install to update community skills:");
    console.log("    npx 0xray skill:install <source-name>   # removes old, installs fresh");
    console.log();
    console.log("  Available sources:\n");
    for (const s of registry.sources) {
      const installed = existsSync(join(skillsDir, `${s.name}--`));
      console.log(`    ${s.name.padEnd(22)} [${installed ? "installed" : "available"}] ${s.license ? `(${s.license})` : ""}`);
      console.log(`    ${"".padEnd(22)} ${s.url}`);
      if (s.description) console.log(`    ${"".padEnd(22)} ${s.description}`);
      console.log();
    }
    console.log("  Usage:");
    console.log("    npx 0xray skill:install <source-name>");
    console.log("    npx 0xray skill:install <github-url>");
    console.log("    npx 0xray skill:install <url> --path <subdir>");
    console.log();
    console.log("  Community skills are namespaced (e.g., agency-agents--code-review)");
    console.log("  Framework skills are never overwritten.");
    console.log("  Re-installing a source refreshes all its skills.");
    return;
  }

  validateSkillInstallInput(sourceArg, options);
  const source = findSource(sourceArg);
  const url = source?.url || sourceArg;
  const license = source?.license || "unknown";
  const sourcePrefix = resolveSourcePrefix(sourceArg, source);

  const tmpDir = join(process.cwd(), ".opencode", "_tmp", "install");
  validateSha256(options?.sha256);
  validateSha256(source?.sha256);
  if (
    options?.sha256 !== undefined &&
    source?.sha256 !== undefined &&
    options.sha256.toLowerCase() !== source.sha256.toLowerCase()
  ) {
    throw new Error("Skill content hash does not match the registered source.");
  }
  const expectedHash = source?.sha256 ?? options?.sha256;
  assertProjectInstallPath(tmpDir);
  assertProjectInstallPath(skillsDir);
  let count = 0;
  let removed = 0;
  let format: RepoFormat = "unknown";
  try {
    console.log("  Downloading " + url + "...");
    const downloaded = cloneRepo(url, tmpDir);
    const repoDir = containedPath(tmpDir, relative(tmpDir, downloaded), "Downloaded repository");
    if (lstatSync(downloaded).isSymbolicLink() || repoDir === realpathSync(tmpDir)) {
      throw new Error("Downloaded repository must be a directory inside the temporary download directory.");
    }

    const searchDir = containedPath(repoDir, options?.path || ".", "Skill path");
    assertTreeContained(repoDir, searchDir);
    const detected = detectFormat(searchDir);
    format = detected.format;
    const root = containedPath(repoDir, relative(repoDir, detected.root), "Skill path");

    const contentHash = hashSkillTree(searchDir);
    if (expectedHash !== undefined) {
      const actual = Buffer.from(contentHash, "hex");
      const expected = Buffer.from(expectedHash, "hex");
      if (!timingSafeEqual(actual, expected)) {
        throw new Error("Skill content hash verification failed.");
      }
    }
    console.log("  Content SHA-256: " + contentHash);
    if (expectedHash === undefined) {
      console.warn("Warning: unpinned remote skill (sha256: " + contentHash + "); pass --sha256 to pin");
    }

    assertProjectInstallPath(skillsDir);
    // Validate existing destinations before removing or replacing any installed skills.
    if (existsSync(skillsDir)) {
      for (const entry of readdirSync(skillsDir)) {
        if (entry.startsWith(sourcePrefix + "--")) {
          containedPath(skillsDir, entry, "Skill destination");
          assertTreeContained(skillsDir, join(skillsDir, entry), "Skill destination");
        }
      }
    }

    mkdirSync(skillsDir, { recursive: true });
    removed = cleanSourceSkills(skillsDir, sourcePrefix);
    if (removed > 0) {
      console.log("  Removed " + removed + " existing skills from " + sourcePrefix + " (re-install)");
    }

    if (format === "skill-folders") {
      count = installSkillFolders(root, skillsDir, sourcePrefix, url, license);
    } else if (format === "flat-md") {
      count = installFlatMd(root, skillsDir, sourcePrefix, url, license);
    } else if (format === "single-md") {
      console.log("  Note: This repo uses CLAUDE.md format (tool/package), not SKILL.md format.");
      console.log("  Skipping installation - consider installing via the project's native CLI.");
      count = 0;
    } else {
      console.log("  Could not detect skill format. Looking for SKILL.md folders at root...");
      count = installSkillFolders(searchDir, skillsDir, sourcePrefix, url, license);
      if (count === 0) {
        count = installFlatMd(searchDir, skillsDir, sourcePrefix, url, license);
      }
    }
  } finally {
    assertProjectInstallPath(dirname(tmpDir));
    rmSync(tmpDir, { recursive: true, force: true });
  }

  console.log(`  Installed ${count} skills (${format}) → .opencode/skills/${sourcePrefix}--*/`);
  if (removed > 0) {
    console.log(`  (refreshed: ${removed} removed, ${count} installed)`);
  }

  const total = readdirSync(skillsDir).filter((d) =>
    existsSync(join(skillsDir, d, "SKILL.md")),
  ).length;
  console.log(`  Total skills available: ${total}`);
}

export async function skillRegistryCommand(
  action?: string,
  args?: Record<string, string>,
): Promise<void> {
  if (!action || action === "list") {
    const registry = getRegistry();
    const localPath = getLocalRegistryPath();
    const localNames = existsSync(localPath)
      ? new Set(JSON.parse(readFileSync(localPath, "utf-8")).sources.map((s: RegistrySource) => s.name))
      : new Set<string>();

    console.log("\n  Skills Registry\n  ===============\n");
    if (registry.sources.length === 0) {
      console.log("  No sources.\n");
      return;
    }
    for (const s of registry.sources) {
      const origin = localNames.has(s.name) ? "local" : "bundled";
      console.log(`    ${s.name.padEnd(22)} [${origin}] ${s.license ? `(${s.license})` : ""}`);
      console.log(`    ${"".padEnd(22)} ${s.url}`);
      if (s.description) console.log(`    ${"".padEnd(22)} ${s.description}`);
      console.log();
    }
    return;
  }

  if (action === "add") {
    const name = args?.name;
    const url = args?.url;
    if (!name || !url) {
      console.log("\n  Usage: npx 0xray skill:registry add --name <name> --url <url>\n");
      console.log("  Options:");
      console.log("    --name <name>          Unique source name");
      console.log("    --url <github-url>     Repository URL");
      console.log("    --desc <description>   Short description");
      console.log("    --license <license>    License (e.g. MIT, Apache-2.0)");
      return;
    }

    validateDirectoryName(name, "skill source name");
    requireRepoSlug(url);
    validateSha256(args?.sha256);

    const localPath = getLocalRegistryPath();
    assertProjectInstallPath(localPath);
    let existing = { sources: [] } as LocalRegistry;
    if (existsSync(localPath)) {
      existing = JSON.parse(readFileSync(localPath, "utf-8"));
    }

    const src: RegistrySource = {
      name,
      url,
      description: args?.desc || args?.description,
      license: args?.license,
      ...(args?.sha256 !== undefined ? { sha256: args.sha256.toLowerCase() } : {}),
    };

    const idx = existing.sources.findIndex((s) => s.name === name);
    if (idx >= 0) {
      existing.sources[idx] = src;
      console.log(`  Updated: ${name}`);
    } else {
      existing.sources.push(src);
      console.log(`  Added: ${name}`);
    }

    mkdirSync(dirname(localPath), { recursive: true });
    writeFileSync(localPath, JSON.stringify(existing, null, 2) + "\n");
    console.log(`  Saved to ${localPath}`);
    return;
  }

  if (action === "remove") {
    const name = args?.name || args?.["_"]?.[0];
    if (!name) {
      console.log("  Usage: npx 0xray skill:registry remove --name <name>");
      return;
    }

    const localPath = getLocalRegistryPath();
    assertProjectInstallPath(localPath);
    if (!existsSync(localPath)) {
      console.log(`  "${name}" not found in local registry.`);
      return;
    }

    const existing = JSON.parse(readFileSync(localPath, "utf-8")) as LocalRegistry;
    const idx = existing.sources.findIndex((s) => s.name === name);
    if (idx < 0) {
      console.log(`  "${name}" not found in local registry.`);
      return;
    }

    existing.sources.splice(idx, 1);
    writeFileSync(localPath, JSON.stringify(existing, null, 2) + "\n");
    console.log(`  Removed: ${name}`);
    return;
  }

  console.log(`  Unknown action: ${action}`);
  console.log("  Usage: npx 0xray skill:registry [list|add|remove]");
}

// ── Cross-platform builtin skill sync ────────────────────────────────
// Each platform's install command calls this to copy framework skills.
export function syncBuiltinSkills(targetSkillsDir: string, packageRoot?: string): number {
  const root = packageRoot ?? join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
  const candidateDirs = [
    join(root, "dist", "skills"),
    join(root, "src", "skills"),
  ];
  const sourceDir = candidateDirs.find(existsSync);
  if (!sourceDir) return 0;

  let copied = 0;
  try {
    if (!existsSync(targetSkillsDir)) mkdirSync(targetSkillsDir, { recursive: true });
    for (const entry of readdirSync(sourceDir, { withFileTypes: true })) {
      let linkedDir = false;
      if (entry.isSymbolicLink()) {
        try {
          linkedDir = statSync(join(sourceDir, entry.name)).isDirectory();
        } catch {
          linkedDir = false;
        }
      }
      if (!entry.isDirectory() && !linkedDir) continue;
      const skillMd = join(sourceDir, entry.name, "SKILL.md");
      if (!existsSync(skillMd)) continue;
      const destMd = join(targetSkillsDir, entry.name, "SKILL.md");
      const destDir = dirname(destMd);
      if (!existsSync(destDir)) mkdirSync(destDir, { recursive: true });
      if (existsSync(destMd) && statSync(skillMd).mtime <= statSync(destMd).mtime) continue;
      copyFileSync(skillMd, destMd);
      copied++;
    }
  } catch {
    // best-effort
  }
  return copied;
}
