# Manual generated-site publication — sludge-akg / #138

The original host served `main:/docs`. Generated bundles are built from source.
The **Publish generated Pages site** workflow prepares and deploys a complete
site to the same `https://thdecn.github.io/apartmender/` URL. Only a deliberate
manual run from `main` can create recovery releases or deploy. PR runs have
read-only permissions, build/test a local preview, and cannot publish.
Publication requires a manual dispatch from accepted main.

The workflow builds Ear Training from pinned source and lockfiles. The owner
can also publish the full recording demo from the same main revision. Every
publication retains previously published immutable recording-demo and vendor URLs.
Public/Auth/Student/Teacher routes, catalogue ordering, Warm Up, existing Practice,
Auth origin and Supabase configuration stay as authored in accepted main.
No database migration, hosted flag/account change or additional secret is needed.
The workflow uses its scoped `GITHUB_TOKEN` only for repository archives/Pages;
no token is sent to the public site.

## First cutover — owner actions after review and merge

1. Confirm the accepted `main` revision and retain access to repository Settings
   and Actions. Review green CI and the generated-site tests before publication.
2. In **Settings → Pages → Build and deployment → Source**, select **GitHub
   Actions**. Keep the existing hostname/path; do not introduce a custom domain.
   Protect the `github-pages` environment to allow only `main`; add an approval
   reviewer if desired. The workflow itself permits manual `main` runs only.
3. In **Actions → Publish generated Pages site → Run workflow**, select `main`,
   set `previous_release` to `bootstrap`, leave `rollback_to` blank, and run.
   Bootstrap requires the live site to have no publication marker and the live
   recording-demo HTML/pointer to match the accepted tracked baseline. A mismatch
   stops the run; investigate instead of bypassing it.
4. Approve the environment deployment if configured. The workflow rechecks the
   live checkpoint, stores the baseline and complete candidate in durable GitHub
   Releases, then deploys. Never change/delete an existing archive to force it.
5. After success, open `/apartmender/pages-release.json` and confirm its release
   tag and source revision match the run. Open Ear Training signed out and
   complete the Proton-enabled / Student C-off entry checks under `.14`.
   Final integrated phone/audio/editor acceptance remains `.15`.

## Subsequent publications

Read `release` from the live `pages-release.json`. Run the same workflow from
accepted `main` with that exact tag as `previous_release` and blank `rollback_to`.
A stale/missing live checkpoint fails closed, including after an approval wait.
Manual deployments share one concurrency group; PR checks use separate groups.
There is no automatic deployment on push or PR merge.

### Publish the full recording demo

For the WAV/JSON and MIDI Lab rollout, merge PR #173 first. In **Publish
generated Pages site**, select `main`, enter the current live tag as
`previous_release`, check **Publish the full recording demo from main**
(`publish_recording_demo`), and leave `rollback_to` blank. The build stages the
selected recording-demo release, updates its entry page and pointer, and runs
the generated-site browser checks before any deployment approval. The previous
archive supplies older immutable recording-demo and vendor files. An immutable
path collision stops the build.

After the build and publish jobs succeed, check that `pages-release.json`
reports the merged revision. Open `rec-demo/release.json` and confirm its
build ID matches the recording-demo build log. Visit `/apartmender/rec-demo/`
and select **Open MIDI laboratory**. Choose **Back to recording demo** to
record two short takes. Download each WAV and its matching JSON.

For an ordinary site update, leave the recording-demo checkbox clear to keep
the current live demo. For a rollback, also leave it clear: the selected archive
provides the entry page and recording-demo pointer. Both paths retain the
cumulative immutable files.

## Durable recovery and rollback

Each manual run uses a unique `pages-site-<run-id>-<attempt>` GitHub prerelease,
marked **not Latest**, containing `site.zip` and `publication.json`. Initial
cutover also archives `pages-site-<run-id>-<attempt>-baseline` for pre-cutover
recovery. Every ZIP member has a byte count and SHA-256, with a complete-archive
SHA-256 and source/workflow revisions. Archives reject changed/missing members,
unsafe paths, links, duplicate paths and sites over 1 GiB. Keep every publication
release and asset: the seven-day Actions artifacts and local caches are transport,
not the durable recovery archive. Each successful candidate cumulatively retains
all previously published immutable URLs, so a clean runner needs only the live
complete archive plus an optional rollback target.

To roll back, run from `main` with the **current live** tag as `previous_release`
and the chosen archived tag as `rollback_to`. The selected ordinary site is
restored while newer immutable URLs are retained. The rollback is itself archived
under a new run tag before deployment; `pages-release.json` names the rollback
run and the restored source revision. Restoring the baseline intentionally removes
the generated piano feature; tests expect its unavailable entry rather than
claiming Ear Training acceptance. Never delete newer cohort files during rollback.

An upload failure stays a draft release and prevents deployment. A completed
archive followed by failed deployment remains a valid recovery candidate, not
proof that the site changed. Read the actual live marker before retrying. Do not
reuse an archive tag or overwrite release assets. Bootstrap is permitted only
when there is no non-draft candidate publication archive in release history and
the live-baseline checks pass. Baseline-only archives or incomplete draft uploads
can therefore retry a demonstrably pre-deployment bootstrap.

If an archive completed but the first deployment failed, or a marker unexpectedly
vanishes after cutover, inspect the release history. Set **both** `previous_release`
and `rollback_to` to the newest non-draft `pages-site-<run-id>-<attempt>` archive
(exclude `-baseline`). Missing-marker recovery accepts only that explicit newest
cumulative archive; older tags, ordinary updates and bootstrap fail closed. The
complete archive is verified before use, and all its retained URLs are republished.
If the release archive is missing/corrupt, stop and repair recovery availability;
never replace it with tracked `docs/`. History API failures also stop publication.

**Before the first successful generated-site publication only**, the owner may
restore **Deploy from a branch → main → /docs** if the live site is still the
verified tracked baseline and no additional immutable cohort/vendor URLs exist.
Generated Ear Training is unavailable on that source-only baseline.

**After any generated-site publication**, keep the cumulative archive-based
publication/rollback path. Switching to tracked `docs/` can remove older published
URLs absent from Git, and must not be used as recovery. If Actions is unavailable,
restore its availability and then republish the verified cumulative recovery
archive, retaining newer immutable URLs. Leave the existing site in place meanwhile.
An unexpectedly missing live marker after cutover requires investigation of the
release/deployment history; do not treat it as permission for a fresh bootstrap.

## Local verification and evidence limits

Install pinned root/recording-demo/Ear Training dependencies, then run `npm test`, `npm run ear-training:build` and `npm run rec-demo:build`. Remove only ignored `tools/pages/.build/` before
restaging, then run:

```sh
python3 -B tools/pages/publication.py preview --revision "$(git rev-parse HEAD)" \
  --recording-demo experiments/rec-demo/.build/site/rec-demo
EXPECT_FULL_RECORDING_DEMO=true npx playwright test --config=playwright.pages.config.mjs
```

Preview creates only local archives. Python regression tests cover carry-forward,
rollback, live checkpoints and malformed archives; the browser suite serves the
assembled site at `/apartmender/` in Chromium/WebKit, verifies routes and pinned
runtime/notices, and exercises the shared flow with synthetic Auth/sample data.
This is not evidence of an actual Pages cutover, real account flags or heard
phone audio. Actual publication/rollback observations remain owner-operated.
