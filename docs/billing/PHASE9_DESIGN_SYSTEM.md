# Phase 9 Design System Review

## Existing foundation

The application already uses React, Ant Design 6, shared `AppLayout`, `PageShell`, authentication shells, responsive Ant Design Grid breakpoints, shared plan-feature definitions, and existing route/navigation modules. Phase 9 reuses these instead of adding a component library or changing global design tokens. Existing brand styling includes a maroon accent and neutral surfaces.

## Incremental improvements in this phase

- Public pricing retains the established card/grid structure and uses a semantic level-one heading at all breakpoints.
- Cards keep API-backed prices, limits and feature flags; absent catalog data uses an unavailable state rather than a fabricated amount.
- Planned Procurement tiers have explicit non-entitlement language.
- Buyer billing presents planned mapping and effective legacy subscription status as separate facts.
- Existing billing table small sizing and horizontal scrolling behavior remains in place on narrow screens.

## Reusable patterns to standardize next

| Pattern | Current direction | Remaining validation |
|---|---|---|
| Page frame | Reuse `AppLayout` and `PageShell` for authenticated portal pages | Compare padding and responsive sidebar behavior across every route family |
| Forms | Keep Ant Design fields, validation, and existing portal-specific shells | Unify error summary, required-field semantics, keyboard order and submission/loading behavior |
| Tables | Ant Design tables with narrow-screen sizing/scroll where present | Audit every table for labels, column priorities, accessible row actions and empty/loading/error states |
| Status | Existing Ant Design tags/alerts | Define consistent text plus color and test contrast; never rely on color alone |
| Dialogs | Existing Ant Design Modal | Check focus trap/return, Escape behavior, labeling and confirmation detail |
| Empty/loading/error | Existing Empty, Skeleton, Spin, Alert and component loading props | Inventory per route; ensure retry and user-safe failure copy |
| Typography | Existing Ant Design Typography and shared CSS | Confirm heading hierarchy on all screens; pricing h1 corrected in this phase |

## Constraints

No new dependency or global redesign was introduced. Only pricing and login responsive rendering received direct browser measurement in this run. No automated axe/ARIA audit or manual assistive-technology test was completed. The blank pre-existing localhost tab could not be used as evidence of a running application.
