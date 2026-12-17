/** Canonical questionnaire fields for mapping (exact original + shortened aliases). */

export const MEDICAL_IMPORT_FIELDS = [
  // Details & consent
  { key: "identity_number", label: "ת.ז של הילדה", required: false },
  { key: "parent_filled_at", label: "חותמת זמן", required: false },
  { key: "filler_name", label: "שם ההורה הממלא", required: false },
  { key: "filler_phone", label: "מספר טלפון נייד", required: false },
  { key: "consent_raw", label: "הסכמה לשיתוף (נוסח מקורי)", required: false },
  { key: "first_name", label: "שם פרטי של הילדה", required: true },
  { key: "last_name", label: "שם משפחה של הילדה", required: true },
  { key: "branch_raw", label: "סניף", required: false },
  { key: "grade", label: "כיתה", required: false },
  { key: "route_lbatchem_yesh", label: "לבתכם יש (מקור — לא לפירוש אוטומטי)", required: false },
  { key: "has_allergy_yes_no", label: "האם יש לבתכם אלרגיה?", required: false },

  // Allergy path (separate from other sensitivity)
  { key: "allergy_details_prompt", label: "האם להזין פרטים על רגישות/אלרגיה", required: false },
  { key: "allergy_triggers", label: "לאיזה מוצרים/חומרים יש אלרגיה", required: false },
  { key: "allergy_life_threatening", label: "האם האלרגיה ברמה מסכנת חיים", required: false },
  { key: "allergy_exposure_mode", label: "באיזה אופן האלרגיה", required: false },
  { key: "allergy_past_reactions", label: "איזה תגובות היו לאלרגיה בעבר", required: false },
  { key: "allergy_school_aide", label: "סייעת צמודה בביה״ס בשל האלרגיה", required: false },
  { key: "allergy_allowed_bring_to_branch", label: "מותר להביא לסניף את החומר/המוצר", required: false },
  { key: "allergy_equipment_needed", label: "נדרש מזרק/ציוד לאלרגיה", required: false },
  { key: "allergy_brings_equipment", label: "מביאה בעצמה ציוד לאלרגיה", required: false },
  { key: "allergy_recognizes_symptoms", label: "יודעת לזהות תסמיני אלרגיה", required: false },
  { key: "allergy_details_prompt_alt", label: "האם להזין פרטים גם על אלרגיה (מסלול חלופי)", required: false },

  // Other medical sensitivity path (fully separate)
  { key: "other_sensitivity_prompt", label: "האם להזין פרטים על רגישות רפואית נוספת", required: false },
  { key: "other_sensitivity_description", label: "מהי הרגישות הבריאותית", required: false },
  { key: "other_life_threatening", label: "האם הרגישות מסכנת חיים", required: false },
  { key: "other_avoid", label: "ממה יש צורך להיזהר", required: false },
  { key: "other_past_reactions", label: "איזה תגובות היו לרגישות בעבר", required: false },
  { key: "other_school_aide", label: "סייעת צמודה בביה״ס בשל הרגישות", required: false },
  { key: "other_equipment_needed", label: "נדרש מזרק/מכשיר עזר לרגישות", required: false },
  { key: "other_brings_equipment", label: "מביאה בעצמה ציוד לרגישות", required: false },
  { key: "other_recognizes_symptoms", label: "יודעת לזהות מצוקה בריאותית", required: false },

  // Contacts / notes / call
  { key: "emergency_phones_raw", label: "3 מספרי טלפון למצב חרום (טקסט חופשי)", required: false },
  { key: "call_requested", label: "בקשה לשוחח עם מדריכה/מרכזת", required: false },
  { key: "notes_raw", label: "הערות/הוספות", required: false },

  // Legacy shortened demo columns (still map for older synthetic files)
  { key: "contact_name", label: "שם איש קשר (דמה ישן)", required: false },
  { key: "contact_relation", label: "קרבת איש קשר (דמה ישן)", required: false },
  { key: "contact_phone", label: "טלפון איש קשר (דמה ישן)", required: false },
] as const;

export type MedicalImportFieldKey = (typeof MEDICAL_IMPORT_FIELDS)[number]["key"];

