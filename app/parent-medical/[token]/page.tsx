import { ParentMedicalFormClient } from "@/components/medical/ParentMedicalFormClient";

type PageProps = { params: Promise<{ token: string }> };

export default async function ParentMedicalPage({ params }: PageProps) {
  const { token } = await params;
  return (
    <main className="min-h-screen bg-gradient-to-b from-cyan-50/80 via-white to-amber-50/40" dir="rtl">
      <ParentMedicalFormClient token={decodeURIComponent(token)} />
    </main>
  );
}
