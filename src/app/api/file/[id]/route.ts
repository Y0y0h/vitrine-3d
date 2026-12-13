import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { google } from 'googleapis';
import { drive } from '@/lib/drive';

// Client d'authentification pour récupérer le token lors du téléchargement des miniatures Drive
const thumbAuth = new google.auth.GoogleAuth({
  credentials: {
    client_email: process.env.GOOGLE_CLIENT_EMAIL,
    private_key: process.env.GOOGLE_PRIVATE_KEY?.replace(/\\n/g, '\n'),
  },
  scopes: ['https://www.googleapis.com/auth/drive'],
});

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
  const isThumb = request.nextUrl.searchParams.get('thumb') === '1';

  try {
    // 1. Récupération des métadonnées (incluant thumbnailLink si miniature demandée)
    const meta = await drive.files.get({
      fileId: id,
      fields: isThumb ? 'name, mimeType, thumbnailLink' : 'name, mimeType, size',
      supportsAllDrives: true,
    });

    const fileName = meta.data.name || 'fichier';
    let mimeType = meta.data.mimeType || 'application/octet-stream';

    if (fileName.toLowerCase().endsWith('.pdf')) {
      mimeType = 'application/pdf';
    }

    // 2. Mode miniature légère Google Drive (~25 Ko au lieu de plusieurs Mo)
    if (isThumb && !forceDownload && meta.data.thumbnailLink) {
      const sizedThumbUrl = meta.data.thumbnailLink.replace(/=s\d+$/, '=s500');
      const accessToken = await thumbAuth.getAccessToken();

      const thumbRes = await fetch(sizedThumbUrl, {
        headers: accessToken
          ? { Authorization: `Bearer ${accessToken}` }
          : undefined,
      });

      if (thumbRes.ok && thumbRes.body) {
        const thumbHeaders = new Headers();
        thumbHeaders.set(
          'Content-Type',
          thumbRes.headers.get('Content-Type') || 'image/webp'
        );
        thumbHeaders.set('Cache-Control', 'private, max-age=2592000, immutable');
        thumbHeaders.set('Content-Disposition', 'inline');

        return new NextResponse(thumbRes.body, {
          status: 200,
          headers: thumbHeaders,
        });
      }
    }

    // 3. Récupération du flux binaire complet (STL, PDF, image grand format ou téléchargement)
    const fileRes = await drive.files.get(
      { fileId: id, alt: 'media', supportsAllDrives: true },
      { responseType: 'stream' }
    );

    const headers = new Headers();
    headers.set('Content-Type', mimeType);
    if (meta.data.size) {
      headers.set('Content-Length', meta.data.size);
    }

    // Cache navigateur pendant 30 jours pour éviter de re-consommer du quota Vercel
    if (!forceDownload) {
      headers.set('Cache-Control', 'private, max-age=2592000, immutable');
    }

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