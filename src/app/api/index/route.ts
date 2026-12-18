import { NextResponse } from 'next/server';
import { getStoredLibraryIndex } from '@/lib/drive';
import { getWarmCacheStatus } from '@/lib/cacheManager';

export async function GET() {
  const index = getStoredLibraryIndex();
  const warmStatus = getWarmCacheStatus();
  return NextResponse.json({ index, warmStatus });
}
