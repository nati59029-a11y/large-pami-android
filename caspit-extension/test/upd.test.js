// עדכון אוטומטי (0.1.7): ההחלטה מתי לרענן, ניקוי upd.json, וקבצי הסקריפט ב-Windows (בדיקה סטטית – PowerShell לא רץ כאן)
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const UP = require('../src/lib/upd.js');

const ok = (ver) => ({ at: 1, ok: true, ver, err: '', fails: 0 });
test('wantReload: רק גרסה חדשה בדיסק שהסקריפט סיים להעתיק, לא בזמן ריצה, ולא שוב תוך שעה', () => {
  const base = { cur: '0.1.7', disk: '0.1.8', upd: ok('0.1.8'), busy: false, last: null, now: 10e6 };
  assert.equal(UP.wantReload(base), true);
  assert.equal(UP.wantReload({ ...base, busy: true }), false, 'ריצה באמצע');
  assert.equal(UP.wantReload({ ...base, disk: '0.1.7' }), false, 'אותה גרסה');
  assert.equal(UP.wantReload({ ...base, disk: '0.1.6' }), false, 'גרסה ישנה יותר בדיסק');
  assert.equal(UP.wantReload({ ...base, upd: ok('0.1.7') }), false, 'הסקריפט עוד לא סיים (upd.json מהגרסה הקודמת)');
  assert.equal(UP.wantReload({ ...base, upd: { ...ok('0.1.8'), ok: false } }), false, 'הסקריפט נכשל');
  assert.equal(UP.wantReload({ ...base, upd: null }), false, 'אין upd.json');
  // הסקריפט באמצע העתקה של גרסה נוספת (upd.json "copying", ver ריק) בזמן שגרסה קודמת שהותקנה עוד לא נטענה → לא מרעננים
  assert.equal(UP.wantReload({ ...base, upd: { at: 2, ok: false, ver: '', err: 'copying', fails: 0 } }), false, 'באמצע העתקה');
  assert.equal(UP.wantReload({ ...base, disk: 'x' }), false);
  assert.equal(UP.wantReload({ ...base, last: { to: '0.1.8', at: 10e6 - 60e3 } }), false, 'כבר ניסינו לפני דקה');
  assert.equal(UP.wantReload({ ...base, last: { to: '0.1.8', at: 10e6 - 2 * 3600e3 } }), true, 'אחרי שעה – שוב');
  assert.equal(UP.wantReload({ ...base, last: { to: '0.1.9', at: 10e6 } }), true, 'גרסה אחרת');
  assert.equal(UP.cmpVer('0.1.10', '0.1.9') > 0, true);
});

test('cleanUpd: שדות לא תקינים נזרקים, שגיאה מסוננת וקצרה', () => {
  assert.equal(UP.cleanUpd(null), null);
  assert.equal(UP.cleanUpd([]), null);
  assert.equal(UP.cleanUpd({ at: 'x', ok: true }), null);
  assert.equal(UP.cleanUpd({ at: 5, ok: 'yes' }), null);
  assert.deepEqual(UP.cleanUpd({ at: 5.4, ok: false, ver: '1.2', err: 'bad <b>"hash"</b>' + 'x'.repeat(200), fails: -3, extra: 1 }),
    { at: 5, ok: false, ver: '', err: ('bad bhash/b' + 'x'.repeat(200)).slice(0, 120), fails: 0 });
  assert.equal(UP.cleanUpd({ at: 1, ok: true, ver: '0.1.7', fails: 5000 }).fails, 999);
});

