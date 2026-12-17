import { NextResponse } from "next/server";

/**
 * AI assist is suspended. Implementation remains in lib/medical/ai/* for a later phase.
 * Regular workflow uses questionnaire mapping + completion questions only.
 */
function suspended() {
  return NextResponse.json(
    {
      error: "סיוע AI מושהה — הממשק הרגיל משתמש במיפוי שאלון והשלמות ידניות בלבד",
      suspended: true,
    },
    { status: 503 },
  );
}

export async function GET() {
  return suspended();
}

export async function POST() {
  return suspended();
}
