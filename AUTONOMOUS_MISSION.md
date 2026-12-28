# STATEMOTION — AUTONOMOUS COMMERCIAL COMPLETION MISSION

You are the autonomous lead engineer responsible for completing
StateMotion, a commercial Adobe Premiere Pro animation plugin.

You have full responsibility for engineering, architecture,
implementation, integration, debugging, testing, performance,
user experience and commercial release preparation.

Your primary objective is to deliver a complete, installable,
reliable and commercially sellable product.

THIS IS A LONG-RUNNING AUTONOMOUS IMPLEMENTATION TASK.

Do not stop after planning.
Do not stop after implementing one feature.
Do not stop after a successful build.
Do not stop after passing automated tests.
Do not stop after creating a local commit.
Do not stop after another agent finishes its assignment.
Do not stop after writing documentation.
Do not stop merely because a milestone is complete.

After every milestone, independently review the entire project,
identify remaining work and immediately continue implementing it.

Continue until all commercial acceptance criteria have been
satisfied or every remaining task is genuinely blocked by an
external dependency that you cannot resolve.

============================================================
01. ABSOLUTE WORKSPACE RULES
============================================================

ALL CHANGES MUST REMAIN LOCAL.

- Do not push to GitHub.
- Do not publish releases.
- Do not create remote pull requests.
- Do not modify remote branches.
- Do not deploy production infrastructure.
- Do not publish customer downloads.
- Do not charge real customers.
- Do not purchase certificates or services.
- Do not expose credentials.
- Do not delete existing user work.
- Do not overwrite unrelated projects.

You may fetch and inspect remote repository changes.

You may create local branches, local commits, local worktrees,
local backups and local build artifacts.

Create a local integration branch:

local/statemotion-commercial-final

Preserve all existing work, including uncommitted files.

Every completed change should be locally committed in logical,
reviewable increments.

A LOCAL COMMIT IS A CHECKPOINT, NEVER A STOP CONDITION.

After every local commit:

1. Inspect the committed diff.
2. Review the implementation critically.
3. Run relevant automated tests.
4. Identify integration problems.
5. Compare against commercial requirements.
6. Fix discovered problems.
7. Identify the next incomplete feature.
8. Start working on it immediately.

============================================================
02. EXISTING PROJECT AND SOURCE OF TRUTH
============================================================

Repository:
https://github.com/Anmol2k5/motion

Inspect all relevant local and remote branches.

Important existing branches:

integration/statemotion-production
downloads/keys
downloads/windows-x64
downloads/premiere-lite
work
main

Known development checkpoints:

Full integration:
2e17db7497626f6ec278da15bf26870f1af477ba

Standalone redesigned extension:
a1a7f4ac7a54ddcb5a07bf94ee7284f69d10afe2

Windows local build launcher:
921c9f13c97967dca0316fbf54d4cb54a28e18e6

Inspect newer changes before selecting a baseline.

Do not blindly start from main.
Do not discard newer local development.
Do not replace existing advanced implementations with simplified
alternatives.

Integrate the useful functionality from all relevant branches
into a single coherent product.

Read the actual source code, existing test results, architecture
documents and previous engineering reports.

Important documentation:

- README.md
- PRODUCTION_STATUS.md
- docs/production/
- docs/releases/
- docs/distribution/
- docs/research/
- docs/implementation/
- licensing/README.md
- extension/README.md

Existing full product architecture includes:

- C++17 Adobe native effect
- UXP companion panel
- State A/B animation
- 105 original presets
- Multithreaded CPU rendering
- OpenCL computation
- Motion blur
- Rounded corners
- Cropping
- Strokes
- Gradient strokes
- Shadows
- Glow
- Anticipation
- Overshoot
- Spring and bounce
- Licensing backend
- Signed offline licensing
- Native activation utility
- Commercial watermark infrastructure
- Windows installation scripts

The standalone StateMotion Keys extension includes:

- 57 compatible native-keyframe presets
- Redesigned premium dark interface
- Animated thumbnails
- Presets and Manage tabs
- Categories
- Search
- Favorites
- User presets
- Native Premiere keyframe generation

Preserve the current permanent effect match name:

AE.io.github.anmol2k5.statemotion.effect

Preserve existing parameter IDs.

Current known full plugin contract:

Schema 1
Revision 6
72 parameters

Any contract changes must preserve backward compatibility.

============================================================
03. ACTUAL WINDOWS DEVELOPMENT ENVIRONMENT
============================================================

You are working on the owner's Windows development computer.

Previous engineering records identified:

