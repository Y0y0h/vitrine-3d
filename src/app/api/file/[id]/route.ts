import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { drive } from '@/lib/drive';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const cookieStore = await cookies();
  const isAuthenticated =
    cookieStore.get('vitrine_auth')?.value === 'authenticated';

  if (!isAuthenticated) {
    return new NextResponse('Non autorisé', { status: 401 });
  }

  const { id } = await params;
  const forceDownload = request.nextUrl.searchParams.get('download') === '1';

  try {
    // 1. Récupération des métadonnées du fichier (nom et type MIME)
    const meta = await drive.files.get({
      fileId: id,
      fields: 'name, mimeType, size',
      supportsAllDrives: true,
    });

    const fileName = meta.data.name || 'fichier';
    let mimeType = meta.data.mimeType || 'application/octet-stream';

    if (fileName.toLowerCase().endsWith('.pdf')) {
      mimeType = 'application/pdf';
    }

    // 2. Récupération du flux binaire
    const fileRes = await drive.files.get(
      { fileId: id, alt: 'media', supportsAllDrives: true },
      { responseType: 'stream' }
    );

    const headers = new Headers();
    headers.set('Content-Type', mimeType);
    if (meta.data.size) {
      headers.set('Content-Length', meta.data.size);
    }

    // Inline = ouverture dans Chrome (visionneuse PDF / image), Attachment = téléchargement
    const dispositionType = forceDownload ? 'attachment' : 'inline';
    headers.set(
      'Content-Disposition',
      `${dispositionType}; filename*=UTF-8''${encodeURIComponent(fileName)}`
    );

    // @ts-expect-error Node Readable stream compatible avec Web Response
    return new NextResponse(fileRes.data, { status: 200, headers });
  } catch (error) {
    console.error('Erreur streaming fichier Drive:', error);
    return new NextResponse('Fichier introuvable ou inaccessible', {
      status: 404,
    });
  }
}