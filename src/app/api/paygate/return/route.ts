import { NextRequest, NextResponse } from 'next/server';

// Only the signed notification updates the payment record.
export function POST(request: NextRequest) {
  return NextResponse.redirect(new URL('/', process.env.NEXT_PUBLIC_APP_URL || request.url), 303);
}
