"""Rebuild the bundled CSV from the UCI source archive using the standard library."""
import hashlib, pathlib, sys, zipfile

source = pathlib.Path(sys.argv[1])
assert hashlib.sha256(source.read_bytes()).hexdigest() == '55fdb1acc25f05bd9c77aac285c424e9154ffb0dbf1bbadb56b69a1142231295'
lines = ['sample,AT,AP,AH,AFDP,GTEP,TIT,TAT,TEY,CDP,CO,NOX']
with zipfile.ZipFile(source) as archive:
    for year in range(2011, 2016):
        header, *rows = archive.read(f'gt_{year}.csv').decode('ascii').splitlines()
        assert 'sample,' + header == lines[0]
        lines.extend(f'{year}{i:04d},{row}' for i,row in enumerate(rows, 1))
        print(year, len(rows), len(lines)-1)
assert len(lines) == 36734
pathlib.Path('data/turbine.csv').write_bytes(('\n'.join(lines)+'\n').encode())
