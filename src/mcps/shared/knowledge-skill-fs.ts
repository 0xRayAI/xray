import * as fs from "fs";
import * as path from "path";
import { AsyncLocalStorage } from "async_hooks";

/** Shared workspace boundary for every knowledge-skills filesystem operation (#1490). */
export const KNOWLEDGE_FS_LIMITS = {
  maxFileBytes: 2 * 1024 * 1024,
  maxTotalReadBytes: 64 * 1024 * 1024,
  maxFileReads: 2000,
  maxDirectoryEntries: 10000,
  maxDepth: 10,
  maxResults: 1000,
  timeoutMs: 10000,
  maxResponseBytes: 2 * 1024 * 1024,
} as const;

export class KnowledgeFsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "KnowledgeFsError";
  }
}

interface Budget {
  cwd: string;
  root: string;
  started: number;
  entries: number;
  reads: number;
  bytes: number;
  depths: Map<string, number>;
}

const storage = new AsyncLocalStorage<Budget>();
let fallback: Budget | undefined;

function createBudget(): Budget {
  const cwd = path.resolve(process.cwd());
  return {
    cwd,
    root: fs.realpathSync(cwd),
    started: Date.now(),
    entries: 0,
    reads: 0,
    bytes: 0,
    depths: new Map(),
  };
}

function budget(): Budget {
  const current = storage.getStore();
  if (current) return current;
  // Direct helper calls outside a tool invocation still share a bounded budget.
  const cwd = path.resolve(process.cwd());
  if (!fallback || fallback.cwd !== cwd || Date.now() - fallback.started > KNOWLEDGE_FS_LIMITS.timeoutMs) {
    fallback = createBudget();
  }
  return fallback;
}

const READABLE_EXTENSIONS = new Set([
  ".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs",
  ".py", ".pyi", ".java", ".kt", ".kts", ".scala", ".go", ".rs",
  ".c", ".h", ".cc", ".cpp", ".cxx", ".hpp", ".hh", ".cs", ".fs",
  ".php", ".rb", ".swift", ".m", ".mm", ".dart", ".lua", ".r",
  ".ex", ".exs", ".erl", ".clj", ".vue", ".svelte", ".astro",
  ".html", ".htm", ".css", ".scss", ".sass", ".less",
  ".sh", ".bash", ".ps1", ".sql", ".prisma", ".graphql", ".gql", ".proto",
  ".json", ".jsonc", ".json5", ".yaml", ".yml", ".toml", ".xml", ".ini",
  ".md", ".mdx", ".markdown", ".txt", ".rst", ".adoc", ".csv",
  ".gradle", ".tf", ".hcl", ".map",
]);

const READABLE_NAMES = new Set([
  "dockerfile", "makefile", "gemfile", "rakefile", "procfile", "jenkinsfile",
  "go.mod", "go.sum", "license", "readme", ".gitignore", ".dockerignore",
  ".editorconfig", ".eslintrc", ".prettierrc", ".babelrc",
]);

const SENSITIVE_DIRS = new Set([".git", ".ssh", ".aws", ".gnupg", ".hg", ".svn"]);

function isSensitive(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    SENSITIVE_DIRS.has(lower) ||
    lower === ".env" ||
    lower.startsWith(".env.") ||
    [".npmrc", ".netrc", ".pypirc", ".git-credentials", "id_rsa", "id_dsa", "id_ecdsa", "id_ed25519", "credentials.json", "secrets.json"].includes(lower) ||
    /\.(pem|key|p12|pfx|jks|keystore|kdbx)$/.test(lower)
  );
}

function isReadableName(file: string): boolean {
  const base = path.basename(file).toLowerCase();
  if (isSensitive(base)) return false;
  return READABLE_NAMES.has(base) || READABLE_EXTENSIONS.has(path.extname(base));
}

function within(root: string, candidate: string): boolean {
  const rel = path.relative(root, candidate);
  return rel === "" || (rel !== ".." && !rel.startsWith(".." + path.sep) && !path.isAbsolute(rel));
}

