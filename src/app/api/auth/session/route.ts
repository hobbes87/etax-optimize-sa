import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { sessionUser } from '@/lib/session';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const id = sessionUser(request);
  const user = id ? await prisma.user.findUnique({
    where: { id, isVerified: true },
    select: { id: true, fullName: true, email: true, phone: true },
  }) : null;
  return NextResponse.json({ user }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function DELETE() {
  const response = NextResponse.json({ signedOut: true });
  response.cookies.delete('etax_session');
  return response;
}
