# Phase 6 Plan Selection

The customer-facing catalog is a read-only view of active canonical Basic/Business/Enterprise plans returned from the backend. It exposes only prices matching the commercial approval policy and does not expose Razorpay plan IDs or organization/customer information. Missing Basic data is shown as unavailable; no fallback plan, limits, feature copy, or price is fabricated. Enterprise uses its approved price when present and a configured HTTPS contact link only when no price is present.

Selection is a hint carried to Buyer login through a sanitizer. Only same-app `/buyer/*` return paths and whitelisted plan/interval values are accepted. After authentication/MFA the user returns to `/buyer/billing`; server logic revalidates organization, price, policy and lifecycle. There is no self-registration route in the current Buyer auth flow.

The external product website is outside this repository. Its links and Basic trial marketing copy require a separate CMS update; no repository change can guarantee that external CTAs point to `/plans`.