function lstatOptional(file: string): fs.Stats | undefined {
  try {
    return fs.lstatSync(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

function checkTime(b: Budget): void {
  if (Date.now() - b.started > KNOWLEDGE_FS_LIMITS.timeoutMs) {
    throw new KnowledgeFsError("Filesystem operation exceeded the time limit.");
  }
}

/**
 * Resolve a path under a trusted root. Every existing component below that root
 * must be a real directory or regular file; symbolic links are never followed.
 */
export function safeResolvePath(
  root: string,
  userPath: unknown,
  options: { mode?: "read" | "write" } = {},
): string {
  if (typeof userPath !== "string" || userPath.length === 0 || userPath.length > 4096) {
    throw new KnowledgeFsError("Invalid filesystem path.");
  }
  if (userPath.includes("\0")) {
    throw new KnowledgeFsError("Invalid filesystem path.");
  }
  if (userPath.split(/[\\/]/).includes("..")) {
    throw new KnowledgeFsError("Path must stay inside the workspace.");
  }
  if (path.sep === "/" && (userPath.includes("\\") || /^[A-Za-z]:/.test(userPath))) {
    throw new KnowledgeFsError("Invalid filesystem path.");
  }

  const base = path.resolve(root);
  const realRoot = fs.realpathSync(base);
  const candidate = path.resolve(base, userPath);
  let relativePath: string;
  if (within(base, candidate)) relativePath = path.relative(base, candidate);
  else if (within(realRoot, candidate)) relativePath = path.relative(realRoot, candidate);
  else throw new KnowledgeFsError("Path must stay inside the workspace.");

  const parts = relativePath ? relativePath.split(path.sep) : [];
  let current = realRoot;
  let missing = false;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!;
    if (isSensitive(part)) {
      throw new KnowledgeFsError("Access to sensitive files is not allowed.");
    }
    current = path.join(current, part);
    if (missing) continue;
    const st = lstatOptional(current);
    if (!st) {
      missing = true;
      continue;
    }
    if (st.isSymbolicLink()) {
      throw new KnowledgeFsError("Symbolic links are not allowed.");
    }
    if (i < parts.length - 1) {
      if (!st.isDirectory()) throw new KnowledgeFsError("Path parent is not a directory.");
    } else if (!st.isFile() && !st.isDirectory()) {
      throw new KnowledgeFsError("Only regular files and directories are allowed.");
    } else if (options.mode === "write" && st.isFile() && st.nlink > 1) {
      throw new KnowledgeFsError("Hard-linked files cannot be written.");
    }
  }
  if (!within(realRoot, current)) {
    throw new KnowledgeFsError("Path must stay inside the workspace.");
  }
  return current;
}

function resolveWorkspace(userPath: unknown, mode: "read" | "write" = "read"): string {
  const b = budget();
  checkTime(b);
  return safeResolvePath(b.cwd, userPath, { mode });
}

export function clampDepth(value: unknown, defaultDepth: number = KNOWLEDGE_FS_LIMITS.maxDepth): number {
  if (value === undefined) return defaultDepth;
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(KNOWLEDGE_FS_LIMITS.maxDepth, Math.floor(value)));
}

export function clampResults(value: unknown, defaultValue: number = 100): number {
  if (value === undefined) return defaultValue;
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(KNOWLEDGE_FS_LIMITS.maxResults, Math.floor(value)));
}

function existsSync(userPath: string): boolean {
  const resolved = resolveWorkspace(userPath);
  return lstatOptional(resolved) !== undefined;
}

function statSync(userPath: string): fs.Stats {
  const resolved = resolveWorkspace(userPath);
  const st = fs.lstatSync(resolved);
  if (st.isSymbolicLink() || (!st.isFile() && !st.isDirectory())) {
    throw new KnowledgeFsError("Only regular files and directories are allowed.");
  }
  return st;
}

