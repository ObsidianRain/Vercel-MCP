import { NextResponse } from 'next/server';

export async function GET() {
  return NextResponse.json({
    status: 'ok',
    VERCEL_TOKEN_present: !!process.env.VERCEL_TOKEN,
    VERCEL_TOKEN_length: process.env.VERCEL_TOKEN?.length ?? null,
    VERCEL_TEAM_ID_present: !!process.env.VERCEL_TEAM_ID,
    VERCEL_TEAM_ID_length: process.env.VERCEL_TEAM_ID?.length ?? null,
  });
}