test('קבצי העדכון ב-Windows: נכללים בבנייה, מצביעים רק על המאגר הזה, ובודקים hash ומזהה תוסף', () => {
  const src = path.join(__dirname, '..', 'src');
  const up = fs.readFileSync(path.join(src, 'updater', 'caspit-update.ps1'), 'utf8');
  assert.ok(!/[^\x00-\x7f]/.test(up), 'caspit-update.ps1 – ASCII בלבד (Windows PowerShell 5.1 בלי BOM)');
  for (const x of ['Get-FileHash', "-ne $want", '[string]$nm.key -ne [string]$cur.key', '/XF manifest.json upd.json', 'Copy-Item -LiteralPath (Join-Path $x \'manifest.json\')', 'caspit-ext-v', "Write-Upd $false"]) assert.ok(up.includes(x), x);
  assert.ok(up.indexOf('robocopy') < up.indexOf("Copy-Item -LiteralPath (Join-Path $x 'manifest.json')"), 'manifest.json אחרון');
  // בודק עצמאי סבב 1: לעולם לא מוחקים בתיקייה (בלי /MIR), לא עוקבים אחרי קיצורי תיקיות, מסרבים לתיקייה כללית; "מעתיק" לפני ההעתקה
  const code = up.split('\n').map((l) => l.replace(/#.*$/, '')).join('\n'); // בלי הערות
  assert.ok(!/\/MIR|\/PURGE|Remove-Item[^\n]*\$Target/i.test(code), 'בלי מחיקה בתיקיית התוסף');
  assert.ok(up.includes(' /XJ ') && up.includes("throw 'unsafe-folder'") && up.includes("GetFolderPath('MyDocuments')"));
  const cp = up.indexOf("Write-Upd $false '' 'copying' $true");
  assert.ok(cp > 0 && cp < up.indexOf('$null = robocopy'), 'upd.json "copying" לפני ההעתקה');
  assert.ok(up.lastIndexOf('Write-Upd $true $verS') > up.indexOf('Copy-Item -LiteralPath (Join-Path $x'), 'upd.json אחרי ההעתקה');
  const urls = up.match(/https:\/\/[^\s'"]+/g);
  assert.ok(urls.every((u) => /^https:\/\/(api\.)?github\.com\/(repos\/)?nati59029-a11y\/large-pami-android\//.test(u) || u.startsWith('https://api.github.com/repos/$Repo') || u.startsWith('https://github.com/$Repo/releases/download/') || u.startsWith('https://github\\.com/')), urls.join(' '));
  assert.ok(!/Invoke-Expression|iex\s|DownloadString|Start-Process/.test(up), 'בלי הרצת קוד שהורד');
  const ins = fs.readFileSync(path.join(src, 'updater', 'install.ps1'));
  assert.deepEqual([...ins.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'install.ps1 – UTF-8 עם BOM (הודעות בעברית)');
  const it = ins.toString('utf8');
  assert.ok(it.includes('$deny -contains $full'), 'ההתקנה מסרבת לתיקייה כללית');
  for (const x of ['-RunLevel Limited', '-StartWhenAvailable', "'02:30'", 'caspit-update.ps1', 'LargePami Caspit Update', '-MultipleInstances IgnoreNew']) assert.ok(it.includes(x), x);
  // 0.1.10: בדיקה כל 10 דקות לאורך היום (בנוסף ל-02:30 ולכניסה); הרצה חוזרת של ההתקנה מעדכנת את המשימה (-Force)
  assert.ok(it.includes('-RepetitionInterval (New-TimeSpan -Minutes 10)') && it.includes('-RepetitionDuration (New-TimeSpan -Days 1)') && it.includes('-Trigger @($t1, $t2, $t3)') && it.includes('-Force'), 'כל 10 דקות');
  assert.ok(it.includes('\r\n'), 'install.ps1 – שורות CRLF כמו קודם');
  const cmd = fs.readFileSync(path.join(src, 'install-auto-update.cmd'), 'utf8');
  assert.ok(!/[^\x00-\x7f]/.test(cmd) && cmd.includes('%~dp0updater\\install.ps1') && cmd.includes('\r\n'));
});

test('0.1.34: מקור ראשי latest.json (לא ה-API), גיבוי API עם ETag והפסקה אחרי 403/429, ושגיאה שאומרת איזה מקור נכשל', () => {
  const src = path.join(__dirname, '..', 'src');
  const up = fs.readFileSync(path.join(src, 'updater', 'caspit-update.ps1'), 'utf8');
  const code = up.split('\n').map((l) => l.replace(/#.*$/, '')).join('\n');
  assert.ok(code.includes('$LatestUrl = "https://github.com/$Repo/releases/download/caspit-ext-latest/latest.json"'), 'כתובת latest.json');
  // הסדר: קודם latest.json, ה-API רק אם הוא נכשל; השגיאה משלבת את שני המקורות
  const main = code.slice(code.indexOf("throw 'bad-local-version'"));
  assert.ok(main.indexOf('Get-FromLatest') > 0 && main.indexOf('Get-FromLatest') < main.indexOf('Get-FromApi'), 'latest לפני API');
  assert.ok(main.includes('if ($null -eq $found) {') && main.includes("throw ($lerr + ' ' + [string]$_.Exception.Message)"), 'API רק כגיבוי, השגיאה של שניהם');
  assert.ok(code.includes("throw ('latest-' + (Get-Code $_))") && code.includes("throw 'latest-bad'") && code.includes("throw ('api-' + $c)") && code.includes("throw 'api-wait'"), 'קודי שגיאה לפי מקור');
  // latest.json: tag ו-asset חייבים להתאים לגרסה; הכתובת נבנית מהגרסה (לא נלקחת מהקובץ); sha256 של 64 תווים hex
  assert.ok(code.includes("[string]$j.tag -ne ('caspit-ext-v' + $s)") && code.includes("[string]$j.asset -ne ('caspit-extension-' + $s + '.zip')"));
  assert.ok(code.includes('"https://github.com/$Repo/releases/download/caspit-ext-v$s/caspit-extension-$s.zip"'));
  assert.ok(code.includes("$sha -notmatch '^[0-9a-f]{64}$'") && code.includes('$url -notmatch $UrlRe'), 'New-Found בודק hash וכתובת');
  // גם אחרי שנמצאה גרסה – אותן בדיקות כמו קודם: כתובת מהמאגר, hash, מפתח התוסף וגרסה
  assert.ok(main.includes("if ($url -notmatch $UrlRe) { throw 'bad-url' }") && main.indexOf('$url -notmatch $UrlRe') < main.indexOf('Invoke-WebRequest -Uri $url'));
  assert.ok(main.includes('$want = $found.Sha') && main.includes("-ne $want) { throw 'bad-hash' }"));
  // גיבוי API: If-None-Match, 304 משתמש במטמון (שעובר שוב את New-Found), 403/429 → הפסקה של שעה בקובץ upd-api.json
  assert.ok(code.includes("$h['If-None-Match'] = $pe") && code.includes("if ($c -eq '304' -and $useTag) {") && code.includes("try { $found = New-Found $ps $psha $purl } catch { throw 'api-cache-bad' }"));
  assert.ok(code.includes("if ($c -eq '403' -or $c -eq '429') { $u = $now + 3600000 }") && code.includes('try { Write-ApiState $u $now $pe') && code.includes('$until -gt $now -and $until -le ($now + 3600000)'));
  // כל בקשה ל-API (הצלחה, 304, שגיאה) רושמת את זמן הבדיקה chk
  assert.equal((code.match(/Write-ApiState \S+ \$now /g) || []).length, 3, 'chk בכל כתיבה');
  assert.ok(code.includes("$ApiFile = Join-Path $Target 'upd-api.json'") && code.includes("[string]$asset.digest -notmatch '^sha256:([0-9a-f]{64})$'"));
  // קובץ המטמון לא נדרס ולא נמחק בהעתקה; ה-API נקרא רק בתוך Get-FromApi
  assert.ok(code.includes('/XF manifest.json upd.json upd.json.tmp upd-api.json upd-api.json.tmp'));
  assert.equal((code.match(/api\.github\.com/g) || []).length, 1, 'כתובת API אחת');
  assert.ok(!code.includes('Invoke-RestMethod'), 'בלי Invoke-RestMethod (התוכן של latest.json הוא octet-stream)');
  // שגיאות כמו "latest-404 api-403" עוברות את הניקוי של upd.json בתוסף ובסקריפט
  assert.equal(UP.cleanUpd({ at: 1, ok: false, ver: '0.1.32', err: 'latest-404 api-403', fails: 2 }).err, 'latest-404 api-403');
  assert.ok(up.includes("-replace '[^\\w .:/()-]', ''"));
});

test('0.1.34: תהליך ה-release מעדכן את המצביע caspit-ext-latest רק מ-main, בלי לגעת ב-latest של האפליקציה', () => {
  const y = fs.readFileSync(path.join(__dirname, '..', '..', '.github', 'workflows', 'caspit-ext.yml'), 'utf8');
  const rel = y.slice(y.indexOf('\n  release:'));
  assert.ok(rel.includes("github.ref == 'refs/heads/main'") && rel.includes("needs.test-build.outputs.backend == 'prod'"), 'רק main ורק prod');
  const ptr = rel.slice(rel.indexOf('- name: Pointer caspit-ext-latest'));
  assert.ok(ptr.length > 100 && !/\n {4}\w+:/.test(ptr.split('\n').slice(1).join('\n')), 'שלב בתוך משימת release (לא משימה נפרדת)');
  assert.ok(ptr.includes('PTR="caspit-ext-latest"') && ptr.includes('gh release download "$TAG" -p "$ASSET" -O pub.zip') && ptr.includes('sha256sum pub.zip'), 'hash מה-zip שפורסם');
  assert.ok(ptr.includes('sort -V') && ptr.includes('--latest=false') && ptr.includes('gh release upload "$PTR" latest.json --clobber'));
  assert.ok(!/release (create|upload|edit|delete) "?latest\b/.test(y) && !/--clobber[^\n]*\blatest\b(?!\.json)/.test(y), 'לא נוגע ב-release latest של האפליקציה');
  assert.ok(ptr.includes('version:v,tag:t,asset:a,sha256:s'), 'מבנה latest.json');
});

test('0.1.34 תיקון בודק 1: מצביע שלא עודכן לא תוקע – כש-latest.json אומר "אין חדש", שואלים גם את ה-API, לכל היותר פעם ב-6 שעות, ושגיאה שם לא מכשילה', () => {
  const up = fs.readFileSync(path.join(__dirname, '..', 'src', 'updater', 'caspit-update.ps1'), 'utf8');
  const code = up.split('\n').map((l) => l.replace(/#.*$/, '')).join('\n');
  const main = code.slice(code.indexOf("throw 'bad-local-version'"));
  const el = main.slice(main.indexOf('} elseif ($found.V -le $curV) {'));
  assert.ok(el.length > 0 && main.indexOf('} elseif ($found.V -le $curV) {') > 0, 'ענף "אין חדש" אחרי latest.json');
  const blk = el.slice(0, el.indexOf('$bestV = $found.V'));
  assert.ok(blk.includes('$chk = [int64]$st.chk') && blk.includes('if ($chk -gt $now -or $chk -le ($now - 21600000)) {'), 'פעם ב-6 שעות');
  assert.ok(blk.includes('try { $af = Get-FromApi; if ($af.V -gt $found.V) { $found = $af } } catch { }'), 'שגיאת API מתעלמת; רק גרסה גבוהה יותר מחליפה');
  assert.ok(!/throw|Write-Upd/.test(blk), 'הענף לא מכשיל ולא כותב upd.json');
  // ההפסקה של 403/429 נשמרת: Get-FromApi זורק api-wait לפני בקשה, והגרסה מה-API עוברת את כל הבדיקות שאחרי (hash, מפתח, גרסה)
  const fa = code.slice(code.indexOf('function Get-FromApi'), code.indexOf('function Get-FromApi') + 2000);
  assert.ok(fa.indexOf("throw 'api-wait'") > 0 && fa.indexOf("throw 'api-wait'") < fa.indexOf('Invoke-WebRequest'));
  assert.ok(main.indexOf('$bestV = $found.V') > main.indexOf('} elseif') && main.indexOf("throw 'bad-hash'") > main.indexOf('} elseif') && main.indexOf("throw 'bad-manifest'") > main.indexOf('} elseif'));
});

test('0.1.34 תיקון בודק 2: בדיקת ההורדה במצביע נכשלת סגור', () => {
  const y = fs.readFileSync(path.join(__dirname, '..', '..', '.github', 'workflows', 'caspit-ext.yml'), 'utf8');
  const ptr = y.slice(y.indexOf('- name: Pointer caspit-ext-latest'));
  assert.ok(ptr.includes('VER: ${{ needs.test-build.outputs.ver }}') && !ptr.includes('VER="${{'), 'VER דרך env');
  assert.ok(!ptr.includes('2>/dev/null') && !ptr.includes('|| true'), 'בלי השתקת שגיאות');
  assert.ok(ptr.includes('gh release download "$PTR" -p latest.json -O old.json || {') && /old\.json \|\| \{[^}]*exit 1; \}/.test(ptr), 'הורדה שנכשלה → exit 1');
  assert.ok(/node -p [^\n]*\) \|\| \{[^}]*exit 1; \}/.test(ptr), 'JSON פגום → exit 1');
  assert.ok(/echo "\$OLD" \| grep -Eq '\^\[0-9\]\{1,4\}[^\n]*\|\| \{[^}]*exit 1; \}/.test(ptr), 'OLD ריק / לא x.y.z → exit 1');
  assert.ok(ptr.includes('elif [[ "$ASSETS" == *"(HTTP 404)"* ]]; then') && /else\n\s*echo "::error::cannot check \$PTR[^\n]*exit 1/.test(ptr), 'רק 404 מפורש יוצר; כל שגיאה אחרת → exit 1');
  assert.ok(ptr.indexOf('gh release create "$PTR"') > ptr.indexOf('(HTTP 404)'), 'יצירה רק בענף ה-404');
});