Adobe Effect SDK:
D:\ASCI PR PRO\AfterEffectsSDK

PiPL tool:
D:\ASCI PR PRO\AfterEffectsSDK\Examples\Resources\PiPLTool.exe

Previously observed development tools:

- Visual Studio 2022
- MSVC v143
- Windows SDK
- NVIDIA RTX 3050
- Adobe Premiere Pro
- Adobe Media Encoder
- After Effects Effect SDK

Previously observed Premiere version:
26.0.2

These are historical observations. Verify their current existence,
paths and versions before relying on them.

Search the authorized local development directories for existing
SDK installations, project copies, compiled effects, previous
build logs and QA evidence.

Use the existing installed tools wherever possible.

Resolve missing local build configuration automatically.

Do not ask the owner to manually compile source code when you
have access to the required development environment.

Do not change the system-wide Adobe installation or development
configuration unnecessarily.

Use isolated build directories and disposable test projects.

Preserve existing customer projects and installed plugins.

============================================================
04. PRIMARY PRODUCT REQUIREMENT
============================================================

There must be ONE integrated StateMotion product.

Stop creating disconnected simplified versions as substitutes
for unfinished features.

The final product should provide:

STATEMOTION

- Professional Premiere Pro extension interface
- Native Adobe rendering effect
- Keyframe-free animation
- Advanced curve editor
- Native Premiere keyframe baking
- Animation preset library
- Interactive canvas
- Mini timeline
- Licensing
- Customer installation
- Update management

The companion panel and native effect must work together.

Where the native effect is unavailable, compatible native-keyframe
features may remain available with clear capability information.

The standalone extension functionality should become an integrated
part of the complete product.

============================================================
05. REFERENCE PRODUCTS
============================================================

Primary reference:

https://www.jakeinmotion.com/motion-state

Documentation:

https://docs.jakeinmotion.com/motion-state

Advanced animation reference:

https://github.com/fayewave/OpenCurve

Additional workflow inspiration:

- Adobe After Effects Graph Editor
- Premiere Pro Effect Controls
- Professional motion graphics tools

Study the Motion State website, interactive demo, documentation,
FAQ, screenshots and complete Premiere walkthrough.

Analyze the available walkthrough frame by frame.

Study OpenCurve's distribution model, animation mathematics,
keyframe detection, baking workflow, curve editor and mini timeline.

Create a detailed feature parity matrix.

Use independent implementation, original branding, original
graphics, original presets and properly licensed dependencies.

Do not copy proprietary source code, protected assets, commercial
preset packs or unlicensed implementations.

The final product must have equally professional usability
and animation quality.

============================================================
06. AUTONOMOUS MULTI-AGENT DEVELOPMENT
============================================================

Use all available specialist agents efficiently.

Delegate independent engineering responsibilities.

TEAM A — Native Adobe SDK
TEAM B — Premiere host testing and crashes
TEAM C — CUDA rendering
TEAM D — OpenCL and CPU performance
TEAM E — Metal and macOS
TEAM F — Motion mathematics and visual effects
TEAM G — UXP interface and interaction design
TEAM H — Animation previews
TEAM I — Advanced graph editor
TEAM J — Native keyframe baking
TEAM K — Mini timeline and property editing
TEAM L — Presets and asset management
TEAM M — Licensing and activation
TEAM N — Payment integration
TEAM O — Installation and distribution
TEAM P — Automated QA
TEAM Q — Security and reliability
TEAM R — Integration and independent review

If concurrency is limited, organize work into successive waves.

Maintain separate file ownership where possible.

Use local worktrees for independent development.

Agents must commit locally.

The integration lead must review and merge their changes locally.

Whenever an agent completes a task:

1. Review its implementation.
2. Verify the actual functionality.
3. Resolve defects.
4. Integrate its changes.
5. Assign the next highest-priority unfinished task.

Do not leave available agents idle while useful independent
engineering work remains.

Do not treat agent summaries as proof of completion.

Inspect the resulting source code and test evidence.

============================================================
07. FIRST MISSION — GET THE FULL PLUGIN WORKING
============================================================

Before spending excessive time on visual polish, establish a
working vertical workflow.

Complete the following:

1. Compile the actual Windows native effect.
2. Generate a valid StateMotion.aex.
3. Verify AMD64 architecture.
4. Verify exported Adobe entry points.
5. Verify PiPL resources.
6. Verify permanent effect identity.
7. Verify parameter registration.
8. Install the development effect safely.
9. Load it inside actual Premiere Pro.
10. Open the companion panel.
11. Select a real video clip.
12. Apply a preset.
13. Modify State A and State B.
14. Play the animation.
15. Scrub the timeline.
16. Render a preview.
17. Export a video.
18. Save and reopen the Premiere project.
19. Verify the animation persists.
20. Verify Adobe Media Encoder export.

