'use strict';
// 0.1.39: גשר למסוף – קבצי ההתקנה (בלי הרצה ב-Windows): מבנה, קידוד, ושלא נוגעים בשום דבר של כספית
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const src = path.join(__dirname, '..', 'src');

test('install-pinpad-bridge: cmd ASCII + CRLF, ps1 UTF-8 עם BOM, רישום HKCU בלבד לתוסף שלנו, קריאה בלבד מהרישום של כספית', () => {
  const cmd = fs.readFileSync(path.join(src, 'install-pinpad-bridge.cmd'), 'utf8');
  assert.ok(!/[^\x00-\x7f]/.test(cmd) && cmd.includes('%~dp0pinpad\\install.ps1') && cmd.includes('\r\n') && cmd.includes('-Remove'));
  const raw = fs.readFileSync(path.join(src, 'pinpad', 'install.ps1'));
  assert.deepEqual([...raw.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  const ps = raw.toString('utf8');
  assert.ok(ps.includes('\r\n'));
  assert.ok(ps.includes("'com.largepami.pinpad'") && ps.includes("'mianlmahikfdnffiipdfpojnfjhcipbp'"));
  assert.ok(ps.includes("'HKCU:\\Software\\Google\\Chrome\\NativeMessagingHosts\\' + $name"));
  // כל כתיבה / מחיקה – רק לרישום ולתיקייה שלנו
  for (const line of ps.split('\r\n').filter((l) => /Set-Item|New-Item|Remove-Item|WriteAllText/.test(l))) assert.ok(/\$reg|\$dir|\$json/.test(line), line);
  assert.ok(!/valu[^\r\n]*(Set-Item|Remove-Item|New-Item)/.test(ps));
  const m = JSON.parse(fs.readFileSync(path.join(src, 'manifest.json'), 'utf8'));
  assert.ok(m.permissions.includes('nativeMessaging'));
  assert.ok(!m.optional_permissions && !m.externally_connectable);
});
