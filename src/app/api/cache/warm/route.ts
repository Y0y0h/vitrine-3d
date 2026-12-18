import { NextRequest, NextResponse } from 'next/server';
import {
  cancelWarmCache,
  getWarmCacheStatus,
  startWarmCache,
} from '@/lib/cacheManager';

export async function GET() {
  return NextResponse.json(getWarmCacheStatus());
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      action?: 'start' | 'cancel';
      includeThumbs?: boolean;
      forceRescan?: boolean;
    };

    if (body.action === 'cancel') {
      return NextResponse.json(cancelWarmCache());
    }

    const status = startWarmCache({
      includeThumbs: Boolean(body.includeThumbs),
      forceRescan: Boolean(body.forceRescan),
    });
    return NextResponse.json(status);
  } catch (error) {
    console.error('Erreur warm cache:', error);
    return new NextResponse('Erreur pré-cache', { status: 500 });
  }
}