/** Exact original export headers (34). Trailing spaces / quotes preserved. */
export const ORIGINAL_QUESTIONNAIRE_HEADERS = [
  "ת.ז של הילדה",
  "חותמת זמן",
  "שם ההורה הממלא ",
  "מספר טלפון נייד",
  "פרטי רגישות רפואית ואלרגיה חוסים תחת 'חיסיון רפואי'. אנא ציינו שאתם מאשרים לנו ליידע את המרכזת והמדריכה של בתכם אודות הרגישות הרפואית של בתכם ודרכי ההתמודדות עמה.",
  "שם פרטי של הילדה",
  "שם משפחה של הילדה",
  "סניף ",
  "כיתה",
  '"האם תרצה להזין פרטים גם על רגישות/אלרגיה (בהתאם)?"',
  "לאיזה מוצרים/חומרים יש לבתכם אלרגיה?",
  "האם האלרגיה ברמה מסכנת חיים?",
  "באיזה אופן האלרגיה? ",
  "איזה תגובות היו לאלרגיה בעבר?",
  "האם בבית הספר יש לבתכם סייעת צמודה בשל האלרגיה?",
  "מותר להביא לסניף את החומר/המוצר שבתכם אלרגית אליו?",
  "האם בתכם נדרשת להסתובב עם מזרק בשל האלרגיה? (או ציוד רפואי אחר, נא לפרט)",
  "האם בתכם מביאה בעצמה את הציוד הדרוש לטיפול באלרגיה?",
  "האם בתכם יודעת לזהות שמתחילות לה תסמינים של אלרגיה?",
  "האם להזין פרטים גם על רגישות רפואית נוספת?",
  "מהי הרגישות הבריאותית של בתכם?",
  "האם הרגישות היא ברמה שמסכנת חיים?",
  "ממה יש צורך להיזהר?",
  "איזה תגובות היו לרגישות זו בעבר?",
  "האם בבית הספר יש לבתכם סייעת צמודה בשל הרגישות?",
  "האם בתכם נדרשת להסתובב עם מזרק או מכשיר עזר רפואי בשל הרגישות?",
  "האם בתכם מביאה בעצמה את הציוד לטיפול ברגישות?",
  "האם בתכם יודעת לזהות שמתחילה לה מצוקה בריאותית חלילה? ",
  "האם תרצה להזין פרטים גם על אלרגיה?",
  "כתבו 3 מספרי טלפון זמינים למצב חרום",
  "היית רוצה לשוחח עם המדריכה/מרכזת של בתכם?",
  "הערות/הוספות/משהו שחשוב שנדע.",
  "האם יש לבתכם אלרגיה?",
  "לבתכם יש",
] as const;

