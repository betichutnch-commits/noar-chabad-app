# סדר מיגרציות — מסד רפואי מבודד (ריק)

## ממצא תלויות (שתי המיגרציות הרפואיות)

| רכיב | נדרש ע״י המיגרציות הרפואיות? | מקור במסד ריק |
|------|-------------------------------|----------------|
| `auth.users` | כן (FK ב־grants / documented_by וכו׳) | פלטפורמת Supabase |
| `storage.buckets` / `storage.objects` | כן (bucket `medical-files` + policies) | פלטפורמת Supabase |
| `gen_random_uuid` / pgcrypto | כן | בדרך כלל מופעל ב־Supabase; מבוטח ב־`00_profiles_bootstrap.sql` |
| `public.profiles` | **לא** במיגרציות הרפואיות | חסר במסד ריק — **נדרש לאפליקציה** (upsert פרופיל / מעטפת) |
| פונקציות טיולים (`is_manager_actor`, תפקידי HQ…) | **לא** | לא נדרשות למודול הרפואי |
| טבלאות `trips` / טיפוסי טיולים | **לא** | לא לכלול במסלול המבודד |
| מיגרציות `20260426`…`20260719` | **לא** למסלול רפואי מבודד | מניחות `profiles` קיים מראש; **ייכשלו על DB ריק** מהריפו הזה |

**מסקנה:** שתי המיגרציות הרפואיות **אינן מספיקות** לבד להרצת האפליקציה מול פרויקט ריק — חסר לפחות bootstrap ל־`profiles`. הן כן מספיקות לטבלאות/RLS/RPC הרפואיים אחרי ש־Auth+Storage קיימים.

## סדר מדויק להרצה (SQL Editor או `psql`)

1. `supabase/medical-isolated/00_profiles_bootstrap.sql`
2. `supabase/migrations/20261201190000_medical_info_module.sql`
3. `supabase/migrations/20261201203000_medical_import_persistence_hardening.sql`
4. יצירת משתמשי בדיקה סינתטיים (סקריפט / Dashboard) — **לא** העתקת משתמשים אמיתיים
5. הכנסת `medical_user_grants` (סקריפט או `90_seed_grants.template.sql` אחרי החלפת UUIDs)

**אל תריצו** את שאר מיגרציות הטיולים על המסד המבודד במסלול הזה.

## אימות יעד לפני הרצה

- URL הפרויקט **אינו** מכיל `ehndiifaaobawrnlcqld`
- מפתחות נשמרים רק ב־`.env.medical-isolated.local` בעותק העבודה הנפרד
