import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { getDriveClient, getDriveAccessToken } from '@/lib/drive';
import { getCacheDir } from '@/lib/localConfig';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const forceDownload = request.nextUrl.searchParams.get('download') === '1';
  const isThumb = request.nextUrl.searchParams.get('thumb') === '1';

  try {
    // 1. Vérifier d'abord le cache disque SSD pour les miniatures (?thumb=1)
    if (isThumb && !forceDownload) {
      const thumbPath = path.join(getCacheDir('thumbs'), `${id}.webp`);
      if (fs.existsSync(thumbPath)) {
        const buffer = fs.readFileSync(thumbPath);
        return new NextResponse(buffer, {
          status: 200,
          headers: {
            'Content-Type': 'image/webp',
            'Cache-Control': 'private, max-age=2592000, immutable',
            'Content-Disposition': 'inline',
          },
        });
      }
    }

    // 2. Vérifier le cache disque SSD pour les fichiers STL déjà visualisés en 3D
    const stlCachePath = path.join(getCacheDir('stl'), `${id}.stl`);
    if (!forceDownload && !isThumb && fs.existsSync(stlCachePath)) {
      const buffer = fs.readFileSync(stlCachePath);
      return new NextResponse(buffer, {
        status: 200,
        headers: {
          'Content-Type': 'application/octet-stream',
          'Content-Length': String(buffer.length),
          'Cache-Control': 'private, max-age=2592000, immutable',
          'Content-Disposition': `inline; filename="${id}.stl"`,
        },
      });
    }

    const drive = getDriveClient();

    // 3. Récupération des métadonnées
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

    // 4. Téléchargement et mise en cache disque SSD de la miniature légère Drive
    if (isThumb && !forceDownload && meta.data.thumbnailLink) {
      const sizedThumbUrl = meta.data.thumbnailLink.replace(/=s\d+$/, '=s500');
      const accessToken = await getDriveAccessToken();

      const thumbRes = await fetch(sizedThumbUrl, {
        headers: accessToken
          ? { Authorization: `Bearer ${accessToken}` }
          : undefined,
      });

      if (thumbRes.ok) {
        const arrayBuffer = await thumbRes.arrayBuffer();
        const buffer = Buffer.from(arrayBuffer);
        const thumbPath = path.join(getCacheDir('thumbs'), `${id}.webp`);
        fs.writeFileSync(thumbPath, buffer);

        return new NextResponse(buffer, {
          status: 200,
          headers: {
            'Content-Type':
              thumbRes.headers.get('Content-Type') || 'image/webp',
            'Cache-Control': 'private, max-age=2592000, immutable',
            'Content-Disposition': 'inline',
          },
        });
      }
    }

    // 5. Si c'est un fichier STL affiché en 3D (non forcé en téléchargement), on le met en cache SSD
    if (!forceDownload && fileName.toLowerCase().endsWith('.stl')) {
      const stlRes = await drive.files.get(
        { fileId: id, alt: 'media', supportsAllDrives: true },
        { responseType: 'arraybuffer' }
      );
      const buffer = Buffer.from(stlRes.data as ArrayBuffer);
      fs.writeFileSync(stlCachePath, buffer);

      return new NextResponse(buffer, {
        status: 200,
        headers: {
          'Content-Type': 'application/octet-stream',
          'Content-Length': String(buffer.length),
          'Cache-Control': 'private, max-age=2592000, immutable',
          'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(fileName)}`,
        },
      });
    }

    // 6. Flux binaire direct pour PDF, images grand format ou téléchargement utilisateur
    const fileRes = await drive.files.get(
      { fileId: id, alt: 'media', supportsAllDrives: true },
      { responseType: 'stream' }
    );

    const headers = new Headers();
    headers.set('Content-Type', mimeType);
    if (meta.data.size) {
      headers.set('Content-Length', meta.data.size);
    }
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