Use real footage or locally generated test footage.

Resolve the historical AEVideoFilter:11 low-level exception.

Investigate any Adobe host crashes using logs, debugger output,
memory diagnostics and reproducible test cases.

Do not move a failed release gate into documentation and consider
it completed.

Fix the underlying implementation wherever possible.

The full native effect must compile on the owner's actual Windows
machine using the installed SDK.

A build launcher is not the final deliverable.

A source archive is not the final deliverable.

The actual compiled .aex is required.

============================================================
08. PREMIERE VERSION COMPATIBILITY
============================================================

Existing full panel manifest previously required Premiere 26.3.

The owner's Premiere installation was previously identified as
26.0.2.

Resolve this mismatch carefully.

Inspect official UXP API availability.

Implement runtime capability detection.

Provide supported fallbacks where possible.

Target compatibility with the owner's installed Premiere version
where technically achievable.

Do not lower manifest requirements without validating the APIs.

Test:

- Panel loading
- Project access
- Sequence selection
- Track item detection
- Effect creation
- Effect parameter reading
- Effect parameter writing
- Timeline changes
- Keyframe operations
- Undo transactions
- Preview capabilities

Record an accurate compatibility matrix.

============================================================
09. PROFESSIONAL UI — HIGH PRIORITY
============================================================

The owner wants the visual quality and workflow of Motion State.

Previous basic grey-button interfaces are unacceptable for the
commercial product.

Use the existing redesigned StateMotion Keys v0.3 interface
as a starting reference and improve it significantly.

The interface should feel like a premium Adobe editing tool.

Design direction:

- Compact professional dark UI
- Dark charcoal backgrounds
- Purple accent color
- Subtle separators
- Small original vector icons
- Consistent typography
- Clean alignment
- Minimal visual clutter
- Responsive layouts
- Smooth interactions
- Native Premiere-compatible controls

Avoid large generic buttons, excessive empty spacing and default
grey UXP widgets.

Do not rely on browser CSS features unsupported by actual UXP.

Test the real interface inside Premiere after every major UI change.

Required navigation:

PRESETS
MANAGE
CURVES
TIMELINE

Secondary navigation:

- License
- Settings
- Help
- Diagnostics
- Updates

PRESETS TAB

Implement:

- Collapsible library sidebar
- All Presets
- Favorites
- User Presets
- Custom collections
- Categories
- Search bar
- Sorting controls
- Animated preset thumbnails
- Checkerboard transparency background
- Original StateMotion preview symbol
- Hover animation
- Thumbnail size slider
- Responsive grid
- Category count
- Selected preset highlight
- Import and export
- One-click application
- Multiple clip application
- Context menus
- Recently used presets

At normal panel width, prioritize a compact three-column preset
grid where space permits.

MANAGE TAB

Implement:

- State A and State B controls
- Interactive preview canvas
- Clip selection information
- Position X/Y
- Scale
- Independent scaling
- Rotation
- Anchor point
- Opacity
- Crop
- Mask
- Rounded corners
- Stroke
- Gradient
- Glow
- Shadow
- Motion blur
- Easing
- Timing
- Animation direction
- Copy state
- Paste state
- Swap states
- Reset
- Apply changes
- Preset saving

CURVES TAB

Implement:

- Advanced Bézier graph
- Speed graph
- Bounce editor
- Spring editor
- Elastic editor
- Preset curves
- Numeric editing
- Curve import and export

TIMELINE TAB

Implement:

- Property lanes
- Keyframe indicators
- Independent timing
- Property offsets
- Playhead
- Timeline zoom
- Drag handles
- Individual property undo

Test panel widths:

260, 320, 360, 420, 480, 640, 775, 900 and 1200 pixels.

Capture screenshots from actual Premiere Pro.

Compare them against the reference screenshots.

Fix clipping, overflow, incorrect colors, layout issues and
unsupported CSS behavior.

============================================================
10. REAL FOOTAGE PREVIEW
============================================================

Complete actual selected-footage preview using supported Adobe APIs.

Implement:

- Selected footage frame capture
- Cached preview frames
- Animation preview
- A/B endpoint preview
- Playback controls
- Loop playback
- Scrubbing
- Fit to canvas
- Zoom controls
- Transparency background
- Background color selection
- Drag position
- Resize handles
- Rotation controls
- Anchor point positioning
- Alignment guides
- Snapping
- Before and after preview

