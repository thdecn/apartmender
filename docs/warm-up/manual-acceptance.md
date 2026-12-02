# Warm Up: owner and operator walkthrough

Issue [#95](https://github.com/thdecn/apartmender/issues/95), Bead `sludge-5l8.11`.
**Status: NOT RUN.** The automated/static evidence is in [release.md](release.md).
The required fresh physical observations and final owner approval remain pending.
Previous notation-pilot device reports are historical, not Warm Up acceptance.

## 1. Confirm the build and test pair

First review and merge the `.11` handoff PR, including its small Teacher-layout
correction, then wait for its normal Pages build. The tested application
candidate is `068c6d492c6a02cf8202a2c5f91c22c80c968030`; the current published
baseline was `f135ae44eb6465dff7b07c53ed11cf62fcb02495` (PR105) when preparation
started. The candidate fix is not claimed published. From the merged checkout,
verify the actual merge revision before testing:

```sh
node tools/check-warm-up-release.mjs --revision YOUR_EXACT_MERGE_SHA \
  --site https://thdecn.github.io/apartmender/ \
  --report /private/tmp/warm-up-published-identity.json
```

Require all 53 selected files to match locally and publicly; record that exact
revision. The retained baseline report covers only 52 Warm Up files and excludes
the changed Teacher host. If another application build ships before testing,
rerun the check. Then use the published
[public Home](https://thdecn.github.io/apartmender/) and
[Student Home](https://thdecn.github.io/apartmender/login/practice/).

Use a separate fresh test window/profile. Do not discard an existing recorded
Practice queue or its Auth/IndexedDB data to refresh the application. No new
migration or account provisioning is needed. The accepted backend migration is
`20261128090000_student_warm_up_setting.sql`; its actual operator rollout was
accepted in `.10` on 30 November, not rerun by this frontend verification.

The previous approved test pair was Student B and Student C, both Active and
both flags false. **That is historical retention, not a current read.** Recheck
before using B as the enabled candidate and C as the disabled control. Use only
operator-approved test accounts; Teacher linkage/Bach Assignment is not needed
for Warm Up. Keep identity mappings and credentials in the existing private
operator workflow. Share aliases, boolean results and observations only.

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

Expected: three true eligibility/distinctness checks and both flags false.
If the actual state differs, keep it unchanged and resolve the intended pair
before enabling anything. This checklist does not authorize resetting someone
else's setting, lifecycle, notes or Assignments.

## 2. Establish the disabled baseline, then enable only B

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
3. **Technical Exercises.** In landscape, open a Mozart passage, read both
   staves/landing context, and check arrows plus horizontal swipes in both
   directions. Right arrow/left swipe advances chronologically; no wrap beyond
   either passage boundary. No Good/Mistake/Advance, streak, mode or fingering
   editing. Header/time/navigation remain usable at the actual device size.
4. **Foreground/rotation.** Watch a countdown advance, background for roughly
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
Assignments as cleanup for this task.

## 5. Safe report to return here

Report the preflight/enable/restore boolean results (no identities), then:

```text
Application revision: exact verified merged/Pages SHA
Mac: model / OS+build / Safari+build / date / steps 1–7 PASS or exceptions
Phone: model / iOS+build / Safari+build / date / steps 1–7 PASS or exceptions
Tablet: model / iPadOS+build / Firefox+build / date / steps 1–7 PASS or exceptions
Completion branches actually observed: ...
B/C final flags and Active retention: ...
Usability observations: ...
Owner release/rollback decision: approved / changes required
```

The agent then records the supplied observations without inventing timestamps
or success, prepares the final evidence update for normal focused review and owner
incorporation. The first handoff PR merge does not close missing manual gates.
Only after all five #95 criteria are satisfied may `.11` and the Warm Up epic close. Check authorized successors before retiring the
shared routine; no retirement is performed by preparing this walkthrough.
