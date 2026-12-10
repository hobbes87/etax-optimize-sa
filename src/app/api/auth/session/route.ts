import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { revokeSession, sessionUser } from '@/lib/session';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const id = await sessionUser(request);
  const user = id ? await prisma.user.findUnique({
    where: { id, isVerified: true },
    select: { id: true, fullName: true, email: true, phone: true },
  }) : null;
  return NextResponse.json({ user }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function DELETE(request: NextRequest) {
  await revokeSession(request);
  const response = NextResponse.json({ signedOut: true }, { headers: { 'Cache-Control': 'no-store' } });
  response.cookies.delete('etax_session');
  return response;
}
