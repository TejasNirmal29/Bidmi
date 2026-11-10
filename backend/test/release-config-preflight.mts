import { readFile } from "node:fs/promises";
import { evaluateReleaseConfigPreflight } from "../src/modules/billing/domain/release-config-preflight.mts";

let evidence: unknown;
const evidenceFile = process.env.BIDMI_RELEASE_PREFLIGHT_EVIDENCE_FILE;
if (evidenceFile) {
  try { evidence = JSON.parse(await readFile(evidenceFile, "utf8")); }
  catch { evidence = undefined; }
}
const result = evaluateReleaseConfigPreflight(process.env, evidence);
// Intentionally emit only fixed check names and status enums; never values or raw errors.
process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
process.exitCode = result.ready ? 0 : 1;
