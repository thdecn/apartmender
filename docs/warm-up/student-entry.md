# Student Warm Up entry

Issue [#93](https://github.com/thdecn/apartmender/issues/93), Bead `sludge-5l8.9`.
The accepted Student Home keeps its comments, assigned Piece order/count,
Normal/Hard controls and offline Practice policy. A separate verified true
setting prepends exactly one same-style Warm Up tile. It occupies no Assignment
slot and works with empty or partly unavailable assigned Piece lists.

## Additive visibility read

`browserData.createWarmUpSetting({ expectedActorId, onInvalidated })` returns a
memory-only `{ read, authChanged, destroy }` view. `read()` uses the existing
verified Auth client and calls only `student_warm_up_v1` with `{}`. It accepts
exactly one object containing only an actual boolean `enabled`, normalized as
`{ outcome: "warm_up_setting_loaded", enabled }`. Missing results, unavailable
RPC/network/Auth and malformed shapes produce explicit unavailable/invalid
outcomes; permission denial or invalidated identity produces access denied.
HTTP 401 and unauthenticated identity checks retain the existing
`unauthenticated` outcome, which stops only the affected tab.
Reads are bounded to 15 seconds. There is no arbitrary Student selector,
privileged key, table fallback or setting write. The legacy seven-field Student
projection is unchanged.

This consumes the accepted Sludge
[visibility contract](https://github.com/thdecn/Sludge/blob/396056d31221ef9a7e0625149d94049a03df1de2/docs/student-warm-up-v1.md),
whose actual hosted rollout `.10` was accepted by the owner on 30 November 2026.
No migration or hosted operation is introduced here. Existing/new settings
remain default false unless an authorized operator changes the intended row;
this frontend change does not enable any test or real account.

Each request captures its context generation, verifies the expected actor before
the RPC, and ignores old/superseded responses. Successful results require a
second actor check. Authoritative 401/403/42501 denial is handled before that
lookup, so an Auth outage cannot disguise denied access as temporary
unavailability. The wrapper subscribes to Auth identity changes; logout, account switch or password
recovery invalidates the old view immediately. Destroy unsubscribes and silences
pending responses. No enabled flag is saved as offline authority.

## Entry and lifecycle

The Student policy host checks initially, on foreground return, online retry,
and before each chooser/activity route. Pending or failed verification removes
the tile; strict false is silently disabled, while invalid/unavailable responses
show an operational status. Offline removes the tile until a current positive
read. Overlapping refreshes share one request. Revalidation never remounts a
running activity or resets its countdown. The flag controls entry visibility;
an already-open public-content exercise can continue during a transient outage
or later false result, but cannot be reopened/reloaded without verification.
Auth loss closes it and uses the existing Student access-loss policy. A tab-local
401 is never broadcast as an account-wide denial; actual role/account denial
retains the existing shared handling. Account switch disposes the old Warm Up view and requests a reload while preserving
existing Practice/fingering account-transition behavior.

Public and Student entry share `mountWarmUpEntry`, the fixed library and all
screens/timer/completion. Student routes use `#warm-up/student/<fixed-id>`;
public-origin fragments and arbitrary IDs/URLs cannot enter the Student host.
A valid reload re-verifies eligibility and starts a fresh five minutes on the
same activity. Home clears the identity and returns immediately to Student Home.
Public entry remains independent of Auth and returns to public Home.

Ordinary Warm Up navigation never opens, pauses, finishes or ingests a recorded
Practice; access-loss handling retains the existing policy. The shared
Practice host exposes `isHome()`, including pending opens; Student entry checks
it before and after asynchronous verification so a newly opening recorded
Practice cannot overlap a late Warm Up selection. Disposal preserves a separate
active Practice screen. Shared routing also guards pending/cancelled opens.

## Verification and release gate

`test/warm-up-setting.test.js` checks strict decoding, exact no-selector RPC,
unchanged seven-field reads, real identity rechecks, denial, timeout,
supersession and late logout/account-switch/disposal responses.
`e2e/warm-up-student.spec.js` uses synthetic Auth/RPC actors with the real
adapter, Student page and shared screens. All nine activities retain correct
ranges/landings, first card, fresh reload, completion and origin Home. It also
checks false/malformed/unavailable/unverified flags, empty/partial Assignments,
Auth/access races, preserved Practice, pending selection conflicts, foreground
timing, and unchanged journal partitions/no Practice uploads during Warm Up.

Run `npm test` and the Student/public Warm Up, Practice, catalogue, onboarding
and fingering browser suites with Chromium/WebKit. Root tests also include the
accepted recording demo; install its pinned dependencies with
`npm ci --prefix experiments/rec-demo --ignore-scripts` before that full run.
These are local/emulated checks. Required fresh physical-device/operator and
owner acceptance remains the separately gated #95 / `.11` after this PR merges.
