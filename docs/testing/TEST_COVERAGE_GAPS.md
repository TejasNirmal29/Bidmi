# Test Coverage Gaps

## Release blockers

1. The persistent Phase 14 runtime has Razorpay provider mode disabled and checkout disabled. Its approved local policy has six paid price mappings. Startup does not enable trial catalog or trial entitlement bridge flags.
2. The persistent database has no Basic free-trial catalog. Do not claim an active trial account or welcome popup until a supported local-only policy and fixture path is available.
3. Mailpit and an email worker are not configured in the persistent Phase 14 runtime. Registration email delivery is not verified there.
4. The browser suite completed with 135 passed, 0 failed and 3 shard skips. The trial recovery test skipped because its guarded fixture was not supplied. Two production-bundle checks skipped in shard 3 and passed in Phase 32.
5. No separate focused RFQ rerun was done after the final assertions. The later full 607-case suite included those assertions and passed.
6. GitHub Actions jobs failed before their first step. The available logs do not show why. The account previously reported exhausted Actions minutes; verify current quota with the repository owner.
7. `gitleaks` and `actionlint` are not installed in this shell.

## Inventory limits

The inventory covers 192 source test/spec files and 716 literal named test declarations. Six files do not match the literal-title parser and need manual review. A file's presence does not prove execution. The inventory uses explicit `NOT RUN`, `PENDING` and `BUILD/LINT ONLY` statuses.

## Local fixture limits

The verified database is `bidmi_phase14_local` on loopback port 55435 with role `bidmi_phase14`. It contains a Business demo organization and synthetic Buyer, Vendor, Platform Admin and Iravya Procurement accounts. Credentials remain in the ignored local fixture manifest. Keep the app on ports 5174 and 5000. No production database or external Razorpay operation was used.

## Release decision

NO-GO until security scanners run, a safe persistent trial demo is available, and mandatory GitHub checks pass on the final PR head.
