import { NextRequest, NextResponse } from 'next/server';
import { getCachedModelDetails } from '@/lib/drive';

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  try {
    const data = await getCachedModelDetails(id);
    return NextResponse.json(data);
  } catch (error) {
    console.error('Erreur chargement modèle Drive:', error);
    return new NextResponse('Erreur lecture modèle', { status: 500 });
  }
}
