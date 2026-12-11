import { NextRequest, NextResponse } from 'next/server';
import { drive } from '@/lib/drive';
import { cookies } from 'next/headers';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  // Vérifier que l'utilisateur est connecté
  const cookieStore = await cookies();
  const authCookie = cookieStore.get('vitrine_auth');
  if (authCookie?.value !== 'authenticated') {
    return new NextResponse('Non autorisé', { status: 401 });
  }

  const { id } = await params;
  const download = request.nextUrl.searchParams.get('download') === '1';

  try {
    const meta = await drive.files.get({
      fileId: id,
      fields: 'name, mimeType, size',
    });

    const fileRes = await drive.files.get(
      { fileId: id, alt: 'media' },
      { responseType: 'arraybuffer' }
    );

    const headers = new Headers();
    headers.set('Content-Type', meta.data.mimeType || 'application/octet-stream');
    headers.set('Cache-Control', 'private, max-age=3600');

    if (download && meta.data.name) {
      headers.set(
        'Content-Disposition',
        `attachment; filename="${encodeURIComponent(meta.data.name)}"`
      );
    }

    return new NextResponse(fileRes.data as ArrayBuffer, { headers });
  } catch (error) {
    console.error('Erreur lecture fichier Drive:', error);
    return new NextResponse('Fichier introuvable', { status: 404 });
  }
}