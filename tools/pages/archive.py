"""Complete, verified Pages archives and cumulative immutable-URL retention."""
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import shutil
import stat
import zipfile

TAG = re.compile(r"pages-site-[0-9]+-[0-9]+(?:-baseline)?\Z")
REVISION = re.compile(r"[0-9a-f]{40}\Z")
LIMIT = 1024 ** 3
MARKER = "pages-release.json"


def digest(data):
    return hashlib.sha256(data).hexdigest()


def safe_path(name):
    if not isinstance(name, str) or not name or "\\" in name:
        raise ValueError("Invalid archive path")
    path = PurePosixPath(name)
    if path.is_absolute() or any(p in ("", ".", "..") for p in name.split("/")):
        raise ValueError("Unsafe archive path")
    return path


def files(root):
    result = []
    for path in sorted(Path(root).rglob("*")):
        if path.is_symlink():
            raise ValueError("Symlinks cannot enter a Pages archive")
        if path.is_file():
            name = path.relative_to(root).as_posix()
            safe_path(name)
            result.append((name, path))
    if sum(p.stat().st_size for _, p in result) > LIMIT:
        raise ValueError("Site exceeds the 1 GiB publication limit")
    return result


def immutable(name):
    return name.startswith("vendor/") or (name.startswith("rec-demo/")
        and name not in ("rec-demo/index.html", "rec-demo/release.json"))


def retain(site, previous):
    """Keep every old cohort/legacy/vendor byte, including during rollback."""
    for name, old in files(previous):
        if not immutable(name):
            continue
        target = Path(site) / name
        if target.exists() and target.read_bytes() != old.read_bytes():
            raise ValueError(f"Immutable published URL changed: {name}")
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(old, target)


def recording_release(demo):
    release = json.loads((demo / "release.json").read_text())
    base = f"releases/{release['buildId']}/"
    if not re.fullmatch(r"releases/[0-9a-f]{16}/", base) or release["basePath"] != base:
        raise ValueError("Invalid recording-demo pointer")
    if release["manifest"] != base + "asset-manifest.json" or base not in (demo / "index.html").read_text():
        raise ValueError("Recording-demo HTML and pointer disagree")
    return release


def validate_site(site, kind="full"):
    site = Path(site).resolve()
    files(site)
    required = ["index.html", "app.js", "styles.css", "pieces.json", "login/index.html",
        "login/practice/index.html", "login/teacher/index.html", "warm-up/entry.js",
        "notation/score-renderer.js", "rec-demo/index.html", "rec-demo/legacy-index.html"]
    if kind == "full":
        required += ["ear-training/flow.js", "ear-training/player.js", "ear-training/entry.js",
            "ear-training/notation-editor.css", "ear-training/exercise-flow.css",
            "ear-training/notices/smplr-README.md"]
    for name in required:
        if not (site / name).is_file():
            raise ValueError(f"Incomplete public site: {name}")
    release = recording_release(site / "rec-demo")
    manifests = [(site / "vendor/verovio/manifest.json", "files"),
        (site / "rec-demo/asset-manifest.json", "assets"),
        (site / "rec-demo" / release["manifest"], "assets")]
    for manifest, key in manifests:
        for asset in json.loads(manifest.read_text())[key]:
            path = (manifest.parent / asset["path"]).resolve()
            if not path.is_relative_to(site):
                raise ValueError("Manifest escapes public site")
            data = path.read_bytes()
            if len(data) != asset["bytes"] or digest(data) != asset["sha256"]:
                raise ValueError(f"Published manifest mismatch: {asset['path']}")


def seal(site, destination, tag, revision, kind="full", parent=None, workflow_revision=None):
    if not TAG.fullmatch(tag) or not REVISION.fullmatch(revision) or kind not in ("full", "legacy"):
        raise ValueError("Invalid publication identity")
    workflow_revision = workflow_revision or revision
    if not REVISION.fullmatch(workflow_revision):
        raise ValueError("Invalid workflow revision")
    site, destination = Path(site), Path(destination)
    validate_site(site, kind)
    marker = {"schema": 1, "release": tag, "source_revision": revision, "kind": kind}
    (site / MARKER).write_text(json.dumps(marker) + "\n")
    destination.mkdir(parents=True, exist_ok=False)
    index = []
    with zipfile.ZipFile(destination / "site.zip", "w", zipfile.ZIP_DEFLATED) as archive:
        for name, path in files(site):
            data = path.read_bytes()
            index.append({"path": name, "bytes": len(data), "sha256": digest(data)})
            archive.writestr(name, data)
    metadata = {**marker, "workflow_revision": workflow_revision, "parent": parent,
        "archive_sha256": digest((destination / "site.zip").read_bytes()), "files": index}
    (destination / "publication.json").write_text(json.dumps(metadata, indent=2) + "\n")
    return metadata


def unpack(source, destination, expected_tag):
    source, destination = Path(source), Path(destination)
    metadata = json.loads((source / "publication.json").read_text())
    if (metadata.get("schema") != 1 or metadata.get("release") != expected_tag
        or not TAG.fullmatch(expected_tag) or not REVISION.fullmatch(metadata.get("source_revision", ""))
        or metadata.get("kind") not in ("full", "legacy")):
        raise ValueError("Invalid publication archive identity")
    data = (source / "site.zip").read_bytes()
    if digest(data) != metadata.get("archive_sha256"):
        raise ValueError("Publication archive checksum mismatch")
    index = metadata["files"]
    names = [str(safe_path(item["path"])) for item in index]
    if len(set(names)) != len(names) or sum(item["bytes"] for item in index) > LIMIT:
        raise ValueError("Duplicate paths or oversized publication")
    with zipfile.ZipFile(source / "site.zip") as archive:
        if sorted(archive.namelist()) != sorted(names):
            raise ValueError("Publication archive file set changed")
        for item in index:
            info = archive.getinfo(item["path"])
            mode = stat.S_IFMT(info.external_attr >> 16)
            if mode not in (0, stat.S_IFREG) or info.file_size != item["bytes"] or type(item["bytes"]) is not int or item["bytes"] < 0:
                raise ValueError("Invalid publication member")
        destination.mkdir(parents=True, exist_ok=False)
        for item in index:
            data = archive.read(item["path"])
            if digest(data) != item["sha256"]:
                raise ValueError("Publication member checksum mismatch")
            target = destination / item["path"]
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
    marker = json.loads((destination / MARKER).read_text())
    if any(marker.get(k) != metadata[k] for k in ("schema", "release", "source_revision", "kind")):
        raise ValueError("Publication marker mismatch")
    validate_site(destination, metadata["kind"])
    return metadata


def stage(candidate, output, previous=None, rollback=None, recording_demo=None):
    if recording_demo and rollback:
        raise ValueError("Choose either a new recording demo or an archived rollback")
    source = Path(rollback or candidate)
    files(source)
    shutil.copytree(source, output)
    demo = Path(output) / "rec-demo"
    if recording_demo:
        # Only promote the selected cohort. A local build store can also hold
        # unpublished experiments from earlier builds in this checkout.
        built = Path(recording_demo)
        release = recording_release(built)
        cohort = Path(release["basePath"])
        files(built / cohort)
        shutil.copytree(built / cohort, demo / cohort, dirs_exist_ok=True)
        for name in ("index.html", "release.json"):
            shutil.copyfile(built / name, demo / name)
    elif previous and not rollback:
        shutil.rmtree(demo)
        shutil.copytree(Path(previous) / "rec-demo", demo)
    if previous:
        retain(output, previous)
