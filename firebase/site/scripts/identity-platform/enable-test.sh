#!/usr/bin/env bash
# שלב 2.8 (טיוטה – לא הורץ): הפעלת Identity Platform ואימות דו-שלבי TOTP בפרויקט הבדיקה בלבד (largpeami-test-f4691).
# ההפעלה בפועל – רק בשלב 2.12, ורק באישור. דרך GitHub: .github/workflows/identity-platform-test.yml (הפעלה ידנית בלבד).
#
# מה הסקריפט עושה (עם --apply בלבד; בלי --apply רק קורא את ההגדרות ומדפיס מה היה נעשה):
#   1. שומר את ההגדרות הנוכחיות (config-before.json) – כדי שיהיה אפשר לראות מה השתנה.
#   2. משדרג ל-Identity Platform (identityPlatform:initializeAuth). שירות בתשלום קטן; לפי התיעוד אין דרך "לחזור" לגרסה הקודמת (לא מאומת).
#   3. מפעיל אימות דו-שלבי מסוג TOTP בלבד (mfa.providerConfigs[].totpProviderConfig). בלי SMS: לא מוסיפים PHONE_SMS.
#   4. סוגר ברירות מחדל שלא צריך (לא מאומת – שמות השדות לפי התיעוד, לבדוק בהרצה הראשונה):
#      - הרשמה עצמית מהדפדפן או מהטלפון (client.permissions.disabledUserSignup = true). כל החשבונות נפתחים בשרת
#        (createUser ב-checkout.js וב-catalogApi.js), ולכן אף מסך לא צריך הרשמה עצמית.
#      - מחיקה עצמית של חשבון (client.permissions.disabledUserDeletion = true).
#      - הגנה מגילוי כתובות מייל (emailPrivacyConfig.enableImprovedEmailPrivacy = true).
#   5. קורא שוב ומדפיס סיכום (בלי מפתחות ובלי סודות).
# מה הוא לא עושה: לא מסמן mfaRequired לאף עובד, לא נוגע ב-largpeami, ולא משנה משתמשים.
set -euo pipefail
TEST_PROJECT='largpeami-test-f4691'
PROJECT=''; CONFIRM=''; APPLY=0; OUT="${RUNNER_TEMP:-${TMPDIR:-/tmp}}/identity-platform"
while [ $# -gt 0 ]; do
  case "$1" in
    --project) PROJECT="$2"; shift 2 ;;
    --confirm) CONFIRM="$2"; shift 2 ;;
    --apply) APPLY=1; shift ;;
    *) echo "פרמטר לא מוכר: $1" >&2; exit 2 ;;
  esac
done
# שמירות: רק פרויקט הבדיקה, ורק עם אישור מפורש בשם המלא
if [ "$PROJECT" != "$TEST_PROJECT" ]; then echo "נעצר: מותר רק --project $TEST_PROJECT (קיבלתי: '$PROJECT')" >&2; exit 1; fi
if printf '%s' "$PROJECT" | grep -qiE '^largpeami$'; then echo "נעצר: הפרויקט האמיתי" >&2; exit 1; fi
if [ "$APPLY" = 1 ] && [ "$CONFIRM" != "$TEST_PROJECT" ]; then echo "נעצר: עם --apply חובה --confirm $TEST_PROJECT" >&2; exit 1; fi
for v in GOOGLE_CLOUD_PROJECT GCLOUD_PROJECT CLOUDSDK_CORE_PROJECT; do
  val="${!v:-}"; if [ -n "$val" ] && [ "$val" != "$TEST_PROJECT" ]; then echo "נעצר: $v מצביע על '$val'" >&2; exit 1; fi
