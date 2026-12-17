# הקמת סביבת בדיקה מבודדת למודול הרפואי

מסמך זה משלים את `docs/medical-module-phase1.md` ואת `supabase/medical-isolated/MIGRATION_ORDER.md`.

## עקרונות

- **לא** לשנות את `.env.local` של פרויקט הארגון.
- **לא** להריץ migrations על `ehndiifaaobawrnlcqld`.
- **לא** להדביק מפתחות / service_role בצ׳אט.
- נתונים ומשתמשים: סינתטיים בלבד.
- בדיקות האינטגרציה (7) נשארות **לא נבדקו** עד הרצה מפורשת מול המסד המבודד.

## תלויות על מסד ריק

שתי המיגרציות הרפואיות תלויות בפלטפורמת Supabase (`auth.users`, `storage.*`) בלבד — **לא** ב־`profiles` ולא בפונקציות טיולים.

להרצת האפליקציה נדרש בנוסף `00_profiles_bootstrap.sql` (כי בריפו אין `CREATE TABLE profiles`, ורק ALTERs במיגרציות טיולים).

מיגרציות הטיולים (`20260426`…`20260719`) **אינן** חלק ממסלול זה וייכשלו על DB ריק.

## פעולה ידנית ראשונה

צור פרויקט Supabase Free חדש (שם מוצע: `chabad-trips-medical-test`) בממשק supabase.com — בלי לקשר אותו לפרויקט הארגון.

## סדר פעולות אחריה

1. **עותק עבודה נפרד** (בחר אחת):
   - `git worktree add ../chabad-trips-medical-isolated HEAD`
   - או שיבוט/תיקייה נפרדת של אותו commit  
   בעותק הארגון השאר את `.env.local` כפי שהוא.

2. **מפתחות מקומית בלבד**  
   ב־Dashboard של הפרויקט החדש → Settings → API → העתק URL / anon / service_role  
   אל תוך הקובץ (בעותק המבודד בלבד):
   ```bash
   cp .env.medical-isolated.local.example .env.medical-isolated.local
   ```
   מלא ערכים מקומית. אל תשלח את הקובץ ולא תדביק מפתחות בצ׳אט.  
   ודא שה־URL **אינו** של פרויקט הארגון.

3. **Migrations במסד החדש בלבד** (SQL Editor של הפרויקט החדש), לפי הסדר ב־`supabase/medical-isolated/MIGRATION_ORDER.md`:
   1. `supabase/medical-isolated/00_profiles_bootstrap.sql`
   2. `supabase/migrations/20261201190000_medical_info_module.sql`
   3. `supabase/migrations/20261201203000_medical_import_persistence_hardening.sql`

4. **משתמשי בדיקה + grants** (סינתטיים):
   ```bash
   npm run medical:isolated:seed-users
   ```
   נוצרים `medical.intake@example.test`, `medical.card@example.test`, `medical.grants@example.test`  
   עם `user_metadata.status=approved`, שורות ב־`profiles`, ו־`medical_user_grants` מפורשים.

5. **הרצת האפליקציה מול המסד המבודד** (פורט 3001, לא דורס את ה־dev הרגיל):
   ```bash
   npm run dev:medical-isolated
   ```
   התחבר עם משתמש ה־intake הסינתטי.  
   במצב `MEDICAL_PERSISTENCE=database` ההרשאות נטענות **רק** מ־`medical_user_grants`.  
   `MEDICAL_DEMO_*_USER_IDS` / `MEDICAL_DEMO_MODE` **אינם** מעניקים גישה במצב זה.

6. **אימות ידני קצר**: ייבוא קובץ דמה, שיחה/משימה בתיק, ומשתמש card שלא רואה דיווח מקור.

7. **בדיקות אינטגרציה** — רק אחרי שהמסד מוכן ובמכוון:
   ```bash
   # ב־.env.medical-isolated.local הגדר גם:
   # MEDICAL_RUN_INTEGRATION=1
   npm run test:medical-db-integration
   ```
   עד אז: **7 בדיקות האינטגרציה = לא נבדקו**.

## הרשאות: database מול דמה

| מצב | מקור הרשאות | דגלי MEDICAL_DEMO_* |
|-----|-------------|---------------------|
| `MEDICAL_PERSISTENCE=database` | `medical_user_grants` בלבד | לא מעניקים גישה; לא עוקפים RLS/API |
| `demo_memory` + `MEDICAL_DEMO_MODE=1` | allowlist שרת | רלוונטי לדמה בזיכרון בלבד |

## Branch בתשלום / Docker

- Supabase Branch על פרויקט הארגון — **רק עם אישור מפורש** (עלות).
- Docker מקומי — לא זמין כרגע; לא חובה למסלול Free החדש.
