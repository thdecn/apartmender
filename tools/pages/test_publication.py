import json
from pathlib import Path
import shutil
import stat
import tempfile
import unittest
from unittest.mock import patch
import zipfile

import archive
import publication

REV = 'a' * 40


class PublicationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.site = self.root / 'site'
        self.site.mkdir()
        names = ['index.html', 'app.js', 'styles.css', 'pieces.json', 'login/index.html',
            'login/practice/index.html', 'login/teacher/index.html', 'warm-up/entry.js',
            'notation/score-renderer.js', 'rec-demo/legacy-index.html',
            'ear-training/entry.js', 'ear-training/flow.js', 'ear-training/player.js',
            'ear-training/notation-editor.css', 'ear-training/exercise-flow.css',
            'ear-training/notices/smplr-README.md', 'rec-demo/old-runtime.js', 'vendor/verovio/runtime.js']
        for name in names:
            self.write(name, name.encode())
        self.write('vendor/verovio/manifest.json', json.dumps({'files': [self.asset('runtime.js', b'vendor/verovio/runtime.js')]}).encode())
        self.write('rec-demo/asset-manifest.json', json.dumps({'assets': [self.asset('old-runtime.js', b'rec-demo/old-runtime.js')]}).encode())
        self.cohort('1111111111111111', b'first')
        self.point('1111111111111111')
        self.history_patch = patch('subprocess.check_output', return_value=b'[]')
        self.history_patch.start()

    def tearDown(self):
        self.history_patch.stop()
        self.temp.cleanup()

    def write(self, name, data):
        path = self.site / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)

    def asset(self, name, data):
        return {'path': name, 'bytes': len(data), 'sha256': archive.digest(data)}

    def cohort(self, identity, data):
        self.write(f'rec-demo/releases/{identity}/app.js', data)
        self.write(f'rec-demo/releases/{identity}/asset-manifest.json',
            json.dumps({'assets': [self.asset('app.js', data)]}).encode())

    def point(self, identity):
        self.write('rec-demo/index.html', f'<script src="releases/{identity}/app.js"></script>'.encode())
        self.write('rec-demo/release.json', json.dumps({'buildId': identity,
            'basePath': f'releases/{identity}/', 'manifest': f'releases/{identity}/asset-manifest.json'}).encode())

    def sealed(self, name='pages-site-1-1'):
        path = self.root / name
        archive.seal(self.site, path, name, REV)
        return path

    def test_roundtrip_complete_and_corrupt_archive_fails(self):
        source = self.sealed()
        target = self.root / 'restored'
        metadata = archive.unpack(source, target, source.name)
        self.assertEqual(metadata['source_revision'], REV)
        self.assertEqual((target / 'app.js').read_bytes(), b'app.js')
        (source / 'site.zip').write_bytes(b'changed')
        with self.assertRaisesRegex(ValueError, 'checksum'):
            archive.unpack(source, self.root / 'bad', source.name)

    def test_clean_runner_carries_old_urls_and_actual_recording_pointer(self):
        self.cohort('2222222222222222', b'newer')
        self.point('2222222222222222')
        old = self.sealed()
        previous = self.root / 'previous'
        archive.unpack(old, previous, old.name)
        shutil.rmtree(self.site / 'rec-demo/releases/2222222222222222')
        self.point('1111111111111111')
        self.write('obsolete-page.html', b'old')
        output = self.root / 'candidate'
        archive.stage(self.site, output, previous)
        self.assertEqual((output / 'rec-demo/release.json').read_bytes(), (previous / 'rec-demo/release.json').read_bytes())
        self.assertEqual((output / 'rec-demo/releases/2222222222222222/app.js').read_bytes(), b'newer')
        second = self.root / 'pages-site-2-1'
        archive.seal(output, second, second.name, REV, parent=old.name)
        restored = self.root / 'fresh-runner'
        archive.unpack(second, restored, second.name)
        self.assertEqual((restored / 'rec-demo/old-runtime.js').read_bytes(), b'rec-demo/old-runtime.js')

    def test_promote_one_built_cohort_and_keep_the_live_graph(self):
        old = '1111111111111111'
        new = '2222222222222222'
        unused = '3333333333333333'
        previous = self.root / 'live'
        shutil.copytree(self.site, previous)
        self.cohort(new, b'new demo')
        self.cohort(unused, b'unpublished experiment')
        self.point(new)
        built = self.site / 'rec-demo'
        out = self.root / 'upgraded'
        archive.stage(previous, out, previous=previous, recording_demo=built)
        archive.validate_site(out)
        self.assertEqual((out / 'rec-demo/index.html').read_bytes(), (built / 'index.html').read_bytes())
        self.assertEqual(archive.recording_release(out / 'rec-demo')['buildId'], new)
        self.assertEqual((out / f'rec-demo/releases/{old}/app.js').read_bytes(),
                         (previous / f'rec-demo/releases/{old}/app.js').read_bytes())
        self.assertFalse((out / f'rec-demo/releases/{unused}').exists())
        with self.assertRaisesRegex(ValueError, 'rollback'):
            archive.stage(previous, self.root / 'mixed', previous=out, rollback=previous, recording_demo=built)

    def test_rollback_restores_ordinary_files_and_keeps_newer_cohorts(self):
        old = self.sealed()
        restored = self.root / 'old'
        archive.unpack(old, restored, old.name)
        self.write('app.js', b'new app')
        self.cohort('2222222222222222', b'newer')
        self.point('2222222222222222')
        output = self.root / 'rollback'
        archive.stage(self.site, output, previous=self.site, rollback=restored)
        self.assertEqual((output / 'app.js').read_bytes(), b'app.js')
        self.assertIn('1111111111111111', (output / 'rec-demo/release.json').read_text())
        self.assertEqual((output / 'rec-demo/releases/2222222222222222/app.js').read_bytes(), b'newer')

    def test_immutable_collision_fails_including_vendor(self):
        prior = self.root / 'prior'
        shutil.copytree(self.site, prior)
        self.write('vendor/verovio/runtime.js', b'changed')
        with self.assertRaisesRegex(ValueError, 'Immutable'):
            archive.stage(self.site, self.root / 'conflict', prior)

    def test_missing_asset_and_symlink_fail(self):
        (self.site / 'ear-training/flow.js').unlink()
        with self.assertRaisesRegex(ValueError, 'Incomplete'):
            self.sealed()
        self.write('ear-training/flow.js', b'restored')
        (self.site / 'linked').symlink_to('/etc/passwd')
        with self.assertRaisesRegex(ValueError, 'Symlink'):
            self.sealed()

    def test_unsafe_duplicate_unindexed_and_link_zip_members_fail(self):
        for name, mode in [('../escape', 0), ('/absolute', 0), ('safe', stat.S_IFLNK | 0o777)]:
            with self.subTest(name=name):
                source = self.root / ('archive-' + str(mode) + name.replace('/', '_'))
                source.mkdir()
                info = zipfile.ZipInfo(name)
                info.external_attr = mode << 16
                with zipfile.ZipFile(source / 'site.zip', 'w') as package:
                    package.writestr(info, b'x')
                metadata = {'schema': 1, 'release': 'pages-site-1-1', 'source_revision': REV,
                    'kind': 'full', 'archive_sha256': archive.digest((source / 'site.zip').read_bytes()),
                    'files': [self.asset(name, b'x')]}
                (source / 'publication.json').write_text(json.dumps(metadata))
                with self.assertRaises(ValueError):
                    archive.unpack(source, self.root / ('target' + source.name), 'pages-site-1-1')
        source = self.sealed()
        with zipfile.ZipFile(source / 'site.zip', 'a') as package:
            package.writestr('unindexed', b'extra')
        metadata = json.loads((source / 'publication.json').read_text())
        metadata['archive_sha256'] = archive.digest((source / 'site.zip').read_bytes())
        (source / 'publication.json').write_text(json.dumps(metadata))
        with self.assertRaisesRegex(ValueError, 'file set'):
            archive.unpack(source, self.root / 'unindexed', source.name)

    def test_checkpoint_and_bootstrap_fail_closed(self):
        marker = json.dumps({'release': 'pages-site-1-1'}).encode()
        publication.check_live('pages-site-1-1', read=lambda _: marker)
        for response in (None, json.dumps({'release': 'pages-site-2-1'}).encode()):
            with self.assertRaises(ValueError):
                publication.check_live('pages-site-1-1', read=lambda _: response)
        def read(name):
            return None if name == archive.MARKER else (self.site / name).read_bytes()
        publication.check_live('bootstrap', self.site, read)
        with self.assertRaisesRegex(ValueError, 'Bootstrap'):
            publication.check_live('bootstrap', self.site, lambda _: None)

    def test_unrelated_or_missing_archive_and_oversize_fail(self):
        source = self.sealed()
        with self.assertRaises(ValueError):
            archive.unpack(source, self.root / 'wrong', 'pages-site-2-1')
        with self.assertRaises(FileNotFoundError):
            archive.unpack(self.root / 'missing', self.root / 'none', source.name)
        with patch.object(archive, 'LIMIT', 1), self.assertRaises(ValueError):
            archive.seal(self.site, self.root / 'too-large', 'pages-site-3-1', REV)

    def test_cli_publication_guard_cannot_write_from_pr_or_feature_branch(self):
        with patch.dict('os.environ', {'GITHUB_EVENT_NAME': 'pull_request', 'GITHUB_REF': 'refs/heads/main',
            'GITHUB_REPOSITORY': publication.REPO}), patch('sys.argv', ['publication.py', 'archive']), self.assertRaises(SystemExit):
            publication.main()
        with patch.dict('os.environ', {'GITHUB_EVENT_NAME': 'workflow_dispatch', 'GITHUB_REF': 'refs/heads/feature',
            'GITHUB_REPOSITORY': publication.REPO}), patch('sys.argv', ['publication.py', 'archive']), self.assertRaises(SystemExit):
            publication.main()

    def test_member_digest_and_duplicate_names_are_rejected(self):
        source = self.sealed()
        metadata = json.loads((source / 'publication.json').read_text())
        metadata['files'][0]['sha256'] = '0' * 64
        (source / 'publication.json').write_text(json.dumps(metadata))
        with self.assertRaisesRegex(ValueError, 'member checksum'):
            archive.unpack(source, self.root / 'bad-digest', source.name)
        metadata['files'][0]['sha256'] = archive.digest((self.site / metadata['files'][0]['path']).read_bytes())
        metadata['files'].append(dict(metadata['files'][0]))
        (source / 'publication.json').write_text(json.dumps(metadata))
        with self.assertRaisesRegex(ValueError, 'Duplicate'):
            archive.unpack(source, self.root / 'duplicate', source.name)

    def test_staging_excludes_removed_ordinary_pages_and_keeps_source_unchanged(self):
        previous = self.root / 'previous'
        shutil.copytree(self.site, previous)
        (previous / 'removed.html').write_bytes(b'obsolete')
        before = {name: p.read_bytes() for name, p in archive.files(self.site)}
        archive.stage(self.site, self.root / 'new', previous)
        self.assertFalse((self.root / 'new/removed.html').exists())
        self.assertEqual(before, {name: p.read_bytes() for name, p in archive.files(self.site)})

    def test_legacy_recovery_archive_is_valid_without_generated_piano(self):
        (self.site / 'ear-training/flow.js').unlink()
        source = self.root / 'pages-site-1-1-baseline'
        archive.seal(self.site, source, source.name, REV, kind='legacy')
        metadata = archive.unpack(source, self.root / 'legacy', source.name)
        self.assertEqual(metadata['kind'], 'legacy')

    def test_archive_is_uploaded_as_draft_then_published_without_changing_latest(self):
        source = self.sealed()
        with patch.object(publication, 'gh') as gh:
            publication.archive_release(source)
        self.assertEqual(gh.call_count, 2)
        create, edit = [c.args for c in gh.call_args_list]
        self.assertEqual(create[:3], ('release', 'create', source.name))
        self.assertIn('--draft', create)
        self.assertIn('--latest=false', create)
        self.assertIn('--draft=false', edit)
        self.assertIn('--latest=false', edit)

    def test_corrupt_candidate_cannot_create_a_release(self):
        source = self.sealed()
        (source / 'site.zip').write_bytes(b'corrupt')
        with patch.object(publication, 'gh') as gh, self.assertRaises(ValueError):
            publication.archive_release(source)
        gh.assert_not_called()

    def test_missing_post_cutover_marker_cannot_restart_bootstrap(self):
        previous = {'tag_name': 'pages-site-12-1', 'draft': False,
            'published_at': '2026-12-11T09:00:00Z', 'id': 12}
        def read(name):
            return None if name == archive.MARKER else (self.site / name).read_bytes()
        with patch('subprocess.check_output', return_value=json.dumps([[previous]]).encode()):
            with self.assertRaisesRegex(ValueError, 'history'):
                publication.check_live('bootstrap', self.site, read)

    def history(self, *tags):
        return json.dumps([[{'tag_name': tag, 'draft': False,
            'published_at': f'2026-12-11T09:00:{i:02}Z', 'id': i}
            for i, tag in enumerate(tags)]]).encode()

    def test_missing_marker_requires_explicit_newest_cumulative_archive_recovery(self):
        with patch('subprocess.check_output', return_value=self.history('pages-site-10-1', 'pages-site-11-1')):
            publication.check_live('pages-site-11-1', read=lambda _: None, recovery='pages-site-11-1')
            for expected, restore in [('pages-site-10-1', 'pages-site-10-1'),
                ('pages-site-11-1', ''), ('pages-site-11-1', 'pages-site-10-1')]:
                with self.assertRaisesRegex(ValueError, 'missing'):
                    publication.check_live(expected, read=lambda _: None, recovery=restore)

    def test_incomplete_upload_or_baseline_only_can_retry_first_bootstrap(self):
        history = [[{'tag_name': 'pages-site-10-1-baseline', 'draft': False,
            'published_at': '2026-12-11T09:00:00Z', 'id': 1},
            {'tag_name': 'pages-site-10-1', 'draft': True, 'published_at': None, 'id': 2}]]
        def read(name):
            return None if name == archive.MARKER else (self.site / name).read_bytes()
        with patch('subprocess.check_output', return_value=json.dumps(history).encode()):
            publication.check_live('bootstrap', self.site, read)

    def test_history_read_failure_cannot_authorize_bootstrap(self):
        with patch('subprocess.check_output', side_effect=RuntimeError('API unavailable')):
            with self.assertRaisesRegex(RuntimeError, 'API unavailable'):
                publication.check_live('bootstrap', self.site, lambda _: None)
