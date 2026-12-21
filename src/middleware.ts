import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

export async function middleware(request: NextRequest) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const path = request.nextUrl.pathname;
  const isManage = path === '/manage' || path.startsWith('/manage/');
  const isMember = path === '/room' || path.startsWith('/room/');

  // Preview bypass is permitted only in non-production environments. Production fails closed.
  if (!supabaseUrl && !supabaseKey) {
    if (process.env.NODE_ENV === 'production' && (isManage || isMember)) {
      return NextResponse.redirect(new URL('/login?error=configuration', request.url));
    }
    return NextResponse.next();
  }
  if (!supabaseUrl || !supabaseKey) {
    const protectedRoute = request.nextUrl.pathname.startsWith('/room') || request.nextUrl.pathname.startsWith('/manage');
    return protectedRoute
      ? NextResponse.redirect(new URL('/login?error=configuration', request.url))
      : NextResponse.next();
  }

  let response = NextResponse.next({ request });
  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  const { data: { user } } = await supabase.auth.getUser();
  const isLogin = path === '/login' || path.startsWith('/login/');
  const isPasswordUpdate = path === '/login/update-password';

  if (!user) {
    if (isManage || isMember) return NextResponse.redirect(new URL('/login?error=session_missing', request.url));
    return response;
  }

  const { data: roles, error } = await supabase.from('user_roles').select('role').eq('user_id', user.id);
  if (error) {
    if (isManage || isMember) return NextResponse.redirect(new URL('/login?error=role_lookup', request.url));
    return response;
  }
  const roleSet = new Set((roles ?? []).map(row => row.role as string));
  const isStaff = ['facilitator', 'admin', 'finance', 'community_growth'].some(role => roleSet.has(role));
  const isMemberRole = roleSet.has('member');

  if (!isStaff && !isMemberRole) {
    if (isManage || isMember) {
      const {data:signupRequest}=await supabase.from('client_account_approval_requests').select('request_status').eq('user_id',user.id).maybeSingle();
      const reason=signupRequest?.request_status==='pending'?'approval_pending':signupRequest?.request_status==='rejected'?'signup_rejected':'role_unassigned';
      return NextResponse.redirect(new URL(`/login?error=${reason}`, request.url));
    }
    return response;
  }
  if (isManage && !isStaff) return NextResponse.redirect(new URL('/room', request.url));
  if (isMember && !isMemberRole) return NextResponse.redirect(new URL('/manage', request.url));
  if (isLogin && !isPasswordUpdate && (isStaff || isMemberRole)) return NextResponse.redirect(new URL(isStaff ? '/manage' : '/room', request.url));
  return response;
}

export const config = {
  matcher: ['/room/:path*', '/manage/:path*', '/login/:path*'],
};
