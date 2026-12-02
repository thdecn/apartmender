# Warm Up: owner and operator walkthrough

Issue [#95](https://github.com/thdecn/apartmender/issues/95), Bead `sludge-5l8.11`.
**Status: operator preflight/visibility reported; follow-up device checks,
restore/retention and final approval pending.** Automated/static evidence is in
[release.md](release.md).
The required fresh physical observations and final owner approval remain pending.
Previous notation-pilot device reports are historical, not Warm Up acceptance.

## 1. Confirm the build and test pair

PR108's Teacher-layout handoff is already merged as
`fda11595fa7e05bf54be581aadceece3e9c26890`; Pages built that revision and all
53 selected files matched. Owner feedback then requested the keep-awake and
activity-footer changes in this follow-up. Those changes are not yet claimed
published. First review/merge the follow-up PR, then wait for its Pages build.
From the merged checkout, verify the actual follow-up merge revision:

```sh
node tools/check-warm-up-release.mjs --revision YOUR_EXACT_MERGE_SHA \
  --site https://thdecn.github.io/apartmender/ \
  --report /private/tmp/warm-up-published-identity.json
```

Require all **54** selected files (including the new screen-awake module) to
match locally and publicly; record that exact revision. Retained earlier
52/53-file reports are historical and do not establish follow-up publication.
If another application build ships before testing, rerun the check. Then use
the published [public Home](https://thdecn.github.io/apartmender/) and
[Student Home](https://thdecn.github.io/apartmender/login/practice/).

Use a separate fresh test window/profile. Do not discard an existing recorded
Practice queue or its Auth/IndexedDB data to refresh the application. No new
migration or account provisioning is needed. The accepted backend migration is
`20261128090000_student_warm_up_setting.sql`; its actual operator rollout was
accepted in `.10` on 30 November, not rerun by this frontend verification.

B/C preflight and enablement were reported during this acceptance pass:
both were distinct Active confirmed Students with flags false; after guarded
B enablement, the owner observed Warm Up for B and public Home and absent for C.
B remains the enabled candidate and C the false control until restore/explicit
retention. The owner additionally authorized their Proton Student account for
testing; its actual enablement and prior state still need an operator report.
Do not repeat enablement on an already true account. Recheck current state if
resuming after changes; preserve the actual original value for every account
changed by this acceptance pass.

Use only operator-approved accounts; Teacher linkage/Bach Assignment is not
needed. Keep identity mappings and credentials private. Share aliases, boolean
results and observations only. The preflight/enable transaction below documents
the original B/C procedure; it is not an instruction to reset those accounts.

In the protected SQL editor of project `jxhxerchsxonsgmqsatd`, replace the two
placeholders privately. This read returns no identity or Student content:

```sql
begin read only;
with pair as (
  select 'REPLACE_WITH_APPROVED_STUDENT_B_UUID'::uuid as candidate,
         'REPLACE_WITH_APPROVED_STUDENT_C_UUID'::uuid as control
)
select candidate <> control as distinct_identities,
       exists (select 1 from public.students s
         join app_private.account_access a on a.auth_user_id = s.id
         join auth.users u on u.id = s.id
         where s.id = candidate and a.application_role = 'Student'
           and a.account_state = 'Active' and u.email_confirmed_at is not null)
         as candidate_active_confirmed,
       exists (select 1 from public.students s
         join app_private.account_access a on a.auth_user_id = s.id
         join auth.users u on u.id = s.id
         where s.id = control and a.application_role = 'Student'
           and a.account_state = 'Active' and u.email_confirmed_at is not null)
         as control_active_confirmed,
       (select warm_up_enabled from public.students where id = candidate)
         as candidate_previous_flag,
       (select warm_up_enabled from public.students where id = control)
         as control_previous_flag
from pair;
rollback;
```

For initial setup, expect three true eligibility/distinctness checks and both
flags false. When resuming after the B enablement already reported here, expect
B true and C false; preserve that state until restore/explicit retention. If
actual state differs from the intended phase, keep it unchanged and resolve the
pair before changing anything. This checklist does not authorize resetting someone
else's setting, lifecycle, notes or Assignments.

## 2. Establish the disabled baseline, then enable only B

**Already reported for B/C in this acceptance pass. Do not repeat this update
while B is already enabled.** The following records the original procedure.

Before a flag change, sign in as B and C in separate test sessions. Both should
have no Warm Up tile; their comments, assigned Pieces and controls are unchanged.
Public Home has Warm Up first independently of those settings.

An authorized operator may then run this exact compare-and-set transaction.
It changes one approved flag and leaves C false; any guard failure rolls back.
Record the prior false value and retain protected restore access.

```sql
begin;
set local lock_timeout = '5s';
do $$
declare target uuid := 'REPLACE_WITH_APPROVED_STUDENT_B_UUID'::uuid;
        control uuid := 'REPLACE_WITH_APPROVED_STUDENT_C_UUID'::uuid;
        desired boolean := true;
        expected boolean := false;
        changed integer;
begin
  if target = control or not exists (
    select 1 from public.students s
    join app_private.account_access a on a.auth_user_id = s.id
    where s.id = control and not s.warm_up_enabled
      and a.application_role = 'Student' and a.account_state = 'Active'
  ) then raise exception 'Expected a distinct Active disabled control'; end if;
  update public.students s set warm_up_enabled = desired
  where s.id = target and s.warm_up_enabled = expected
    and exists (select 1 from app_private.account_access a
      where a.auth_user_id = s.id and a.application_role = 'Student'
        and a.account_state = 'Active');
  get diagnostics changed = row_count;
  if changed <> 1 then raise exception 'Expected exactly one eligible test flag'; end if;
end;
$$;
commit;
```

Reopen Student Home: B gets one Warm Up tile before the same assigned Pieces;
C still gets none. A true flag is not an Assignment and does not change the
number/order of assigned Pieces. There is no Student/Teacher enablement switch.
No agent performs this hosted change, and no credentials go into this repository.

## 3. Run this physical checklist on each required platform

Required platforms are **macOS Safari, iPhone Safari and iPad Firefox**.
Record actual model, OS version/build, browser version/build, application
revision, test date and results. If versions are unchanged from prior testing,
explicitly reconfirm them; do not silently copy old values.

1. **Entry and choices.** Check public Home, enabled B and disabled C. Warm Up
   is first in public/B, absent in C, with comments/Piece order preserved.
   Check Slow Practice above Technical Exercises; all three Bach passage labels;
   and categories Alberti Bass, Trills, Scales, Arpeggios in that order. Trills
   and Scales open directly; the other categories have two choices. Chooser time
   does not consume any later activity's five minutes.
2. **Slow Practice.** Open a Bach passage: only the piece/range sentence,
   inline live M:SS and Home. No cards or scoring controls. Check the first two
   labels distinguish landing bars, and the final choice includes all bar 34.
   Use Home once before expiry and confirm immediate return to launch Home.
3. **Technical Exercises.** Confirm the score attribution link is available in
   the Technical chooser and absent beneath the activity. In landscape, open a Mozart passage, read both
   staves/landing context, and check arrows plus horizontal swipes in both
   directions. Right arrow/left swipe advances chronologically; no wrap beyond
   either passage boundary. No Good/Mistake/Advance, streak, mode or fingering
   editing. Header/time/navigation remain usable at the actual device size.
4. **Foreground/rotation.** On each device, also leave Slow and Technical
   activities untouched beyond that device’s usual dim/auto-lock interval;
   verify the display stays awake when the browser grants a screen wake lock.
   Record any unsupported/denied capability instead of assuming success.
   Watch a countdown advance, background for roughly
   15 seconds, and return: background time was excluded. On touch Technical
   Exercises, portrait shows the rotate hint and pauses; landscape resumes.
   Also background while the hint covers the activity, return still covered,
   then rotate to landscape: timing resumes only after both pauses clear.
5. **Reload and origin.** Reload mid-activity: same selected passage/origin,
   first technical card and fresh 5:00, without restoring elapsed time. Check
   early Home from both branches. With B's login still present, navigate the
   same tab to public Home and launch there: Home stays public. Student-origin
   Home stays Student. There is no exit confirmation or manual timer control.
6. **Actual completion.** On each device allow one selected activity to accrue
   five full visible/unobscured minutes. It becomes a separate exact
   “Warm up complete” screen with Home below. Home returns to launch origin.
   Across the three devices include completion of both Slow and Technical
   branches (suggestion: Slow on Mac, Technical on iPhone/iPad). Do not use a
   synthetic clock for this physical pass. The automated matrix separately
   covers expiry of all nine activities/both origins.
7. **Usability.** Report readable notation/text, accessible controls, any clipped
   content, failed images, unexpected saved activity or route problems. State
   whether the fixed Warm Up MVP is usable and whether rollout is approved.
   Thorough future UI/UX work remains a separate epic.

A failure or missing platform is recorded as such; it does not become a pass
because automated emulation succeeded. Keep `.11` and the epic open until the
actual evidence and owner decision are incorporated and reviewed.

## 4. Restore the test flag and record retention

After testing, restore B to its original false value using the same exact guarded
transaction in step 2 with **only** `desired boolean := false` and
`expected boolean := true`, retaining the same target/control UUIDs. Repeat the
read-only preflight: both flags should be false and the accounts stay Active.
Reopen B and confirm the tile is hidden; public Warm Up remains available.
A failed eligibility/row-count guard requires operator investigation, not a
broader update or removal of guards. C remains unchanged throughout.

If the owner explicitly chooses to keep B enabled for a pilot instead, record
that exact retention decision and resulting flag state. A passing test alone is
not a decision to enable every Student. Do not delete the B/C accounts or their
Assignments as cleanup for this task. If the Proton account was also enabled,
record its original flag and restore it using its exact approved target UUID
and the unchanged C control, or record the owner's explicit keep-enabled
retention decision. Never apply the B restore to an unidentified account.

## 5. Safe report to return here

Report the preflight/enable/restore boolean results (no identities), then:

```text
Application revision: exact verified merged/Pages SHA
Mac: model / OS+build / Safari+build / date / steps 1–7 PASS or exceptions
Phone: model / iOS+build / Safari+build / date / steps 1–7 PASS or exceptions
Tablet: model / iPadOS+build / Firefox+build / date / steps 1–7 PASS or exceptions
Completion branches actually observed: ...
B/C and any Proton final flags, original values and Active retention: ...
Usability observations: ...
Owner release/rollback decision: approved / changes required
```

The agent then records the supplied observations without inventing timestamps
or success, prepares the final evidence update for normal focused review and owner
incorporation. The first handoff PR merge does not close missing manual gates.
Only after all five #95 criteria are satisfied may `.11` and the Warm Up epic close. Check authorized successors before retiring the
shared routine; no retirement is performed by preparing this walkthrough.