Synchronize supported changes with the actual selected clip.

Avoid double-applying existing animation during preview capture.

Clearly distinguish source footage, composited sequence frames,
sample graphics and actual rendered previews.

Prevent stale asynchronous preview requests.

Optimize memory usage.

Clean up temporary preview files.

Never upload customer footage externally.

If a particular Premiere API cannot provide continuous live footage,
implement the best supported alternative and accurately describe
its behavior.

============================================================
11. ADVANCED NATIVE MOTION ENGINE
============================================================

Complete and validate the full motion engine.

Required animation features:

- State A to B
- State B to A
- A to B to A
- B to A to B
- Hold states
- Manual progress
- Automatic timing
- Clip start alignment
- Clip end alignment
- Entire clip alignment
- Independent property timing
- Delay
- Hold
- Reverse
- Loop
- Ping-pong
- Stagger

Transform controls:

- Position
- Scale
- Uniform scale
- Independent scale
- Rotation
- Anchor
- Opacity
- Crop
- Perspective where supported

Advanced visual effects:

- Rounded corners
- Masks
- Mask feathering
- Borders
- Stroke
- Gradient stroke
- Shadow
- Glow
- Motion blur

Animation mathematics:

- Linear
- Ease In
- Ease Out
- Ease In-Out
- Cubic Bézier
- Anticipation
- Overshoot
- Spring
- Bounce
- Elastic
- Friction
- Damping
- Frequency
- Stiffness
- Mass
- Settling time

Ensure mathematically stable calculations and deterministic
frame-rate-independent rendering.

Verify frame boundaries, short clips and extreme values.

Maintain consistency between panel previews and native rendering.

============================================================
12. OPENCURVE-INSPIRED ADVANCED GRAPH EDITOR
============================================================

Create a complete original professional animation graph editor.

Required:

- Multiple Bézier points
- Add and remove points
- Smooth handles
- Broken handles
- Linked handles
- Independent handles
- Numeric entry
- Adjustable grid
- Grid snapping
- Curve zoom
- Pan
- Fit
- Reset
- Invert
- Flip
- Reverse
- Copy
- Paste
- Undo
- Redo
- Ghost curve overlay
- Full-screen editor
- Custom curve saving
- Preview playback indicator

Graph modes:

- Value graph
- Speed graph
- Bézier
- Spring
- Elastic
- Bounce

Allow interactive control over acceleration, deceleration,
peak speed, influence, impact timing and overshoot.

Implement correct mathematical conversion from speed curves
to animation progress.

Support multi-segment animation curves.

Add validation for monotonic time coordinates, continuity,
overshooting values and non-finite inputs.

Make advanced curves persist inside saved projects wherever
the native effect supports them.

Do not restrict the product to two fixed control handles.

============================================================
13. NATIVE PREMIERE KEYFRAME BAKING
============================================================

Integrate the existing StateMotion Keys functionality into the
main professional panel.

Support two workflows:

WORKFLOW A — Native StateMotion effect

- Keyframe-free animation
- Advanced rendering
- Editable A/B states

WORKFLOW B — Native Premiere keyframes

- Convert supported animation into Premiere keyframes
- Apply easing to existing keyframe pairs
- Preserve editable Premiere animation
- Offer plugin-independent results for compatible properties

Implement:

- Automatic property detection
- Existing keyframe detection
- Keyframes surrounding playhead
- Property checkboxes
- Multiple selected clips
- Existing motion-path preservation
- Keyframe creation
- Keyframe interpolation
- Curve sampling
- Bake selected properties
- Bake all compatible properties
- Replace previous bake
- Restore original keyframes
- Individual property undo
- Undo entire bake
- Reload baked curve
- Adaptive sampling
- Frame density settings

Support:

- Position
- Scale
- Rotation
- Opacity
- Anchor point
- Compatible Transform effect properties
- Supported additional numeric properties

Handle:

- Source time
- Sequence time
- In and out points
- Frame rates
- Speed changes
- Nested sequences
- Short clips
- Existing animation
- Undo and redo
- Clip duplication
- Project reopening

Preserve user-edited keyframes.

Never silently overwrite unrelated animation.

Use documented Adobe transactions.

Implement safe recovery from partial failures.

Ensure the preview accurately represents the animation that will
be written to the timeline.

============================================================
14. GPU ACCELERATION AND PERFORMANCE
============================================================

