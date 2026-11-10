import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const backend = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const root = path.resolve(backend, "..");
const work = await mkdtemp(path.join(os.tmpdir(), "bidmi-phase37-artifacts-"));
const scratch = path.join(work, "scratch");
const artifacts = path.join(work, "artifacts");
await Promise.all([mkdir(scratch, { mode: 0o700 }), mkdir(artifacts, { mode: 0o700 })]);
const secret = `synthetic-phase37-${randomUUID()}`;
const env = { ...process.env, BACKUP_ENCRYPTION_KEY: secret };

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? root,
    env: options.env ?? env,
    encoding: null,
    maxBuffer: 16 * 1024 * 1024,
    timeout: 30_000,
    windowsHide: true,
  });
  if (result.error) throw result.error;
  return { code: result.status ?? 1, stdout: result.stdout ?? Buffer.alloc(0), stderr: result.stderr?.toString("utf8") ?? "" };
}

function resolve(name) {
  const result = run("where.exe", [`${name}.exe`]);
  const found = result.stdout.toString("utf8").split(/\r?\n/).find(Boolean);
  if (result.code !== 0 || !found) throw new Error(`Required tool unavailable: ${name}.exe`);
  return found.trim();
}

function success(label, result) {
  if (result.code !== 0) throw new Error(`${label} failed (exit ${result.code}): ${result.stderr.slice(-800)}`);
  return result.stdout;
}

async function checksum(file) {
  const hash = createHash("sha256").update(await readFile(file)).digest("hex");
  await writeFile(`${file}.sha256`, `${hash}  ${path.basename(file)}\n`, { mode: 0o600 });
}

function verify(db, uploads, tmp, key = secret) {
  const cygpath = resolve("cygpath");
  const tmpPosix = success("map secure temporary directory", run(cygpath, ["-u", tmp])).toString("utf8").trim();
  const shell = resolve("sh");
  return run(shell, ["infra/scripts/verify-backup-artifacts.sh", db, uploads], {
    env: { ...env, TMPDIR: tmpPosix, BACKUP_ENCRYPTION_KEY: key },
  });
}

let failed;
try {
  const openssl = resolve("openssl");
  const gzip = resolve("gzip");
  const tar = resolve("tar");
  const dbName = `bidmi-db-${randomUUID()}.sql.gz.enc`;
  const uploadsName = `bidmi-uploads-${randomUUID()}.tar.gz.enc`;
  const dump = path.join(work, "synthetic.sql");
  const dbGzip = path.join(work, "synthetic.sql.gz");
  const uploadsDir = path.join(work, "uploads");
  const uploadGzip = path.join(work, "synthetic.tar.gz");
  const dbArtifact = path.join(artifacts, dbName);
  const uploadsArtifact = path.join(artifacts, uploadsName);
  await mkdir(uploadsDir, { mode: 0o700 });
  await writeFile(dump, "--\n-- PostgreSQL database dump\n-- Synthetic artifact integrity fixture only\nSELECT 1;\n", { mode: 0o600 });
  await writeFile(path.join(uploadsDir, "synthetic.txt"), "synthetic upload fixture only\n", { mode: 0o600 });
  const zippedDump = success("gzip synthetic SQL", run(gzip, ["-9", "-c", dump]));
  await writeFile(dbGzip, zippedDump, { mode: 0o600 });
  success("archive synthetic uploads", run(tar, ["-czf", uploadGzip, "-C", uploadsDir, "."]));
  success("encrypt synthetic database artifact", run(openssl, ["enc", "-aes-256-cbc", "-salt", "-in", dbGzip, "-out", dbArtifact, "-pass", "env:BACKUP_ENCRYPTION_KEY", "-md", "sha256", "-pbkdf2", "-iter", "1000000"]));
  success("encrypt synthetic uploads artifact", run(openssl, ["enc", "-aes-256-cbc", "-salt", "-in", uploadGzip, "-out", uploadsArtifact, "-pass", "env:BACKUP_ENCRYPTION_KEY", "-md", "sha256", "-pbkdf2", "-iter", "1000000"]));
  await checksum(dbArtifact);
  await checksum(uploadsArtifact);

  let result = verify(dbArtifact, uploadsArtifact, scratch);
  assert.equal(result.code, 0, `valid encrypted artifacts should verify: ${result.stderr}`);
  assert.match(`${result.stdout}${result.stderr}`, /hashes, decryption, gzip, and archive checks passed/);
  assert.deepEqual(await readdir(scratch), [], "success must remove decrypted temporary artifacts");
  console.log("PASS valid synthetic encrypted database and upload artifacts verify; temporary plaintext removed");

  const originalCipher = await readFile(dbArtifact);
  const changedCipher = Buffer.from(originalCipher);
  changedCipher[Math.floor(changedCipher.length / 2)] ^= 0x01;
  await writeFile(dbArtifact, changedCipher);
  result = verify(dbArtifact, uploadsArtifact, scratch);
  assert.notEqual(result.code, 0, "modified ciphertext must fail integrity verification");
  await writeFile(dbArtifact, originalCipher);
  assert.deepEqual(await readdir(scratch), [], "ciphertext failure must clean temporary plaintext");
  console.log("PASS modified ciphertext rejected; temporary files removed");

  const dbSidecar = `${dbArtifact}.sha256`;
  const savedSidecar = await readFile(dbSidecar);
  await rm(dbSidecar);
  result = verify(dbArtifact, uploadsArtifact, scratch);
  assert.notEqual(result.code, 0, "missing sidecar must fail");
  await writeFile(dbSidecar, "0".repeat(64) + "  wrong-name.sql.gz.enc\n", { mode: 0o600 });
  result = verify(dbArtifact, uploadsArtifact, scratch);
  assert.notEqual(result.code, 0, "malformed sidecar must fail");
  await writeFile(dbSidecar, savedSidecar, { mode: 0o600 });
  assert.deepEqual(await readdir(scratch), [], "sidecar failures must clean temporary plaintext");
  console.log("PASS missing and malformed authentication/checksum sidecars rejected");

  result = verify(dbArtifact, uploadsArtifact, scratch, `${secret}-wrong`);
  assert.notEqual(result.code, 0, "wrong encryption key must fail");
  assert.deepEqual(await readdir(scratch), [], "wrong-key failure must clean temporary plaintext");
  console.log("PASS incorrect synthetic key rejected; no temporary secret or decrypted file retained");
  console.log("BACKUP_ARTIFACT_TOTALS {\"passed\":4,\"failed\":0,\"skipped\":0}");
} catch (error) {
  failed = error;
} finally {
  try {
    await rm(work, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  } catch (error) {
    failed ??= new Error(`Synthetic artifact temp cleanup failed: ${error.message}`);
  }
}

if (failed) {
  console.error(`BACKUP_ARTIFACT_REHEARSAL_FAILED: ${failed.message}`);
  process.exitCode = 1;
} else {
  console.log("SYNTHETIC_ARTIFACT_TEMP_CLEANUP=removed");
}
