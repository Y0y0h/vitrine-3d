import { NextRequest, NextResponse } from 'next/server';
import { getCachedFolderChildren } from '@/lib/drive';
import { cookies } from 'next/headers';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const cookieStore = await cookies();
  if (cookieStore.get('vitrine_auth')?.value !== 'authenticated') {
    return new NextResponse('Non autorisé', { status: 401 });
  }

  const { id } = await params;

  try {
    const targetId = id === 'root' ? undefined : id;
    const data = await getCachedFolderChildren(targetId);
    return NextResponse.json(data);
  } catch (error) {
    console.error('Erreur navigation dossier:', error);
    return new NextResponse('Erreur chargement dossier', { status: 500 });
  }
}