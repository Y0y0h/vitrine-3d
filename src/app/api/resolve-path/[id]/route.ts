import { NextRequest, NextResponse } from 'next/server';
import { resolveDriveItemPath } from '@/lib/drive';

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  try {
    const resolved = await resolveDriveItemPath(id);
    if (!resolved) {
      return new NextResponse('Chemin introuvable', { status: 404 });
    }
    return NextResponse.json(resolved);
  } catch (error) {
    console.error('Erreur résolution chemin:', error);
    return new NextResponse('Erreur résolution chemin', { status: 500 });
  }
}