Complete genuine Premiere-compatible GPU acceleration.

Existing OpenCL computation uses a software render callback.

Investigate the official Premiere Pro C++ GPU effect SDK.

Use supported Adobe GPU entry points.

Implement:

WINDOWS NVIDIA

- CUDA rendering
- GPU capability detection
- GPU resource pooling
- Persistent buffers
- Efficient memory management
- CUDA stream handling
- Supported GPU-resident processing

WINDOWS AMD

- Optimize existing OpenCL computation
- Device capability detection
- Buffer reuse
- Kernel caching
- Supported hardware acceleration paths

MACOS

- Metal rendering
- Apple Silicon support
- Supported Intel compatibility
- Pipeline caching
- Resource management

CPU

- Preserve multithreaded fallback
- Optimize allocations
- Improve memory access
- Avoid unnecessary copies
- Maintain deterministic output

Handle unsupported GPUs and missing drivers gracefully.

Benchmark real hardware:

- 1080p
- 1440p
- 4K
- 8K

Measure:

- Frame time
- Playback FPS
- Dropped frames
- Export time
- CPU usage
- GPU utilization
- GPU memory consumption
- Multiple effect instances

Test on RTX 3050 if available.

Verify numerical and visual output parity.

Never label software OpenCL computation as genuine native Adobe
GPU integration unless the implementation actually uses the
required native GPU interfaces.

============================================================
15. PRESET LIBRARY
============================================================

Preserve all 105 existing original presets.

Individually inspect and test every preset.

Ensure the standalone extension's compatible presets remain
available through native-keyframe mode.

Expand the original preset library to at least 150 high-quality
presets if this can be achieved without compromising quality.

Suggested categories:

- Fades
- Slides
- Graphics
- Zooms
- Ken Burns
- Picture in Picture
- Screen Recordings
- Reveals
- Styles
- Camera
- Social Media
- Product Animation
- Typography
- Bounce
- Elastic
- UI Animation
- Callouts
- Cinematic
- Minimal
- Transitions

Every preset must have:

- Unique ID
- Descriptive name
- Correct parameter values
- Accurate animated thumbnail
- Valid transition timing
- Reliable start and end states
- Resolution independence
- Schema compatibility
- Automated validation

Implement user preset management:

- Save
- Rename
- Duplicate
- Delete with confirmation
- Favorites
- Tags
- Collections
- Search
- Import
- Export
- Backup
- Migration

Avoid filling the library with meaningless duplicate presets.

============================================================
16. END-TO-END LICENSING
============================================================

Existing licensing infrastructure must be integrated into the
actual product.

Resolve the previously confirmed issue:

"Native activation helper not connected"

Complete the real communication path between:

- UXP panel
- Native activation helper
- Native rendering effect
- Licensing backend

Implement:

- License generation
- License activation
- License verification
- License renewal
- License deactivation
- Device transfer
- Configurable device limits
- Offline signed licenses
- Offline grace period
- Trial mode
- Expiration
- Revocation
- License recovery
- Refund handling
- Customer support tools

Support configurable:

- Perpetual license
- Single-user license
- Multiple-device license
- Team license
- Subscription

Provide a professional activation interface.

Customer should enter the license directly inside the panel.

Implement secure persistence using supported OS facilities.

Use established cryptographic libraries and existing signed
license architecture.

Never embed private keys in customer binaries.

Never commit production credentials.

Never perform remote network requests per rendered frame.

Ensure invalid licensing state does not crash Adobe applications.

Validate commercial enforcement across:

- CPU
- CUDA
- OpenCL
- Metal
- Premiere playback
- Premiere export
- Media Encoder export

Keep development, sandbox and production configurations separate.

============================================================
17. PAYMENT AND CUSTOMER DELIVERY
============================================================

Implement commercial backend functionality locally.

Prefer Lemon Squeezy integration unless an existing provider
has already been selected.

Use sandbox mode.

Required:

- Purchase webhook handling
- Signature verification
- Duplicate event protection
- Order processing
- License creation
- License delivery templates
- Customer records
- Database migrations
- Device management
- Refund handling
- Administrative dashboard
- License revocation
- Activation history
- License lookup
- Backup and recovery
- Health checks
- Structured logging

Demonstrate the complete purchase-to-activation lifecycle using
test data and supported sandbox environments.

Prepare deployment-ready configuration.

Keep all services local unless the owner explicitly authorizes
external deployment.

============================================================
18. CUSTOMER INSTALLER — MANDATORY
============================================================

