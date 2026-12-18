import { NextResponse } from 'next/server';
import { clearJsonCache } from '@/lib/localConfig';
import { invalidateUserMetadataCache } from '@/lib/userData';

export async function GET() {
  clearJsonCache();
  invalidateUserMetadataCache();
  return NextResponse.json({ refreshed: true });
}
