import { notFound } from "next/navigation";
import {
  MedicalPreparationSheet,
  type MedicalPreparationSheetData,
} from "@/components/medical/MedicalPreparationSheet";

const CASES: Record<string, MedicalPreparationSheetData> = {
  single: {
    mode: "approved",
    isSynthetic: true,
    studentName: "נועה שפירא",
    department: "בת מלך",
    branch: "פתח תקווה",
    grade: "ו׳",
    updatedAt: "02/12/2026",
    approvedDateIso: "2026-12-02",
    versionTag: "1",
    reviewerName: "חני לוי (רכזת תיק)",
    approverName: "מנהלת תחום רפואה",
    versionNumber: "גרסה 1 (מאושרת)",
    contacts: [{ id: "c1", name: "מירי שפירא", relation: "אם", phone: "054-2223344", verified: true }],
    sensitivities: [
      {
        id: "s1",
        title: "צליאק (רגישות לגלוטן)",
        riskLevel: "non_life_threatening",
        severityLabel: "לא דווח כמסכן חיים",
        exposureModes: "אכילה בלבד, כולל זיהום משני במשטחי הכנה ובכלי הגשה משותפים.",
        pastEventsBackground: "אובחנה לפני שלוש שנים. בעבר כאבי בטן לאחר חשיפה בשוגג.",
        preventionAndEquipment:
          "הקפדה על ארוחות סגורות ומסומנות ללא גלוטן בלבד. אין צורך בציוד רפואי מיוחד.",
        symptomInstructions:
          "במקרה של אכילה בשוגג או כאבי בטן: לאפשר מנוחה ושתייה; לעדכן את ההורה בהקדם.",
        symptomInstructionsOrigin: "דיווח האם מירי שפירא (20/10/2026)",
      },
    ],
  },
  two: {
    mode: "approved",
    isSynthetic: true,
    studentName: "תמר כהן",
    department: "בת מלך",
    branch: "רחובות",
    grade: "ז׳",
    updatedAt: "02/12/2026",
    approvedDateIso: "2026-12-02",
    approvedAtDisplay: "02/12/2026, 18:40",
    versionTag: "3",
    reviewerName: "חני לוי (רכזת תיק)",
    approverName: "ד״ר רות כהן (מנהלת תחום רפואה)",
    versionNumber: "גרסה 3 (מאושרת)",
    contacts: [
      { id: "c1", name: "רחל כהן", relation: "אם", phone: "050-1112233", verified: true },
      { id: "c2", name: "דוד כהן", relation: "אב", phone: "052-4445566", verified: true },
    ],
    sensitivities: [
      {
        id: "s1",
        title: "אלרגיה לבוטנים",
        riskLevel: "life_threatening",
        riskDeterminationSource: "מסמך רפואי (מכתב אלרגולוג) ודיווח הורה",
        severityLabel: "מסכן חיים",
        exposureModes: "אכילה ומגע ישיר. לפי ההורה אין תגובה משאיפה מרחוק.",
        pastEventsBackground:
          "לפני שנתיים הופיעו התנפחות שפתיים ופריחה לאחר טעימת עוגייה שהכילה בוטנים.",
        preventionAndEquipment:
          "הימנעות מוחלטת מבוטנים ומוצרים המכילים בוטנים. החניכה מביאה מזרק אפיפן 0.3 מ״ג בתיק האישי — יש לוודא זמינות ותוקף לפני היציאה.",
        symptomInstructions:
          "להזריק אפיפן 0.3 מ״ג בהופעת תסמיני תגובה אלרגית; להזעיק מיד מד״א (101); לעדכן את ההורה.",
        symptomInstructionsOrigin: "מכתב אלרגולוג שנמסר ע״י ההורה (15/10/2026)",
      },
      {
        id: "s2",
        title: "מצב רפואי: אסתמה מאמצית",
        riskLevel: "non_life_threatening",
        severityLabel: "לא דווח כמסכן חיים",
        exposureModes: "מאמץ גופני ממושך (ריצה / עליות).",
        pastEventsBackground: "קוצר נשימה קל לפני כחצי שנה בפעילות ספורטיבית.",
        preventionAndEquipment: "החניכה מביאה משאף ונטולין אישי בתיק.",
        symptomInstructions:
          "להפסיק מאמץ; לשבת במנוחה; להשתמש במשאף לפי ההנחיה ולעדכן את ההורה.",
        symptomInstructionsOrigin: "שיחה עם האם רחל כהן (02/12/2026)",
      },
    ],
  },
  long: {
    mode: "approved",
    isSynthetic: true,
    studentName: "מיכל אברהמי",
    department: "בת מלך",
    branch: "ירושלים",
    grade: "ח׳",
    updatedAt: "02/12/2026",
    approvedDateIso: "2026-12-02",
    versionTag: "2",
    reviewerName: "חני לוי (רכזת תיק)",
    approverName: "מנהלת תחום רפואה",
    versionNumber: "גרסה 2 (מאושרת)",
    contacts: [
      { id: "c1", name: "אסתר אברהמי", relation: "אם", phone: "050-7778899", verified: true },
      { id: "c2", name: "יוסף אברהמי", relation: "אב", phone: "052-6665544", verified: true },
    ],
    sensitivities: [
      {
        id: "s1",
        title: "אלרגיה לשומשום וטחינה",
        riskLevel: "life_threatening",
        riskDeterminationSource: "מסמך רפואי (מרפאת אלרגיה) ודיווח הורה",
        severityLabel: "מסכן חיים",
        exposureModes:
          "אכילה של שומשום, טחינה, חלבה, חומוס או מאפים עם ציפוי שומשום; מגע ישיר בעור או בשפתיים עם כלי הגשה שנגעו בטחינה. לפי ההורה אין תגובה משאיפה בחלל פתוח אך יש להרחיק משולחן ההגשה.",
        pastEventsBackground:
          "בגיל 7 תגובה מערכתית חריפה לאחר טעימת כפית חומוס שכללה קוצר נשימה, נפיחות בשפתיים ופריחה מפושטת, וטופלה במזרק אפיפן ובפינוי למיון. בגיל 10 תגובה עורית קלה לאחר מגע בשאריות שומשום על שולחן.",
        preventionAndEquipment:
          "איסור מוחלט על הגשת טחינה, חלבה, חומוס או מאפים עם שומשום בקרבת החניכה. יש לבדוק תוויות רכיבים בכל חטיף וארוחה, ולהכין מראש מנה נפרדת ומסומנת. החניכה נושאת שני מזרקי אפיפן 0.3 מ״ג בתוקף בתיק האישי — יש לוודא זמינותם לפני כל יציאה מהסניף ולוודא שהמדריכה המלווה יודעת היכן הם נמצאים.",
        symptomInstructions:
          "להפסיק מיד אכילה ולבודד את מקור החשיפה; להזריק אפיפן 0.3 מ״ג לשריר הירך החיצוני בהופעת נפיחות, קוצר נשימה או סחרחורת; להזעיק מד״א (101) ולדווח על תגובה אנפילקטית ומתן אפיפן; להשכיב את החניכה ולהרים רגליים אם אין קושי בנשימה; לעדכן מיד את ההורה ולשמור את המזרק המשומש לצוות הרפואי.",
        symptomInstructionsOrigin: "מכתב מרפאת אלרגיה (01/09/2026) ואישור האם אסתר אברהמי",
      },
      {
        id: "s2",
        title: "רגישות ללקטוז",
        riskLevel: "non_life_threatening",
        severityLabel: "לא דווח כמסכן חיים",
        exposureModes:
          "אכילה או שתייה של מוצרי חלב ניגר וגבינות רכות. גבינה צהובה בכמות קטנה לרוב אינה גורמת לתסמינים.",
        pastEventsBackground:
          "כאבי בטן ואי־נוחות במערכת העיכול לאחר שתיית שוקו או אכילת מעדני חלב בטיולים קודמים בשנה האחרונה.",
        preventionAndEquipment:
          "לספק חלופה פרווה או דלת־לקטוז בארוחות חלביות. החניכה מביאה כדורי לקטאז אישיים לפי הצורך.",
        symptomInstructions:
          "לאפשר מנוחה ושתייה מרובה; להימנע ממוצרי חלב נוספים בהמשך היום; לעדכן את ההורה אם הכאב נמשך.",
        symptomInstructionsOrigin: "דיווח האם אסתר אברהמי (20/10/2026)",
      },
      {
        id: "s3",
        title: "רגישות לשמש (פריחת חום)",
        riskLevel: "non_life_threatening",
        severityLabel: "לא דווח כמסכן חיים",
        exposureModes: "שהייה ממושכת בשמש ישירה בשעות הצהריים ללא כובע והגנה.",
        pastEventsBackground:
          "פריחה מגרדת בזרועות ובפנים בטיול קיץ לפני שנה לאחר מסלול חשוף לשמש.",
        preventionAndEquipment:
          "הקפדה על כובע רחב שוליים, חולצה ארוכה קלה ומריחת קרם הגנה SPF50 שהחניכה מביאה בתיק, והפסקות שתייה בצל.",
        symptomInstructions:
          "להעביר למקום מוצל וקריר; להרטיב את האזור במים קרירים; לעדכן את ההורה בסיום הפעילות או מיד אם הפריחה מחמירה.",
        symptomInstructionsOrigin: "דיווח האם אסתר אברהמי (20/10/2026)",
      },
    ],
  },
};

export default async function DevMedicalPdfTestPage({
  searchParams,
}: {
  searchParams: Promise<{ case?: string }>;
}) {
  if (process.env.NODE_ENV === "production") {
    notFound();
  }
  const { case: caseKey } = await searchParams;
  const data = CASES[caseKey || "two"] || CASES.two;
  return (
    <div className="relative min-h-screen bg-surface-base text-right font-sans dir-rtl print:static print:min-h-0 print:bg-white">
      <main className="min-h-screen max-w-[100vw] overflow-x-hidden md:mr-56 print:static print:mr-0 print:min-h-0 print:max-w-none print:overflow-visible">
        <div className="mx-auto max-w-5xl space-y-4 p-4 md:p-8 print:max-w-none print:p-0">
          <MedicalPreparationSheet data={data} />
        </div>
      </main>
    </div>
  );
}
