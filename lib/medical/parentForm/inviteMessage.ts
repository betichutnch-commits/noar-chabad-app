import { parentFormPublicUrl } from "@/lib/medical/parentForm/token";

export function buildParentInviteMessage(params: {
  youthFirstName: string;
  token: string;
  expiresAt: string;
  appOrigin?: string;
}): { subject: string; body: string; link: string } {
  const link = parentFormPublicUrl(params.token, params.appOrigin);
  const first = params.youthFirstName.trim() || "החניכה";
  let expiresLabel = params.expiresAt;
  try {
    expiresLabel = new Intl.DateTimeFormat("he-IL", {
      day: "numeric",
      month: "long",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(params.expiresAt));
  } catch {
    /* keep raw */
  }

  const subject = `שאלון רפואי עבור ${first}`;
  const body = [
    `שלום,`,
    ``,
    `מבקשים למלא שאלון רפואי קצר עבור ${first}.`,
    `הקישור אישי ומוגבל בזמן — בתוקף עד ${expiresLabel}.`,
    ``,
    link,
    ``,
    `אין לשתף את הקישור עם אחרים.`,
    `אם נתקלתם בבעיה, פנו לצוות הסניף.`,
  ].join("\n");

  return { subject, body, link };
}
