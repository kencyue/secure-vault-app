"""Fetch a pinned, integrity-checked browser dependency into a generated file."""
import base64,hashlib,io,tarfile,urllib.request
from pathlib import Path
URL='https://registry.npmjs.org/hash-wasm/-/hash-wasm-4.12.0.tgz'
INTEGRITY='+/2B2rYLb48I/evdOIhP+K/DD2ca2fgBjp6O+GBEnCDk2e4rpeXIK8GvIyRPjTezgmWn9gmKwkQjjx6BtqDHVQ=='
with urllib.request.urlopen(URL,timeout=30) as r: raw=r.read(20*1024*1024)
if base64.b64encode(hashlib.sha512(raw).digest()).decode()!=INTEGRITY:raise SystemExit('Integrity mismatch')
with tarfile.open(fileobj=io.BytesIO(raw),mode='r:gz') as t:
    for source,target in [('package/dist/argon2.umd.min.js','argon2.umd.min.js'),('package/LICENSE','hash-wasm.LICENSE')]:
        (Path(__file__).parent/'web'/target).write_bytes(t.extractfile(source).read())
