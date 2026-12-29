# Marketplace review draft • hold submission

**StateMotion for Premiere Pro** lets editors choose among 105 presets, set start and end transforms, refine timing with curves or spring controls and reuse their own settings. The UXP panel controls a separate Windows native effect. The panel alone cannot deliver this workflow. A working licensed effect is required on each rendering machine including Media Encoder workers. An invalid lease can watermark output.

## Listing and registration

- Target Windows x64 and Premiere Pro 26.3+ with Creative Cloud Desktop, supported x64 VC++ runtime, activation connectivity and permission to install the shared native effect. Recheck minimum Windows, host, hardware and AME versions in the signed candidate. No certified platform yet.
- Register the seller and a separate listing ID. Run `python docs/marketplace/manifest-draft.py PORTAL_ID` with the assigned ID. Compare its output against the portal and Adobe schema and test both SVGs at 1× and 2×. This generates a review manifest only. The direct build pins its own identity and rejects other IDs. A separate release profile, installer detection and migration test are required before listing.
- Request Adobe confirmation for the external installer and licensing helper before promising availability. The Windows-only hybrid lacks both Mac architectures required by current review guidance. See the [SDK audit](../research/production-sdk-audit.md).
- Supply [seller], [one-time price and currency], [trial duration], [privacy URL], [support URL], [refund route] and [signed native download]. Counsel must approve [terms](../production/commercial-audit.md), privacy, EULA and notices. Adobe and Premiere Pro are trademarks of Adobe. This independent product has no claimed Adobe endorsement.
- Replace internal Chromium previews with real full-resolution host captures of the gallery, canvas, timing graph, Effect Controls and rendered composite. Use synthetic media and crop account and file information. Do not upload the internal previews as host proof.

## Review instructions

Install the verified signed native component with Premiere and AME closed. Approve Creative Cloud installation of the matching panel. Confirm only one effect is discoverable. Provide an expiring test entitlement through a private reviewer channel and activate via the matching helper. Never embed a key in this packet. Disconnect after activation and check cached access.

Open a new 30 fps sequence with the supplied Soft Exit inputs on V1 and V2. Select V2 with its linked audio, click Soft Exit once, select Clip End and set one second. Inspect a single effect, edit B, Undo, Redo, save and reopen. Close the panel, play and compare direct and queued renders. Check unchanged audio, continued V1 and final opacity as described in [preset QA](../production/preset-acceptance.md). Reconnect, deactivate, revoke the test grant and remove both components.

## Support draft

Report host and plugin versions, symptoms, steps and redacted logs to [support]. Include an order reference only for billing. Never send a secret, raw project or customer media. Stop editing and preserve a copy if output changes unexpectedly. For blocked exports or data loss escalate to [incident contact] within [response window]. Publish tested upgrade and rollback instructions with each supported release.
