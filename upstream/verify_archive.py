import argparse
import hashlib
import json
from pathlib import Path
from zipfile import ZipFile


COMMIT = '49a84bdeaebdfc0f36c00f252eb638f516a48432'


def digest_stream(stream, sha):
    while chunk := stream.read(1024 * 1024):
        sha.update(chunk)
    return sha.hexdigest()


def verify(archive, git_tree):
    tree = json.loads(git_tree.read_text(encoding='utf-8'))
    assert tree['sha'] == COMMIT and not tree['truncated']
    expected = {entry['path']: entry for entry in tree['tree']}
    seen = set()
    verified_modes = 0
    root = f'jan-{COMMIT}/'

    with ZipFile(archive) as source:
        assert source.comment == COMMIT.encode(), 'Unexpected Git archive commit'
        for member in source.infolist():
            assert member.filename.startswith(root), member.filename
            name = member.filename[len(root):].rstrip('/')
            if not name:
                assert member.is_dir()
                continue
            assert name not in seen, name
            seen.add(name)
            entry = expected[name]
            if entry['type'] == 'tree':
                assert member.is_dir(), name
                continue
            assert not member.is_dir() and entry['type'] == 'blob', name
            assert entry['size'] == member.file_size, name
            mode = (member.external_attr >> 16) & 0o177777
            if mode:
                assert mode == int(entry['mode'], 8), (name, oct(mode), entry['mode'])
                verified_modes += 1
            sha = hashlib.sha1(f'blob {member.file_size}\0'.encode())
            with source.open(member) as stream:
                assert digest_stream(stream, sha) == entry['sha'], name

    assert expected.keys() == seen, sorted(expected.keys() - seen)
    with archive.open('rb') as stream:
        sha256 = digest_stream(stream, hashlib.sha256())
    return {
        'commit': COMMIT,
        'archive': archive.name,
        'bytes': archive.stat().st_size,
        'archiveSha256': sha256,
        'githubTree': f'https://api.github.com/repos/janhq/jan/git/trees/{COMMIT}?recursive=1',
        'gitTreeSha': tree['sha'],
        'verifiedBlobs': sum(e['type'] == 'blob' for e in expected.values()),
        'verifiedTrees': sum(e['type'] == 'tree' for e in expected.values()),
        'verifiedZipModes': verified_modes,
        'symlinksInGitTree': [e['path'] for e in expected.values() if e['mode'] == '120000'],
    }


if __name__ == '__main__':
    directory = Path(__file__).resolve().parent
    parser = argparse.ArgumentParser()
    parser.add_argument('archive', nargs='?', type=Path, default=directory / f'jan-{COMMIT}-mirror.zip')
    arguments = parser.parse_args()
    print(json.dumps(verify(arguments.archive, directory / 'official-tree-49a84bd.json'), indent=2))
