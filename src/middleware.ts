import { NextRequest, NextResponse } from 'next/server';

// Browser-initiated writes must originate from this application. The two
// PayGate callbacks are cross-origin by design and validate payments separately.
export function middleware(request: NextRequest) {
  const { pathname, protocol } = request.nextUrl;
  // Next may normalize nextUrl.hostname to localhost behind its server adapter.
  // The HTTP Host is the destination seen by the browser.
  const host = request.headers.get('host');
  const origin = host ? (process.env.VERCEL === '1' ? 'https:' : protocol) + '//' + host : request.nextUrl.origin;
  const callback = pathname === '/api/paygate/notify' || pathname === '/api/paygate/return';
  if (!callback && !['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
    const suppliedOrigin = request.headers.get('origin');
    const fetchSite = request.headers.get('sec-fetch-site');
    if ((suppliedOrigin && suppliedOrigin !== origin) ||
        fetchSite === 'cross-site' || fetchSite === 'same-site') {
      return NextResponse.json({ error: 'Cross-origin request denied.' }, {
        status: 403, headers: { 'Cache-Control': 'no-store' },
      });
    }
  }
  const response = NextResponse.next();
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}

export const config = { matcher: '/api/:path*' };
