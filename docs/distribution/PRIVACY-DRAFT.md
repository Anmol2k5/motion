# StateMotion privacy notice — DRAFT ONLY

**Not for distribution.** This draft reflects the locally implemented/design-intended architecture and the licensing workstream's described data model, not a deployed service. Review actual final UI, endpoints, processor contracts, server logs, retention configuration, applicable legal duties and customer regions before publication. Do not represent the development environment as deployed production.

- Responsible business / controller: [OWNER legal entity and postal address]
- Effective date: [DATE]
- Privacy / support requests: [CONTACT verified contact method]
- Licensing API, payment provider and hosting: [INSERT actual configured domains/processors and regions]

## Video projects and local rendering

The native motion effect works with footage supplied by Adobe Premiere Pro. Transforms, masks, animation timing, CPU or supported GPU rendering, and thumbnails/selected-frame previews are intended to process video locally. The installer and licensing gate do not require uploading footage or Premiere projects. The final release must verify that no new cloud-media feature or automatic diagnostics contradicts this statement. Adobe's host/application processing is subject to its own privacy settings and policies.

Local presets, collections, project effect parameters and installed software configuration may be retained in project files or plugin data. Removing the effect or installer does not automatically delete projects or user presets. Keep project screenshots and original clips out of support tickets unless consciously selected and shared.

## Activation, device and purchase information

The licensing service verifies entitlements, activation limits, refunds and revocations and issues signed offline leases. The current backend implementation/proposed final architecture includes:

| Data | Intended reason |
|---|---|
| License identifier, entitlement kind/status, seat cap, creation/expiry, hashed key | Match authorized purchase or trial, issue and enforce entitlements |
| Activation identifier, device pseudonym, hashed opaque activation token, active status, last seen | Enforce device policy, renew/deactivate/transfer, protect against abuse |
| Purchase claim identifier/hash/expiry/order link; payment provider order/store/variant/customer identifiers and payment or refund status; webhook event digest | Verify and reconcile actual payment or refund; prevent duplicate grants |
| Audit event action, timestamp, license, activation and order references | Investigate abuse and support entitlement management |
| Hashed rate-limit buckets derived from requests (including IP), automatically pruned after 24 hours in the current design | Abuse prevention and rate limiting |

The described backend does not store plaintext license keys or activation tokens, customers' card details, purchase webhook raw payloads, or purchaser names/emails from payment webhooks. Actual checkout/payment provider and infrastructure may have separate data practices, including names/emails, payment data, IP/network metadata and logs; identify them accurately before launch. Review reverse-proxy/hosting logs to ensure credentials and sensitive data are not retained accidentally.

On Windows the activation component is designed to store a device pseudonym, signed lease, opaque activation credential and clock state protected under user-specific Windows DPAPI. This is distinct from server-side hashes. Running under a different Windows account may create separate state. Signed lease renewal/revocation is bounded by the actual disclosed expiry and connectivity. No network requests occur in individual frame rendering; licensing service interactions occur through the explicit activation/renew/deactivation path, not per frame.

## Sharing, processing and international transfers

[INSERT actual hosting, payment and operational processors, links to their policies, locations, legal basis and applicable transfer terms.] The service should send only entitlement-related data over authenticated HTTPS. It should not share license secrets, user presets, raw screens or clips with payment services. Confirm the real production endpoint and logging policy; never send license keys or tokens to support as plain text. If optional diagnostic submission is added, disclose the exact fields, purpose and choice before submission.

## Retention and deletion

Current local backend has rate-limit bucket cleanup after 24 hours. Other activation, order and audit records are persistent in the described implementation, **not yet subject to an approved automated retention/deletion schedule**. Before launch, establish and verify specific retention periods, lawful requirements for billing/security records and an actual deletion/minimization process. [INSERT approved data retention schedule and backups/deletion policy.]

Customers should be able to deactivate or transfer licensed devices through the actual supported route, request correction/deletion or other applicable rights via the published privacy contact, and receive an explanation of records that must be retained by law. Removing local state or uninstalling the native effect is not equivalent to deactivating the server-side license, erasing purchase records, or terminating a paid plan. Do not promise an automatic cloud deletion endpoint unless it exists and has been verified.

## Security and customer support

The design uses authenticated HTTPS, signed offline leases, server-side hash storage and externally secured signing keys. No developer private signing key is embedded in the shipped app. DPAPI is designed to protect local state on Windows; it is not a guarantee against compromise of the user's own device/account or administrator. The release signer, service credentials, payment webhook secret and deployment configuration remain outside source. Provide a private support route and verified customer instructions for compromised keys/licenses. Never request a customer's full key or private file when not needed.

[REVIEW applicable privacy rights, consumer protection obligations, lawful bases, children policy, contact routing, complaint process and breach-response plan with appropriate counsel.]
