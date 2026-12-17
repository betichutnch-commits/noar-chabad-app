import type { MedicalContact } from "@/lib/medical/types";

export function isValidPhoneForPublish(phone: string | null | undefined): boolean {
  const digits = String(phone || "").replace(/\D/g, "");
  return digits.length >= 9 && digits.length <= 15;
}

export function isContactVerifiedForPublish(contact: MedicalContact): boolean {
  return (
    !contact.needs_review &&
    Boolean(contact.verified_with_parent) &&
    Boolean(contact.name && contact.name.trim().length > 0) &&
    Boolean(contact.relation && contact.relation.trim().length > 0) &&
    isValidPhoneForPublish(contact.phone)
  );
}