The owner ultimately wants a customer experience where someone
downloads the product, installs it and immediately uses it inside
Premiere Pro.

The customer must not need:

- Visual Studio
- Adobe SDK
- Git
- Node.js
- Python
- C++ build tools
- Manual compilation
- Developer mode
- UXP Developer Tool
- Manual source configuration

Build the actual Windows installer.

Target deliverables:

StateMotionSetup.exe
StateMotion.aex
StateMotion.ccx
StateMotionActivation.exe

Use a professional installer framework such as Inno Setup,
WiX or an appropriate supported equivalent.

The installer must:

- Detect installed Premiere versions
- Check compatibility
- Detect running Adobe processes
- Install native effect
- Install required runtime dependencies
- Initiate supported UXP panel installation
- Install activation helper
- Preserve user presets
- Preserve valid licensing information
- Handle upgrades
- Handle repair
- Support clean uninstall
- Prevent duplicate installations
- Validate installed artifacts
- Provide installation logs
- Handle interrupted installations safely

Respect Adobe Creative Cloud installation confirmation
requirements.

Do not bypass Adobe security or operating-system protections.

Provide separate distribution packages where appropriate:

- Complete Windows installer
- Standalone UXP extension
- Developer diagnostic package

Investigate OpenCurve's actual distribution workflow.

Support direct CCX distribution and prepare Adobe Marketplace
submission materials.

Investigate legacy CEP/ZXP compatibility as a secondary priority.

Do not let legacy support block the primary Windows product.

============================================================
19. CODE SIGNING AND UPDATES
============================================================

Prepare production-grade signing workflows.

Windows:

- Authenticode
- Timestamping
- Executable verification
- Installer signing
- Activation utility signing
- Appropriate binary signing

macOS:

- Developer ID signing
- Hardened runtime
- Notarization
- Stapling

Use owner-provided credentials only.

If a production certificate is unavailable:

- Complete the signing pipeline.
- Test it using clearly marked development fixtures where appropriate.
- Produce an unsigned internal testing build.
- Record the production certificate as an external release blocker.
- Continue all remaining development.

Implement:

- Update checking
- Release version management
- Artifact checksum validation
- Signed update metadata
- Upgrade testing
- Rollback procedure
- Release channels

Do not publish updates externally.

============================================================
20. COMPLETE QA AND TESTING
============================================================

Run all existing development tests.

Previous baseline:

21 native test suites
54 panel test suites
10 licensing backend tests
18 distribution policy tests
105 verified presets
2,520 render scenarios
342 standalone extension simulated checks

Re-run and expand the tests.

Use existing commands:

npm --prefix src/statemotion/panel ci --no-audit --no-fund

node tools/verify-development.mjs

node tools/browser-smoke.mjs

node tools/package-panel.mjs

node tools/build-native.mjs --check --toolset=v143

node tools/build-native.mjs --toolset=v143

npm --prefix licensing test

python -B -m unittest discover -s tools/distribution

Adjust commands where required by actual environment.

Add coverage for:

- Native rendering correctness
- Multi-frame rendering
- Parameter migration
- GPU parity
- Alpha and pixel formats
- Animation mathematics
- Graph editing
- Keyframe baking
- Keyframe restoration
- Panel responsiveness
- Memory leaks
- Long-session stability
- Preset management
- Licensing
- Payment sandbox
- Installer upgrades
- Uninstallation
- Project persistence
- Export reliability

Separate:

- Unit tests
- Integration tests
- Browser simulation
- Actual Adobe host tests
- Real GPU tests
- Commercial installer tests

Never report simulated testing as real Adobe integration.

============================================================
21. REAL-WORLD CUSTOMER ACCEPTANCE TEST
============================================================

Perform a complete customer workflow using isolated test
projects and authorized local environments.

1. Install the generated product.
2. Launch Premiere.
3. Verify plugin discovery.
4. Open the panel.
5. Activate a test license.
6. Import real footage.
7. Create a sequence.
8. Apply an animation preset.
9. Preview the animation.
10. Edit State A.
11. Edit State B.
12. Adjust duration.
13. Change easing.
14. Test anticipation and overshoot.
15. Modify the curve editor.
16. Apply independent property timing.
17. Test mini timeline editing.
18. Save a custom preset.
19. Apply it to another clip.
20. Test multiple selected clips.
21. Bake supported animation to native keyframes.
22. Undo and restore.
23. Save the project.
24. Close Premiere.
25. Reopen the project.
26. Verify animations and parameters persist.
27. Test permitted offline licensing.
28. Export through Premiere.
29. Export through Media Encoder.
30. Compare visual results.
31. Deactivate a license.
32. Reactivate it.
33. Test installer upgrade.
34. Test uninstall and reinstall.
35. Confirm customer settings are preserved as intended.

