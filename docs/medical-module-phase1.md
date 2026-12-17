# מידע רפואי — שלב 1 (דמה + הכנה למסד מבודד)

## מה כלול

- Migrations רפואיות: `20261201190000_medical_info_module.sql`, `20261201203000_medical_import_persistence_hardening.sql`
- Bootstrap למסד ריק: `supabase/medical-isolated/` (profiles מינימלי + סדר מלא)
- אזור `/medical` עם ניווט, תיקים, ייבוא, עבודת תיק
- הרשאות מפורשות בלבד (לא מתפקידי טיולים)
- מצב דמה בזיכרון **או** שמירה למסד מבודד (`MEDICAL_PERSISTENCE=database`)

## הקמה מבודדת

הוראות מלאות (עותק עבודה נפרד, סדר migrations, משתמשי בדיקה, בלי מפתחות בצ׳אט):

→ **`docs/medical-isolated-setup.md`**  
→ **`supabase/medical-isolated/MIGRATION_ORDER.md`**

## מצב דמה (זיכרון בלבד)

```bash
# ב־.env.local של סביבת הדמה הרגילה (לא חובה לזהות עם הארגון אם כבר מחוברים)
MEDICAL_DEMO_MODE=1
MEDICAL_DEMO_INTAKE_USER_IDS=<auth-user-uuid>
```

- סמכות שרת בלבד — לא `NEXT_PUBLIC_*` להרשאות
- קליטה → `demoStore` (מתאפס באתחול שרת)
- Allowlist רלוונטי **רק** כש־`MEDICAL_PERSISTENCE` אינו `database`

## שמירה למסד מבודד

```bash
# רק ב־.env.medical-isolated.local בעותק עבודה נפרד
MEDICAL_PERSISTENCE=database
MEDICAL_DEMO_MODE=0
```

- Grants: **רק** `medical_user_grants` — דגלי דמה לא עוקפים
- Proxy / API דורשים grant במסד
- קובץ ייבוא סינתטי זמין גם במצב זה (אחרי grant של `intake`)

## בדיקות אינטגרציה מול DB

קובץ: `tests/medical-db.integration.test.ts`  
**סטטוס נוכחי: 7 בדיקות — לא נבדקו בפועל** (דולגות בלי `MEDICAL_RUN_INTEGRATION=1` + מסד מבודד).

הרצה מכוונת אחרי הקמה: `npm run test:medical-db-integration`

## היסטוריית מיגרציות (פרויקט הארגון `ehndiifaaobawrnlcqld`)

מיגרציות רפואיות בפרויקט `ehndiifaaobawrnlcqld` (הרצה ידנית ב־SQL Editor אלא אם צוין אחרת):
- `20261201190000_medical_info_module.sql`
- `20261201203000_medical_import_persistence_hardening.sql`
- `20261202153500_medical_fix_branch_key_ambiguity.sql`
- `20261202160000_medical_approve_publish_rpc.sql`
- `20261202163000_medical_draft_revision_lock.sql`
- `20261202165000_medical_draft_revision_hardening.sql`
- `20261202172000_medical_publish_preconditions.sql`
- `20261202174000_medical_document_sections.sql`
- `20261213180000_medical_ai_assist.sql` (AI assist — לפי סטטוס פריסה נפרד)
- `20261215200000_medical_publish_document_gates.sql` — **הורצה בהצלחה** (שערי שלמות מסמך ארגוניים ב־`medical_compute_card_draft_internal`; ללא rewrite ל־`medical_approved_versions` קיימים; ללא מסלול `requirement_waivers`)

### אימות RPC לאחר `20261215200000` (סינתטי + JWT)

- תאריך אימות: 2026-12-15
- סוויטה: `tests/medical-publish-gates.rpc.test.ts` עם `MEDICAL_RUN_PUBLISH_GATES_RPC=1` ו־`MEDICAL_ALLOW_EXISTING_FOR_SYNTHETIC=1`
- תוצאה: 6/6 עברו (חסימות חדשות, פרסום אחרי השלמה, התאמת קודי UI↔RPC, `stale_draft`, snapshot מפורסם ללא שינוי)
- ניקוי: רק youth מסומני `SYNTH-MGATE-*` (+ מאשר סינתטי זמני אם נוצר)

הרצה ידנית ב־SQL Editor אינה מעדכנת אוטומטית את `supabase_migrations.schema_migrations`.
לפני שימוש עתידי ב־`supabase db push`, בדוק קודם ב־SQL Editor את מבנה הטבלה והאם הגרסאות כבר קיימות:

```sql
-- 1. בדיקת עמודות בפועל בטבלה
select column_name, data_type
from information_schema.columns
where table_schema = 'supabase_migrations'
  and table_name = 'schema_migrations'
order by ordinal_position;

-- 2. בדיקה האם הגרסאות כבר רשומות ומה שמן
select *
from supabase_migrations.schema_migrations
where version in (
  '20261201190000',
  '20261201203000',
  '20261202153500',
  '20261202160000',
  '20261202163000',
  '20261202165000',
  '20261202172000',
  '20261202174000',
  '20261213180000',
  '20261215200000'
);
```

אם אף אחת מהגרסאות אינה קיימת (והעמודות `version, name` קיימות כפי שנבדק בשאילתה 1), רשום אותן:

```sql
insert into supabase_migrations.schema_migrations (version, name)
values
  ('20261201190000', 'medical_info_module'),
  ('20261201203000', 'medical_import_persistence_hardening'),
  ('20261202153500', 'medical_fix_branch_key_ambiguity'),
  ('20261202160000', 'medical_approve_publish_rpc'),
  ('20261202163000', 'medical_draft_revision_lock'),
  ('20261202165000', 'medical_draft_revision_hardening'),
  ('20261202172000', 'medical_publish_preconditions'),
  ('20261202174000', 'medical_document_sections'),
  ('20261213180000', 'medical_ai_assist'),
  ('20261215200000', 'medical_publish_document_gates');
```
(אם גרסה כבר קיימת בשאילתה 2 — ודא שהשם/תוכן תואם לפני כל שינוי, אל תדרוס ואל תתעלם.)

## מה לא כלול

אישור גרסה מלא, כרטיס צוות פעיל מול DB, AI, migrations על ייצור, Branch בתשלום בלי אישור, העתקת משתמשי אמת.
