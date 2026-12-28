"""Verify an exported source ZIP and a full main-branch Git bundle in disposable directories."""
import hashlib
from pathlib import Path
import re
import subprocess
import sys
from tempfile import TemporaryDirectory
from zipfile import ZipFile

source, bundle = [Path(x).resolve() for x in sys.argv[1:]]
def call(directory, *args):
    return subprocess.check_output(args, cwd=directory)
def digest(data):
    return hashlib.sha256(data).hexdigest()
def check(condition, description):
    if not condition:
        raise RuntimeError(description)
    print('PASS', description, flush=True)

with TemporaryDirectory() as folder:
    root = Path(folder)
    with ZipFile(source) as z:
        check(z.testzip() is None, 'ZIP CRC')
        check(all(re.fullmatch(r'relay/[a-zA-Z0-9._/-]*', n) and '..' not in Path(n).parts
                  for n in z.namelist()) and len(set(z.namelist()))==len(z.namelist()), 'safe unique paths')
        z.extractall(root)
    extracted = root/'relay'
    call(root,'git','init','-q','--bare','verify.git')
    call(root/'verify.git','git','bundle','verify',str(bundle))
    call(root,'git','clone','-q',str(bundle),'check')
    repo=root/'check'
    def git(*args):
        return call(repo,'git',*args)
    check(not git('fsck','--full','--strict'), 'complete bundle and strict object integrity')
    refs = git('bundle','list-heads',str(bundle)).decode().splitlines()
    head = git('rev-parse','HEAD').decode().strip()
    print('HEAD',head)
    check(set(refs)=={head+' HEAD',head+' refs/heads/main'}, 'only main and HEAD, same tip')
    paths = set(git('ls-files').decode().splitlines())
    actual = {x.relative_to(extracted).as_posix() for x in extracted.rglob('*') if x.is_file()}
    check(paths==actual and all((repo/p).read_bytes()==(extracted/p).read_bytes() for p in paths),
          f'ZIP matches all {len(paths)} tracked files byte for byte')
    commits=git('rev-list','HEAD').splitlines()
    check(all(set(git('ls-tree','-r','--name-only',c).decode().splitlines())<=paths for c in commits),
          f'historical path review across {len(commits)} commits')
    blobs=set()
    for c in commits:
        for record in git('ls-tree','-r',c).splitlines():
            mode,kind,oid=record.split(b'\t')[0].split()
            if mode!=b'100644' or kind!=b'blob':
                raise RuntimeError('unexpected file type')
            blobs.add(oid)
    indicators=re.compile(rb'-----BEGIN [A-Z ]{0,30}PRIVATE KEY|AKIA[0-9A-Z]{16}|gh[pors]_[A-Za-z0-9]{30,}|sk-[A-Za-z0-9_-]{32,}|[\w.+-]+@[\w.-]+\.[a-z]{2,}')
    check(not any(indicators.search(git('cat-file','blob',b)) for b in blobs),
          f'common credential and email pattern scan across {len(blobs)} historical blobs')
    check(digest((extracted/'data/turbine.csv').read_bytes())=='81529b58248fbb52e97907e18adfdb8248981999643a371be1b8fa71cc79d03d','pinned sensor CSV')
    for tree in [extracted,repo]:
        call(tree,sys.executable,'tools/build.py')
        tests=sorted(str(p) for p in (tree/'tests').glob('*.mjs'))
        print(call(tree,'node','--test',*tests).decode())
        check(call(tree,'node','tools/benchmark.mjs')==(tree/'evidence/benchmark.json').read_bytes(),
              tree.name+' deterministic report')
    app=(extracted/'dist/Relay.html').read_bytes()
    check(app==(repo/'dist/Relay.html').read_bytes(),'identical standalone app builds')
    print(call(extracted,sys.executable,'tests/browser.py').decode())
    for f in [source,bundle,extracted/'dist/Relay.html']:
        print(digest(f.read_bytes()),f.name,f.stat().st_size)