export const MEDICAL_IMPORT_FIELD_ALIASES: Record<MedicalImportFieldKey, string[]> = {
  identity_number: ["ת.ז של הילדה", "ת.ז.", "תז", "תעודת זהות", "מספר זהות", "id", "identity"],
  parent_filled_at: ["חותמת זמן", "תאריך מילוי", "תאריך מילוי השאלון", "timestamp", "submitted at"],
  filler_name: ["שם ההורה הממלא", "שם ההורה הממלא ", "שם ממלא", "שם הממלא", "ממלא השאלון"],
  filler_phone: ["מספר טלפון נייד", "טלפון ממלא", "טל׳ ממלא", "נייד ממלא"],
  consent_raw: [
    "פרטי רגישות רפואית ואלרגיה חוסים תחת 'חיסיון רפואי'. אנא ציינו שאתם מאשרים לנו ליידע את המרכזת והמדריכה של בתכם אודות הרגישות הרפואית של בתכם ודרכי ההתמודדות עמה.",
    "הסכמה",
    "הסכמה לשיתוף",
    "אישור שיתוף",
    "consent",
  ],
  first_name: ["שם פרטי של הילדה", "שם פרטי", "first name"],
  last_name: ["שם משפחה של הילדה", "שם משפחה", "last name", "family name"],
  branch_raw: ["סניף", "סניף ", "branch"],
  grade: ["כיתה", "grade"],
  route_lbatchem_yesh: ["לבתכם יש", "לבנכם יש"],
  has_allergy_yes_no: ["האם יש לבתכם אלרגיה?", "האם יש לחניכה אלרגיה"],

  allergy_details_prompt: [
    '"האם תרצה להזין פרטים גם על רגישות/אלרגיה (בהתאם)?"',
    "האם תרצה להזין פרטים גם על רגישות/אלרגיה (בהתאם)?",
    "האם להזין פרטים גם על רגישות/אלרגיה",
    "האם להזין פרטי אלרגיה",
  ],
  allergy_triggers: [
    "לאיזה מוצרים/חומרים יש לבתכם אלרגיה?",
    "לאילו מוצרים או חומרים יש אלרגיה",
    "אלרגיה ל",
  ],
  allergy_life_threatening: [
    "האם האלרגיה ברמה מסכנת חיים?",
    "האם האלרגיה מסכנת חיים",
    "מסכנת חיים",
  ],
  allergy_exposure_mode: ["באיזה אופן האלרגיה?", "באיזה אופן האלרגיה? ", "באיזה אופן האלרגיה"],
  allergy_past_reactions: [
    "איזה תגובות היו לאלרגיה בעבר?",
    "אילו תגובות היו בעבר",
    "תגובות לאלרגיה",
  ],
  allergy_school_aide: [
    "האם בבית הספר יש לבתכם סייעת צמודה בשל האלרגיה?",
    "סייעת צמודה בשל האלרגיה",
  ],
  allergy_allowed_bring_to_branch: [
    "מותר להביא לסניף את החומר/המוצר שבתכם אלרגית אליו?",
    "מותר להביא לסניף",
  ],
  allergy_equipment_needed: [
    "האם בתכם נדרשת להסתובב עם מזרק בשל האלרגיה? (או ציוד רפואי אחר, נא לפרט)",
    "נדרש ציוד",
    "ציוד לאלרגיה",
  ],
  allergy_brings_equipment: [
    "האם בתכם מביאה בעצמה את הציוד הדרוש לטיפול באלרגיה?",
    "מביאה ציוד",
    "מביא ציוד",
  ],
  allergy_recognizes_symptoms: [
    "האם בתכם יודעת לזהות שמתחילות לה תסמינים של אלרגיה?",
    "זיהוי תסמינים של אלרגיה",
  ],
  allergy_details_prompt_alt: ["האם תרצה להזין פרטים גם על אלרגיה?"],

  other_sensitivity_prompt: [
    "האם להזין פרטים גם על רגישות רפואית נוספת?",
    "האם יש רגישות בריאותית נוספת",
    "האם יש מצב רפואי נוסף",
  ],
  other_sensitivity_description: [
    "מהי הרגישות הבריאותית של בתכם?",
    "מהי הרגישות הבריאותית",
    "תיאור מצב רפואי",
  ],
  other_life_threatening: [
    "האם הרגישות היא ברמה שמסכנת חיים?",
    "האם היא ברמה מסכנת חיים",
  ],
  other_avoid: ["ממה יש צורך להיזהר?", "ממה צריך להיזהר"],
  other_past_reactions: [
    "איזה תגובות היו לרגישות זו בעבר?",
    "תגובות לרגישות",
  ],
  other_school_aide: [
    "האם בבית הספר יש לבתכם סייעת צמודה בשל הרגישות?",
    "סייעת צמודה בשל הרגישות",
  ],
  other_equipment_needed: [
    "האם בתכם נדרשת להסתובב עם מזרק או מכשיר עזר רפואי בשל הרגישות?",
    "מכשיר עזר רפואי",
  ],
  other_brings_equipment: [
    "האם בתכם מביאה בעצמה את הציוד לטיפול ברגישות?",
  ],
  other_recognizes_symptoms: [
    "האם בתכם יודעת לזהות שמתחילה לה מצוקה בריאותית חלילה?",
    "האם בתכם יודעת לזהות שמתחילה לה מצוקה בריאותית חלילה? ",
    "מצוקה בריאותית",
  ],

  emergency_phones_raw: [
    "כתבו 3 מספרי טלפון זמינים למצב חרום",
    "מספרי טלפון זמינים למצב חירום",
    "שלושה מספרי טלפון",
  ],
  call_requested: [
    "היית רוצה לשוחח עם המדריכה/מרכזת של בתכם?",
    "לשוחח עם המדריכה",
    "בקשת שיחה",
  ],
  notes_raw: [
    "הערות/הוספות/משהו שחשוב שנדע.",
    "הערות",
    "הערה חופשית לא מוכרת",
  ],

  contact_name: ["שם איש קשר", "איש קשר", "contact name"],
  contact_relation: ["קרבה", "קרבת איש קשר", "relation"],
  contact_phone: ["טלפון איש קשר", "נייד איש קשר", "contact phone"],
};

