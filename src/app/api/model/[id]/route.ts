import { NextRequest, NextResponse } from 'next/server';
import { getCachedModelDetails } from '@/lib/drive';
import { cookies } from 'next/headers';
import { revalidateTag } from 'next/cache';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const cookieStore = await cookies();
  if (cookieStore.get('vitrine_auth')?.value !== 'authenticated') {
    return new NextResponse('Non autorisé', { status: 401 });
  }

  const { id } = await params;

  // Permet de vider le cache quand tu ajoutes de nouveaux dossiers sur Drive
  if (id === 'refresh') {
    revalidateTag('drive-data', 'max');
    return NextResponse.json({ refreshed: true });
  }

  try {
    const details = await getCachedModelDetails(id);
    return NextResponse.json(details);
  } catch (error) {
    console.error('Erreur chargement détails modèle:', error);
    return new NextResponse('Erreur chargement modèle', { status: 500 });
  }
}