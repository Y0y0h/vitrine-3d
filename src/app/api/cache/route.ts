import { NextRequest, NextResponse } from 'next/server';
import { getCacheStats, purgeCache } from '@/lib/cacheManager';
import type { CacheSubDir } from '@/lib/localConfig';

const VALID_BUCKETS = new Set<CacheSubDir>(['thumbs', 'images', 'stl', 'json']);

export async function GET() {
  try {
    const stats = await getCacheStats();
    return NextResponse.json(stats);
  } catch (error) {
    console.error('Erreur lecture stats cache:', error);
    return new NextResponse('Erreur lecture cache', { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      targets?: string[];
    };
    const requested = Array.isArray(body.targets)
      ? body.targets.filter((t): t is CacheSubDir =>
          VALID_BUCKETS.has(t as CacheSubDir)
        )
      : (['thumbs', 'images', 'stl', 'json'] as CacheSubDir[]);

    const stats = await purgeCache(requested);
    return NextResponse.json(stats);
  } catch (error) {
    console.error('Erreur purge cache:', error);
    return new NextResponse('Erreur purge cache', { status: 500 });
  }
}