done
command -v gcloud >/dev/null || { echo "חסר gcloud" >&2; exit 1; }
TOKEN="$(gcloud auth print-access-token)"
API="https://identitytoolkit.googleapis.com"
H=(-H "Authorization: Bearer $TOKEN" -H "x-goog-user-project: $PROJECT" -H "Content-Type: application/json")
mkdir -p "$OUT"
req() { # method url [body] -> מדפיס את התשובה; נכשל על HTTP שאינו 2xx
  local m="$1" u="$2" b="${3:-}" code
  if [ -n "$b" ]; then code=$(curl -sS -o "$OUT/last.json" -w '%{http_code}' -X "$m" "${H[@]}" --data "$b" "$u")
  else code=$(curl -sS -o "$OUT/last.json" -w '%{http_code}' -X "$m" "${H[@]}" "$u"); fi
  if [ "${code:0:1}" != 2 ]; then echo "שגיאה $code ב-$m $u:" >&2; cat "$OUT/last.json" >&2; return 1; fi
  cat "$OUT/last.json"
}
summary() { python3 -c 'import json,sys; c=json.load(open(sys.argv[1])); p=(c.get("client") or {}).get("permissions") or {}; m=c.get("mfa") or {}
print("mfa.state:", m.get("state")); print("mfa.enabledProviders:", m.get("enabledProviders")); print("mfa.providerConfigs:", json.dumps(m.get("providerConfigs")))
print("disabledUserSignup:", p.get("disabledUserSignup")); print("disabledUserDeletion:", p.get("disabledUserDeletion"))
print("enableImprovedEmailPrivacy:", (c.get("emailPrivacyConfig") or {}).get("enableImprovedEmailPrivacy")); print("signIn.email:", json.dumps((c.get("signIn") or {}).get("email")))
print("signIn.anonymous:", json.dumps((c.get("signIn") or {}).get("anonymous"))); print("subtype:", c.get("subtype"))' "$1"; }

echo "== ההגדרות עכשיו ($PROJECT)"
req GET "$API/admin/v2/projects/$PROJECT/config" > "$OUT/config-before.json" || { echo "לא הצלחתי לקרוא את ההגדרות (הרשאה? Identity Toolkit API כבוי?) – לחזרת המשתמש, לא עוקפים." >&2; exit 1; }
summary "$OUT/config-before.json"
MFA='{"mfa":{"state":"ENABLED","providerConfigs":[{"state":"ENABLED","totpProviderConfig":{"adjacentIntervals":5}}]}}'
PERM='{"client":{"permissions":{"disabledUserSignup":true,"disabledUserDeletion":true}},"emailPrivacyConfig":{"enableImprovedEmailPrivacy":true}}'
if [ "$APPLY" != 1 ]; then
  echo "== מצב בדיקה (בלי --apply): לא שיניתי כלום. עם --apply היה נשלח:"
  echo "POST $API/v2/projects/$PROJECT/identityPlatform:initializeAuth"
  echo "PATCH $API/admin/v2/projects/$PROJECT/config?updateMask=mfa  $MFA"
  echo "PATCH $API/admin/v2/projects/$PROJECT/config?updateMask=client.permissions.disabledUserSignup,client.permissions.disabledUserDeletion,emailPrivacyConfig.enableImprovedEmailPrivacy  $PERM"
  exit 0
fi
echo "== 1. שדרוג ל-Identity Platform"
if ! req POST "$API/v2/projects/$PROJECT/identityPlatform:initializeAuth" '{}' >/dev/null; then
  echo "השדרוג נכשל. אם כתוב שהפרויקט כבר משודרג – ממשיכים; אחרת עוצרים (לחזרת המשתמש)." >&2
  grep -qiE 'already|ALREADY' "$OUT/last.json" || exit 1
fi
echo "== 2. TOTP בלבד"
req PATCH "$API/admin/v2/projects/$PROJECT/config?updateMask=mfa" "$MFA" >/dev/null
echo "== 3. סגירת הרשמה עצמית, מחיקה עצמית, וגילוי מיילים"
req PATCH "$API/admin/v2/projects/$PROJECT/config?updateMask=client.permissions.disabledUserSignup,client.permissions.disabledUserDeletion,emailPrivacyConfig.enableImprovedEmailPrivacy" "$PERM" >/dev/null
echo "== 4. ההגדרות אחרי"
req GET "$API/admin/v2/projects/$PROJECT/config" > "$OUT/config-after.json"
summary "$OUT/config-after.json"
echo "הושלם. השלב הבא (ידני, באישור): mfaRequired=true לעובדים ולמנהל ב-staff/{uid}, רק אחרי שכל אחד אימת את המייל שלו."