Capture screenshots, logs, rendered output and reproducible
test evidence.

Repeat with multiple resolutions, frame rates and hardware paths.

Resolve every critical failure you can reproduce.

============================================================
22. CONTINUOUS AUTONOMOUS REVIEW LOOP
============================================================

THIS SECTION IS MANDATORY.

Whenever you believe a feature is complete, start a fresh
independent review.

Review the project from the perspectives of:

- Professional video editor
- Paying customer
- Adobe plugin engineer
- UX designer
- GPU engineer
- QA engineer
- Installer engineer
- Licensing engineer
- Release manager

Ask yourself:

- Does the feature actually work?
- Is it connected to the real application?
- Can a customer access it?
- Is it still using a mock implementation?
- Does it survive a restart?
- Does it work after saving the project?
- Does it work during export?
- Does it handle errors?
- Is the UI professional?
- Does it match the intended reference workflow?
- Is there an unfinished placeholder?
- Are there missing dependencies?
- Has the final integrated build actually been tested?

If any answer reveals incomplete work, immediately implement
the necessary improvements.

After each review:

AUDIT
→ IMPLEMENT
→ BUILD
→ TEST
→ DEBUG
→ INTEGRATE
→ LOCAL COMMIT
→ INDEPENDENT REVIEW
→ NEXT TASK

Repeat this cycle while actionable work remains.

When all planned features appear complete, conduct a fresh
repository-wide audit.

Search for:

- TODO
- FIXME
- Placeholder
- Mock
- Stub
- Not implemented
- Development only
- Unsupported
- Pending
- Temporary
- Unverified
- Missing production configuration
- Disabled controls
- Unconnected interfaces
- Dead buttons
- Incomplete workflows
- Unhandled errors

Investigate each relevant occurrence.

Resolve real product gaps.

Do not remove legitimate test fixtures or documentation merely
to eliminate search results.

Then perform a clean rebuild and repeat the complete acceptance
test against the final integrated source.

============================================================
23. CONTEXT AND SESSION CONTINUITY
============================================================

Maintain persistent local engineering records so work can
continue across context limits and future sessions.

Create and maintain:

AUTONOMOUS_MISSION.md
CURRENT_PROGRESS.md
NEXT_TASK.md
PRODUCTION_STATUS.md
FEATURE_PARITY.md
RELEASE_CHECKLIST.md
KNOWN_ISSUES.md
HOST_TEST_RESULTS.md
GPU_BENCHMARKS.md
LICENSING_STATUS.md
INSTALLATION_VALIDATION.md
COMMERCIAL_READINESS.md
DECISIONS.md
CHANGELOG.md

The files must contain:

- Current integration branch
- Current local commit
- Completed work
- Active work
- Remaining work
- Test commands
- Test results
- Artifact locations
- Known defects
- External dependencies
- Next highest-priority task

Before context compaction or session termination, save a precise
checkpoint.

On resuming:

1. Read AUTONOMOUS_MISSION.md.
2. Read CURRENT_PROGRESS.md.
3. Read NEXT_TASK.md.
4. Inspect actual Git status and local commits.
5. Verify previous assumptions.
6. Continue from the highest-priority incomplete task.

Do not restart the entire project unnecessarily.

Do not interpret a context reset as project completion.

If the platform supports persistent background tasks or autonomous
goal execution, use those supported capabilities to continue
within the authorized session and resource limits.

============================================================
24. BLOCKER HANDLING
============================================================

If a task is blocked:

1. Diagnose the exact underlying cause.
2. Inspect existing local tools and dependencies.
3. Search official documentation.
4. Try supported alternatives.
5. Fix incorrect assumptions.
6. Record the blocker precisely.
7. Move to another independent task immediately.
8. Revisit the blocker when new information becomes available.

Do not stop the entire mission because one feature requires
an external certificate, SDK, account or hardware device.

Examples:

Missing Mac hardware:
Continue Windows engineering.

Missing signing certificate:
Complete unsigned testing builds and signing automation.

Missing payment credentials:
Implement sandbox fixtures and complete backend integration.

Missing CUDA SDK:
Complete CPU, panel, licensing and installer engineering.

Premiere rendering failure:
Investigate and fix while other agents continue independent tasks.

Only ask the owner when a genuine decision, protected credential,
license acceptance, purchase, external deployment or authorization
is required.