function readFileSync(userPath: string, _encoding: BufferEncoding = "utf8"): string {
  const resolved = resolveWorkspace(userPath);
  if (!isReadableName(resolved)) {
    throw new KnowledgeFsError("File type is not allowed.");
  }
  const b = budget();
  const before = fs.lstatSync(resolved);
  if (!before.isFile()) throw new KnowledgeFsError("Only regular files can be read.");
  if (before.size > KNOWLEDGE_FS_LIMITS.maxFileBytes) {
    throw new KnowledgeFsError("File exceeds the size limit.");
  }
  if (b.reads >= KNOWLEDGE_FS_LIMITS.maxFileReads) {
    throw new KnowledgeFsError("File read count exceeds the limit.");
  }
  b.reads++;

  const fd = fs.openSync(
    resolved,
    fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0),
  );
  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile() || st.dev !== before.dev || st.ino !== before.ino) {
      throw new KnowledgeFsError("File changed while being opened.");
    }
    if (st.size > KNOWLEDGE_FS_LIMITS.maxFileBytes) {
      throw new KnowledgeFsError("File exceeds the size limit.");
    }
    if (b.bytes + st.size > KNOWLEDGE_FS_LIMITS.maxTotalReadBytes) {
      throw new KnowledgeFsError("Total file reads exceed the size limit.");
    }
    // Read at most one byte beyond the checked size to detect concurrent growth.
    const buffer = Buffer.alloc(st.size + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const n = fs.readSync(fd, buffer, offset, buffer.length - offset, null);
      if (n === 0) break;
      offset += n;
    }
    if (offset > st.size) throw new KnowledgeFsError("File changed while being read.");
    b.bytes += offset;
    return buffer.subarray(0, offset).toString("utf8");
  } finally {
    fs.closeSync(fd);
  }
}

function listDirectory(resolved: string, b: Budget): fs.Dirent[] {
  const depth = b.depths.get(resolved) ?? 0;
  if (depth > KNOWLEDGE_FS_LIMITS.maxDepth) return [];
  const entries: fs.Dirent[] = [];
  const dir = fs.opendirSync(resolved);
  try {
    while (b.entries < KNOWLEDGE_FS_LIMITS.maxDirectoryEntries) {
      checkTime(b);
      const entry = dir.readSync();
      if (!entry) break;
      b.entries++;
      if (entry.isSymbolicLink() || isSensitive(entry.name)) continue;
      if (!entry.isFile() && !entry.isDirectory()) continue;
      if (entry.isDirectory()) {
        if (depth >= KNOWLEDGE_FS_LIMITS.maxDepth) continue;
        const child = path.join(resolved, entry.name);
        const previous = b.depths.get(child);
        b.depths.set(child, previous === undefined ? depth + 1 : Math.min(previous, depth + 1));
      }
      entries.push(entry);
    }
  } finally {
    dir.closeSync();
  }
  return entries;
}

function readdirSync(userPath: string): string[];
function readdirSync(userPath: string, options: { withFileTypes: true; recursive?: false }): fs.Dirent[];
function readdirSync(userPath: string, options: { recursive: true; withFileTypes?: false }): string[];
function readdirSync(
  userPath: string,
  options?: { withFileTypes?: boolean; recursive?: boolean },
): string[] | fs.Dirent[] {
  const resolved = resolveWorkspace(userPath);
  const b = budget();
  const entries = listDirectory(resolved, b);
  if (options?.withFileTypes) return entries;
  if (!options?.recursive) return entries.map((e) => e.name);

  const result: string[] = [];
  const queue: Array<{ dir: string; entries: fs.Dirent[] }> = [{ dir: resolved, entries }];
  for (let i = 0; i < queue.length; i++) {
    const item = queue[i]!;
    for (const entry of item.entries) {
      const full = path.join(item.dir, entry.name);
      result.push(path.relative(resolved, full));
      if (entry.isDirectory() && b.entries < KNOWLEDGE_FS_LIMITS.maxDirectoryEntries) {
        queue.push({ dir: full, entries: listDirectory(resolveWorkspace(full), b) });
      }
    }
  }
  return result;
}

const TEST_FILE = /^[^/\\]+\.(test|spec)\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;

/** Create a new test file inside the workspace. Existing files are never overwritten. */
export function validateTestFilePath(userPath: string): string {
  const resolved = resolveWorkspace(userPath, "write");
  const base = path.basename(resolved);
  if (!TEST_FILE.test(base) || base.startsWith(".")) {
    throw new KnowledgeFsError("Only .test or .spec JavaScript and TypeScript files can be written.");
  }
  if (lstatOptional(resolved)) {
    throw new KnowledgeFsError("Test file already exists; overwriting is not allowed.");
  }
  return resolved;
}

