import { NextRequest, NextResponse } from 'next/server';
import { getCachedFolderChildren } from '@/lib/drive';

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  try {
    const data = await getCachedFolderChildren(id);
    return NextResponse.json(data);
  } catch (error) {
    console.error('Erreur navigation dossier Drive:', error);
    return new NextResponse('Erreur lecture dossier', { status: 500 });
  }
}