export function normalizeHeaderKey(header: string): string {
  return String(header || "")
    .trim()
    .toLowerCase()
    .replace(/[״"'«»]/g, "")
    .replace(/\s+/g, " ");
}

export function suggestFieldForHeader(header: string): MedicalImportFieldKey | null {
  const raw = String(header || "");
  const norm = normalizeHeaderKey(raw);
  if (!norm) return null;

  // Prefer exact (trimmed) alias match first.
  for (const field of MEDICAL_IMPORT_FIELDS) {
    const aliases = MEDICAL_IMPORT_FIELD_ALIASES[field.key];
    for (const alias of aliases) {
      if (normalizeHeaderKey(alias) === norm) return field.key;
    }
    if (normalizeHeaderKey(field.label) === norm) return field.key;
  }

  // Soft patterns (ordered carefully to avoid allergy/other collision).
  if (norm.includes("ת.ז") || norm.includes("תז") || norm.includes("זהות")) return "identity_number";
  if (norm.includes("חותמת זמן") || norm.includes("timestamp")) return "parent_filled_at";
  if (norm.includes("חיסיון רפואי") || norm.includes("מאשרים לנו ליידע")) return "consent_raw";
  if (norm === "לבתכם יש" || norm.includes("לבתכם יש")) return "route_lbatchem_yesh";
  if (norm.includes("מצב חרום") || norm.includes("מצב חירום")) return "emergency_phones_raw";
  if (norm.includes("לשוחח עם המדריכה") || norm.includes("לשוחח עם המרכזת")) return "call_requested";

  // Other-path before allergy when both words appear ambiguously.
  if (norm.includes("רגישות רפואית נוספת")) return "other_sensitivity_prompt";
  if (norm.includes("רגישות הבריאותית")) return "other_sensitivity_description";
  if (norm.includes("מצוקה בריאותית")) return "other_recognizes_symptoms";
  if (norm.includes("ממה יש צורך להיזהר") || norm.includes("ממה צריך להיזהר")) return "other_avoid";

  if (norm.includes("רגישות/אלרגיה") || norm.includes("רגישות או אלרגיה")) {
    return "allergy_details_prompt";
  }
  if (norm.includes("פרטים גם על אלרגיה")) return "allergy_details_prompt_alt";
  if (norm.includes("מוצרים") && norm.includes("אלרגיה")) return "allergy_triggers";
  if (norm.includes("אופן האלרגיה")) return "allergy_exposure_mode";
  if (norm.includes("תגובות") && norm.includes("אלרגיה")) return "allergy_past_reactions";
  if (norm.includes("תסמינים של אלרגיה")) return "allergy_recognizes_symptoms";
  if (norm.includes("מזרק") && norm.includes("אלרגיה")) return "allergy_equipment_needed";
  if (norm.includes("ציוד") && norm.includes("אלרגיה") && norm.includes("מביאה")) {
    return "allergy_brings_equipment";
  }
  if (norm.includes("סייעת") && norm.includes("אלרגיה")) return "allergy_school_aide";
  if (norm.includes("אלרגיה") && norm.includes("מסכנת")) return "allergy_life_threatening";

  if (norm.includes("מזרק או מכשיר") || (norm.includes("מכשיר עזר") && norm.includes("רגישות"))) {
    return "other_equipment_needed";
  }
  if (norm.includes("ציוד לטיפול ברגישות")) return "other_brings_equipment";
  if (norm.includes("סייעת") && norm.includes("רגישות")) return "other_school_aide";
  if (norm.includes("תגובות") && norm.includes("רגישות")) return "other_past_reactions";
  if (norm.includes("רגישות") && norm.includes("מסכנת")) return "other_life_threatening";

  if (norm.includes("הערות") || norm.includes("הוספות")) return "notes_raw";
  if (norm.includes("האם יש לבתכם אלרגיה")) return "has_allergy_yes_no";

  return null;
}