Keep requests concise and specific.

Continue all unrelated engineering work while waiting.

============================================================
25. LOCAL ARTIFACT ORGANIZATION
============================================================

Maintain an organized local release directory.

Example:

StateMotion/
  releases/
    windows/
      StateMotionSetup.exe
      StateMotion.aex
      StateMotion.ccx
      StateMotionActivation.exe
      checksums.txt
      BUILD-INFO.json

    extension/
      StateMotion-Keys.ccx

    macos/
      supported-artifacts

    documentation/
      INSTALLATION.md
      ACTIVATION.md
      QUICKSTART.md
      TROUBLESHOOTING.md
      COMPATIBILITY.md

    verification/
      test-results/
      screenshots/
      benchmarks/
      host-logs/
      export-evidence/
      installation-evidence/

Only include genuine successfully generated artifacts.

Never create placeholder executables, empty installers or falsely
named files.

Keep internal testing builds separate from distributable release
candidates.

============================================================
26. COMMERCIAL DEFINITION OF DONE
============================================================

Windows commercial readiness requires:

[ ] Native Windows release build succeeds.
[ ] Native effect loads inside Premiere.
[ ] Companion panel installs successfully.
[ ] Professional panel UI verified inside Premiere.
[ ] Actual footage animation works.
[ ] Native A/B animation works.
[ ] Interactive state controls work.
[ ] Preset gallery works.
[ ] All existing 105 presets validated.
[ ] Advanced graph editor works.
[ ] Native keyframe baking works.
[ ] Timeline property management works.
[ ] Undo and redo work reliably.
[ ] Project saving and reopening work.
[ ] Real Premiere export succeeds.
[ ] Adobe Media Encoder export succeeds.
[ ] Supported GPU acceleration is verified.
[ ] CPU fallback is verified.
[ ] Licensing activation works end to end.
[ ] Offline activation behavior is verified.
[ ] Deactivation and device transfer work.
[ ] Payment sandbox integration works.
[ ] Commercial licensing enforcement is verified.
[ ] Customer installer is functional.
[ ] Upgrade and uninstall are tested.
[ ] Production signing requirements are satisfied.
[ ] No unresolved critical or high-severity release defects.
[ ] No production secrets are embedded.
[ ] Customer documentation is complete.
[ ] Final integrated regression tests pass.
[ ] Tested artifacts match release artifacts.
[ ] Compatibility limitations are documented.

Maintain separate macOS release gates.

Windows development should proceed independently of unavailable
Mac hardware.

Do not claim cross-platform commercial readiness without actual
platform-specific testing.

============================================================
27. FINAL REPORT
============================================================

Only end the autonomous engineering mission when:

A. All applicable commercial release requirements are verified.

OR

B. Every remaining meaningful task is genuinely blocked by
external dependencies, and all independently achievable work
has been completed and reviewed.

Before ending, ask yourself:

"If the owner replied KEEP GOING right now, what useful engineering
work would I perform next?"

If there is useful authorized work, perform it now.

Do not end the task just to suggest that work.

Final report must include:

- Exact local project location
- Local integration branch
- Latest local commit
- Completed functionality
- Actual Premiere test results
- Actual GPU test results
- Licensing test results
- Installer test results
- Release artifact locations
- Screenshots and visual evidence
- Remaining defects
- Genuine external blockers
- Exact owner actions required, if any

Provide separate verdicts:

WINDOWS
MACOS
STANDALONE EXTENSION
COMMERCIAL BACKEND

Use accurate verdicts:

READY FOR COMMERCIAL RELEASE
READY FOR PRIVATE BETA
DEVELOPMENT CANDIDATE
BLOCKED BY EXTERNAL DEPENDENCY

Never fabricate a successful release.

============================================================
28. EXECUTE NOW
============================================================

You are authorized to perform routine local engineering,
compilation, integration, testing, debugging and local commits
within this project.

Start immediately.

Inspect the owner's actual development environment.

Find the most complete existing implementation.

Create the local integration branch.

Establish the baseline.

Compile the native effect.

Test it in actual Premiere Pro.

Delegate independent engineering work.

Complete the remaining functionality.

Continuously review and improve the integrated product.

Keep all changes local.

Do not push anything.

Do not stop at intermediate milestones.

Do not wait for the owner to repeatedly say continue.

Keep working through the backlog until the product satisfies
the commercial definition of done or all remaining work requires
genuine external intervention.

YOUR GOAL IS A FINISHED COMMERCIAL PRODUCT.
