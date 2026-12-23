#!/usr/bin/env python3
# אורז את קובצי תוכנת ההדפסה (tools/edb-helper) לקובץ אחד שהאפליקציה מגישה: app-source/www/pc/edb-helper.json
# ממנו: כפתור "התקנה במחשב" (setup.bat), ההתקנה עצמה, והעדכון האוטומטי של העוזר (POST /update). --check: רק בודק שהקובץ מעודכן.
import base64, hashlib, json, pathlib, re, sys
root = pathlib.Path(__file__).resolve().parent.parent; src = root / 'tools/edb-helper'; out = root / 'app-source/www/pc/edb-helper.json'
NAMES = ['edb-helper.ps1', 'edb-helper.bat', 'edb-helper-stop.bat', 'edb-helper-setup.bat', 'edb-helper-test.bat', 'edb-helper-reset.ps1', 'edb-helper-reset-install.bat']
crlf = lambda b: b.replace(b'\r\n', b'\n').replace(b'\n', b'\r\n')
v = int(re.search(rb'^\$HelperVer = (\d+)', (src / 'edb-helper.ps1').read_bytes(), re.M).group(1))
files = []
for n in NAMES:
    b = crlf((src / n).read_bytes()); assert max(b) < 128, n + ': ASCII only'
    files.append({'name': n, 'sha256': hashlib.sha256(b).hexdigest(), 'b64': base64.b64encode(b).decode()})
setup = crlf((src / 'setup.bat').read_bytes()); assert max(setup) < 128
t = json.dumps({'v': v, 'files': files, 'setup': base64.b64encode(setup).decode()}, separators=(',', ':')) + '\n'
if '--check' in sys.argv:
    ok = out.exists() and out.read_text() == t; print('OK' if ok else 'pc/edb-helper.json לא מעודכן – להריץ scripts/build-pc-helper.py'); sys.exit(0 if ok else 1)
out.parent.mkdir(exist_ok=True); out.write_text(t); print('v', v, len(t), 'bytes')
