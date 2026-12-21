"""Manual-only archive/Pages handoff. No command changes Pages configuration."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
from archive import MARKER, TAG, REVISION, seal, stage, unpack

REPO = "thdecn/apartmender"
SITE = "https://thdecn.github.io/apartmender/"


def gh(*args):
    subprocess.run(["gh", *args], check=True, stdout=subprocess.DEVNULL)


def live_bytes(name):
    # No Auth header goes to the public site. Cache-bust the release checkpoint.
    request = urllib.request.Request(SITE + name + f"?publication_check={time.time_ns()}",
        headers={"Cache-Control": "no-cache"})
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return response.read()
    except urllib.error.HTTPError as error:
        if error.code == 404:
            return None
        raise


def publication_history():
    pages = json.loads(subprocess.check_output(["gh", "api", "--paginate", "--slurp",
        f"repos/{REPO}/releases"]))
    candidates = [release for page in pages for release in page
        if not release.get("draft") and TAG.fullmatch(release.get("tag_name", ""))
        and not release["tag_name"].endswith("-baseline")]
    if any(not r.get("published_at") for r in candidates):
        raise ValueError("Invalid publication history")
    candidates.sort(key=lambda r: (r["published_at"], r["id"]), reverse=True)
    return [r["tag_name"] for r in candidates]


def check_live(expected, baseline="docs", read=live_bytes, recovery=""):
    current = read(MARKER)
    if expected == "bootstrap":
        if current is not None:
            raise ValueError("Site already has a publication marker; use its current release")
        if publication_history():
            raise ValueError("Publication history exists; use archived recovery instead of bootstrap")
        for name in ("rec-demo/index.html", "rec-demo/release.json"):
            if read(name) != (Path(baseline) / name).read_bytes():
                raise ValueError("Bootstrap baseline differs from the live recording demo")
        return
    if not TAG.fullmatch(expected):
        raise ValueError("Invalid live release tag")
    if current is None:
        history = publication_history()
        # Explicit recovery restores the newest complete cumulative archive, never tracked docs.
        if recovery == expected and history and history[0] == expected:
            return
        raise ValueError("Live marker missing; only explicit newest-archive recovery is allowed")
    marker = json.loads(current)
    if not isinstance(marker, dict) or marker.get("release") != expected:
        raise ValueError("Live release changed or is unavailable; stop and inspect before publication")


def download(tag, cache):
    if not TAG.fullmatch(tag):
        raise ValueError("Invalid archive release tag")
    destination = Path(cache) / tag
    destination.mkdir(parents=True)
    gh("release", "download", tag, "--repo", REPO, "--pattern", "site.zip",
        "--pattern", "publication.json", "--dir", str(destination))
    site = destination / "site"
    metadata = unpack(destination, site, tag)
    return site, metadata


def prepare(args):
    if not TAG.fullmatch(args.tag) or not REVISION.fullmatch(args.revision):
        raise ValueError("Invalid candidate identity")
    if args.rollback and not TAG.fullmatch(args.rollback):
        raise ValueError("Invalid rollback archive tag")
    if args.command != "preview":
        check_live(args.previous, recovery=args.rollback)
    archive_root = Path(args.archives)
    with tempfile.TemporaryDirectory(prefix="pages-previous-") as temp:
        previous, rollback, restored = None, None, None
        parent = args.previous
        if args.previous == "bootstrap":
            previous = Path(temp) / "baseline"
            shutil.copytree("docs", previous)
            parent = args.tag + "-baseline"
            seal(previous, archive_root / parent, parent, args.revision, kind="legacy")
        else:
            previous, previous_metadata = download(args.previous, temp)
        if args.rollback:
            if args.rollback == args.previous:
                rollback, restored = previous, previous_metadata
            else:
                rollback, restored = download(args.rollback, Path(temp) / "rollback")
        stage(args.source, args.output, previous, rollback, args.recording_demo)
        seal(args.output, archive_root / args.tag, args.tag,
            restored["source_revision"] if restored else args.revision,
            kind=restored["kind"] if restored else "full", parent=parent,
            workflow_revision=args.revision)


def archive_release(folder):
    metadata = json.loads((folder / "publication.json").read_text())
    tag = folder.name
    with tempfile.TemporaryDirectory() as temp:
        unpack(folder, Path(temp) / "verified", tag)
    revision = metadata["workflow_revision"]
    if not REVISION.fullmatch(revision):
        raise ValueError("Invalid archive target")
    gh("release", "create", tag, str(folder / "site.zip"), str(folder / "publication.json"),
        "--repo", REPO, "--target", revision, "--draft", "--prerelease", "--latest=false",
        "--title", tag, "--notes", "Complete verified Pages recovery archive. Retain all publication archives; see docs/pages-publication.md.")
    # Failed uploads stay drafts; only a complete archive is made discoverable before deploy.
    gh("release", "edit", tag, "--repo", REPO, "--draft=false", "--prerelease", "--latest=false")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["prepare", "preview", "check-live", "archive"])
    parser.add_argument("--previous", default="bootstrap")
    parser.add_argument("--rollback", default="")
    parser.add_argument("--tag", default="pages-site-0-0")
    parser.add_argument("--revision", default="")
    parser.add_argument("--recording-demo", help="Promote the active cohort from this generated rec-demo directory")
    parser.add_argument("--source", default="tools/ear-training/.build/site")
    parser.add_argument("--output", default="tools/pages/.build/site")
    parser.add_argument("--archives", default="tools/pages/.build/archives")
    args = parser.parse_args()
    if args.command in ("prepare", "check-live", "archive"):
        if (os.environ.get("GITHUB_EVENT_NAME") != "workflow_dispatch"
            or os.environ.get("GITHUB_REF") != "refs/heads/main"
            or os.environ.get("GITHUB_REPOSITORY") != REPO):
            parser.error("Publication operations require the manually dispatched main workflow")
    if args.command in ("prepare", "preview"):
        prepare(args)
    elif args.command == "check-live":
        check_live(args.previous, recovery=args.rollback)
    else:
        expected = f"pages-site-{os.environ['GITHUB_RUN_ID']}-{os.environ['GITHUB_RUN_ATTEMPT']}"
        folders = list(Path(args.archives).iterdir())
        names = {p.name for p in folders}
        if expected not in names or not names.issubset({expected, expected + '-baseline'}):
            raise ValueError("Candidate archives do not belong to this workflow run")
        for folder in sorted(folders, key=lambda p: not p.name.endswith("-baseline")):
            metadata = json.loads((folder / 'publication.json').read_text())
            if metadata['workflow_revision'] != os.environ['GITHUB_SHA']:
                raise ValueError("Candidate workflow revision changed")
            archive_release(folder)


if __name__ == "__main__":
    main()
