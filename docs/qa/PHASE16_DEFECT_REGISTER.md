# Phase 16 Defect and Blocker Register

| Item | Classification | Status / next action |
|---|---|---|
| Shared auth title default lacked level-one semantics | Accessibility defect | Fixed in `frontend/src/layouts/AuthPageShell/index.jsx`; build and browser suite passed |
| Cold lazy route assertions timed out in browser suite | Test reliability defect | Added bounded waits and semantic checks; full selected suite passed on clean isolated restart |
| Local stop helper could reject recorded timestamp under locale conversion | Local test infrastructure defect | Fixed invariant parsing and identity-matched stop; helper validated |
| Full procurement lifecycle E2E absent | Coverage blocker | Create synthetic lifecycle workflow tests before release |
| Full UI control/API/document permission inventory absent | Coverage blocker | Expand route-by-route inventory and actual control interaction suite |
| Destructive legacy Procurement migration | Data-safety blocker | Require forward-safe reviewed plan and environment-matched backup/restore evidence |
| Commercial catalog and exact entitlements pending approval | Business blocker | Obtain explicit policy approvals; do not activate draft values |
| Historical SMTP credential incident | Security/operations blocker | Rotate and audit provider access, then record evidence |
| Razorpay test mode not approved/credential-verified | Payment blocker | Obtain explicit approval and verify test-only configuration before provider calls |
| Production operations and restore state unverified | Operations blocker | Perform authorized target-specific review and recovery rehearsal |
