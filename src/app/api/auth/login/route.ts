import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { signToken } from '@/lib/auth';
import {verifyAdminMfa} from '@/lib/admin-mfa';
import {redis} from '@/lib/redis';
import {adminLoginSource,consumeAdminLoginAttempt} from '@/lib/auth-rate-limit';

export async function POST(req: NextRequest) {
  try {
    const { username, password, code } = await req.json();

    if (typeof username!=='string'||!username.trim()||username.length>128||typeof password!=='string'||!password||password.length>1024) {
      return NextResponse.json(
        { success: false, error: 'Username and password required' },
        { status: 400 }
      );
    }

    const attempt=await consumeAdminLoginAttempt(username,adminLoginSource(req),redis);
    if(!attempt.allowed)return NextResponse.json(
      {success:false,error:attempt.unavailable?'Authentication temporarily unavailable':'Too many login attempts. Try again later.'},
      {status:attempt.unavailable?503:429,headers:{'Retry-After':String(attempt.retryAfter),'Cache-Control':'no-store'}}
    );

    const admin = await prisma.admin.findUnique({ where: { username } });
    if (!admin || admin.disabled) {
      return NextResponse.json(
        { success: false, error: 'Invalid credentials' },
        { status: 401 }
      );
    }

    const valid = await bcrypt.compare(password, admin.password);
    if (!valid) {
      return NextResponse.json(
        { success: false, error: 'Invalid credentials' },
        { status: 401 }
      );
    }

    let mfaGeneration:string|undefined=admin.mfaGeneration??undefined;
    if(admin.mfaEnabled){
      if(code===undefined)return NextResponse.json({success:true,data:{mfaRequired:true}},{headers:{'Cache-Control':'no-store'}});
      const verified=await verifyAdminMfa(admin.id,code,admin.mfaGeneration??undefined);
      if(!verified)return NextResponse.json({success:false,error:'Invalid verification code'},{status:401,headers:{'Cache-Control':'no-store'}});
      mfaGeneration=verified;
    }
    const token = signToken({ id: admin.id, username: admin.username, role: admin.role,...(mfaGeneration?{mfaGeneration}:{}) });

    const response = NextResponse.json({
      success: true,
      data: { token, username: admin.username, role: admin.role },
    },{headers:{'Cache-Control':'no-store'}});

    response.cookies.set('token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 86400,
      path: '/',
    });

    return response;
  } catch (error) {
    console.error('Admin authentication failed');
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    );
  }
}
