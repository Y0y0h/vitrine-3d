import { NextResponse } from 'next/server';
import { clearJsonCache } from '@/lib/localConfig';

export async function GET() {
  clearJsonCache();
  return NextResponse.json({ refreshed: true });
}