export function writeNewTestFile(userPath: string, content: string): string {
  const resolved = validateTestFilePath(userPath);
  if (Buffer.byteLength(content, "utf8") > KNOWLEDGE_FS_LIMITS.maxFileBytes) {
    throw new KnowledgeFsError("Generated test file exceeds the size limit.");
  }
  const b = budget();
  const parent = path.dirname(resolved);
  const rel = path.relative(b.root, parent);
  let current = b.root;
  for (const part of rel ? rel.split(path.sep) : []) {
    current = path.join(current, part);
    resolveWorkspace(current, "write");
    try {
      fs.mkdirSync(current);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
    const checked = resolveWorkspace(current, "write");
    if (!fs.lstatSync(checked).isDirectory()) {
      throw new KnowledgeFsError("Path parent is not a directory.");
    }
  }
  const checked = validateTestFilePath(resolved);
  const fd = fs.openSync(
    checked,
    fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | (fs.constants.O_NOFOLLOW ?? 0),
    0o600,
  );
  try {
    fs.writeFileSync(fd, content, "utf8");
  } finally {
    fs.closeSync(fd);
  }
  return checked;
}

/** Drop-in replacement for the synchronous fs calls used by knowledge-skills servers. */
export const knowledgeFs = { existsSync, statSync, readFileSync, readdirSync };

const PATH_ARGS = [
  "filePath", "basePath", "rootDir", "directory", "path", "projectRoot",
  "schemaFile", "codePath", "docsPath", "projectPath", "sourceFile",
];

/** Validate caller-supplied paths before a handler can normalize or swallow them. */
export function validateKnowledgeFsArgs(serverName: string, args: unknown): unknown {
  if (!args || typeof args !== "object" || Array.isArray(args)) return args;
  const input = args as Record<string, unknown>;
  const output: Record<string, unknown> = { ...input };

  for (const key of PATH_ARGS) {
    const value = input[key];
    if (value === undefined || value === null) continue;
    resolveWorkspace(value);
  }
  if (input.files !== undefined) {
    if (!Array.isArray(input.files) || input.files.length > KNOWLEDGE_FS_LIMITS.maxResults) {
      throw new KnowledgeFsError("Invalid file list or too many files.");
    }
    for (const file of input.files) resolveWorkspace(file);
  }
  if (serverName === "testing-strategy" && input.testFilePath !== undefined) {
    const project = typeof input.directory === "string" && input.directory
      ? resolveWorkspace(input.directory)
      : budget().root;
    if (typeof input.testFilePath !== "string") throw new KnowledgeFsError("Invalid filesystem path.");
    const target = path.isAbsolute(input.testFilePath)
      ? resolveWorkspace(input.testFilePath, "write")
      : safeResolvePath(project, input.testFilePath, { mode: "write" });
    if (input.write === true) validateTestFilePath(target);
  }
  if (serverName === "performance-optimization" && input.testFile) {
    const project = typeof input.projectRoot === "string" ? input.projectRoot : ".";
    const projectDir = resolveWorkspace(project);
    if (typeof input.testFile !== "string") throw new KnowledgeFsError("Invalid filesystem path.");
    safeResolvePath(projectDir, input.testFile);
  }
  if (Object.hasOwn(input, "maxDepth") && input.maxDepth !== undefined) {
    output.maxDepth = clampDepth(input.maxDepth);
  }
  for (const key of ["maxResults", "maxMatches"]) {
    if (Object.hasOwn(input, key) && input[key] !== undefined) {
      output[key] = clampResults(input[key]);
    }
  }
  return output;
}

export async function withKnowledgeFsBudget<T>(fn: () => Promise<T> | T): Promise<T> {
  return storage.run(createBudget(), fn);
}

export function limitKnowledgeResponse<T>(result: T): T {
  if (result === undefined) return result;
  const serialized = JSON.stringify(result);
  if (serialized !== undefined && Buffer.byteLength(serialized, "utf8") > KNOWLEDGE_FS_LIMITS.maxResponseBytes) {
    throw new KnowledgeFsError("Tool response exceeds the size limit.");
  }
  return result;
}
