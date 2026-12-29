# Windows installer and entitlement audit

**Release blocked.** These are isolated Linux checks. No production deployment, payment, host attestation or signing occurred.

## Evidence

- PowerShell 7.4.19, `pwsh -NoProfile -File tools/distribution/test_installer.ps1`. The original rollback threw an empty-path error because PowerShell coerced a null backup path to an empty string. Explicit null strings restored the exact previous binary and receipt after injected signature failure and after late receipt validation failure. The isolated temporary tree also passed clean install, duplicate rejection, upgrade, downgrade rejection, missing-binary repair and uninstall preserving a sibling user file. The fixture supplies the app-local search root, stubs the host guard and injects a signature error. It does not run setup elevation or Adobe software.
- Detection now scans Premiere app-local PlugIns and Plug-ins trees and registered PluginInstallPath locations alongside shared MediaCore. Only shared MediaCore remains eligible for native writes. A conflicting StateMotion.aex blocks installation even if identical. Renamed binaries, unregistered custom installations and other user profiles still need manual inspection.
- Node 24, `npm --prefix licensing test` passed 16 tests. A signed paid order now needs a positive safe integer total, consistent with merchant reconciliation. Missing, zero, negative, fractional, unsafe and string totals failed before license issuance. A fully discounted order requires a separate entitlement policy.
- `node licensing/scripts/test-pages-browser.mjs` passed in Chromium against local HTTP and SQLite with synthetic signed payment. `node licensing/scripts/test-native.mjs` passed controller, native bridge, independent gate and CLI tests using test keys, including offline retention, renewal, transfer, revocation and trial. Windows credential storage remains untested.

## Before sale

Run the fixture on Windows PowerShell 5.1 and the actual signed installer on isolated clean Windows hosts. Verify registry discovery, duplicate refusal, Creative Cloud installation of the official CCX, activation helper, DPAPI, rollback, upgrade, repair, removal and unrelated plugins. Check Premiere and Media Encoder before and after activation, restart, loss of connectivity, expiration during export and refund. Verify that customers see licensing errors before delivery and that project data survives. Validate provider sandbox purchase, duplicate notification, refund, recovery and merchant reconciliation. Record build hashes and evidence without tokens, keys, identifiers or customer media.

## Draft customer terms for owner and counsel review

Use with the existing [draft EULA](../distribution/EULA-DRAFT.md), [privacy draft](../distribution/PRIVACY-DRAFT.md) and [third-party review](../distribution/THIRD-PARTY-NOTICES-CHECKLIST.md). Do not publish until the seller, territory, support route, retention periods and checkout terms have been confirmed.

- **Service.** [Seller] provides activation, limited device transfers and support at [contact] for [supported versions and term]. Keep license and recovery secrets private. During an outage a valid cached lease can continue until its signed expiry. Verify your render before delivery. Expired or invalid authorization can watermark output.
- **Trial.** The trial lasts [duration] from first activation on a device. Deactivation does not restart it. A valid trial lease permits unwatermarked rendering. Continuing beyond the trial requires a purchase.
- **Refunds.** Request a refund through [route] within [period] with your order reference. Never send a license secret. Statutory remedies remain available. Confirm the effect of partial refunds before launch. Current processing blocks subsequent renewal on partial or full refunds. Existing offline leases may remain valid until expiry.
- **Subscriptions.** Current payment integration supports one-time orders only. Do not offer recurring plans until billing, cancellation, renewal and expiry events are implemented and tested. Proposed terms for a future plan require disclosure of [price, currency, interval, renewal date, cancellation route and effective date] before consent. Cancel via [route] to stop future charges. Access ends on [disclosed date], subject to mandatory rights.
