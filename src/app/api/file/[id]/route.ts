import { NextRequest, NextResponse } from 'next/server';
import { promises as fsp } from 'fs';
import path from 'path';
import {
  getDriveClient,
  getDriveAccessToken,
  withDriveRetry,
} from '@/lib/drive';
import { getCacheDir } from '@/lib/localConfig';

interface CachedBinary {
  buffer: Buffer;
  contentType: string;
}

// Déduplication des téléchargements simultanés pour le même fichier
const inFlightFiles = new Map<string, Promise<CachedBinary | null>>();

function detectImageMime(buffer: Buffer, fallback = 'image/jpeg'): string {
  if (buffer.length >= 12) {
    // PNG
    if (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    ) {
      return 'image/png';
    }
    // JPEG
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
      return 'image/jpeg';
    }
    // GIF
    if (
      buffer[0] === 0x47 &&
      buffer[1] === 0x49 &&
      buffer[2] === 0x46 &&
      buffer[3] === 0x38
    ) {
      return 'image/gif';
    }
    // WebP (RIFF....WEBP)
    if (
      buffer[0] === 0x52 &&
      buffer[1] === 0x49 &&
      buffer[2] === 0x46 &&
      buffer[3] === 0x46 &&
      buffer[8] === 0x57 &&
      buffer[9] === 0x45 &&
      buffer[10] === 0x42 &&
      buffer[11] === 0x50
    ) {
      return 'image/webp';
    }
  }
  return fallback;
}

async function readFileIfExists(filePath: string): Promise<Buffer | null> {
  try {
    return await fsp.readFile(filePath);
  } catch {
    return null;
  }
}

async function writeFileAtomic(filePath: string, buffer: Buffer): Promise<void> {
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await fsp.writeFile(tmpPath, buffer);
  await fsp.rename(tmpPath, filePath);
}

function isImageNameOrMime(name: string, mimeType: string): boolean {
  const lower = name.toLowerCase();
  return (
    mimeType.startsWith('image/') ||
    lower.endsWith('.jpg') ||
    lower.endsWith('.jpeg') ||
    lower.endsWith('.png') ||
    lower.endsWith('.webp') ||
    lower.endsWith('.gif')
  );
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const forceDownload = request.nextUrl.searchParams.get('download') === '1';
  const isThumb = request.nextUrl.searchParams.get('thumb') === '1';

  try {
    // 1. Cache SSD asynchrone pour les miniatures (?thumb=1)
    if (isThumb && !forceDownload) {
      const thumbPath = path.join(getCacheDir('thumbs'), `${id}.webp`);
      const cachedThumb = await readFileIfExists(thumbPath);
      if (cachedThumb) {
        return new NextResponse(new Uint8Array(cachedThumb), {
          status: 200,
          headers: {
            'Content-Type': detectImageMime(cachedThumb, 'image/webp'),
            'Content-Length': String(cachedThumb.length),
            'Cache-Control': 'private, max-age=2592000, immutable',
            'Content-Disposition': 'inline',
          },
        });
      }
    }

    // 2. Cache SSD asynchrone pour les fichiers STL déjà visualisés en 3D
    const stlCachePath = path.join(getCacheDir('stl'), `${id}.stl`);
    if (!forceDownload && !isThumb) {
      const cachedStl = await readFileIfExists(stlCachePath);
      if (cachedStl) {
        return new NextResponse(new Uint8Array(cachedStl), {
          status: 200,
          headers: {
            'Content-Type': 'application/octet-stream',
            'Content-Length': String(cachedStl.length),
            'Cache-Control': 'private, max-age=2592000, immutable',
            'Content-Disposition': `inline; filename="${id}.stl"`,
          },
        });
      }

      // 3. Cache SSD asynchrone pour les images grand format (modale)
      const imgCachePath = path.join(getCacheDir('images'), `${id}.img`);
      const cachedImg = await readFileIfExists(imgCachePath);
      if (cachedImg) {
        return new NextResponse(new Uint8Array(cachedImg), {
          status: 200,
          headers: {
            'Content-Type': detectImageMime(cachedImg, 'image/jpeg'),
            'Content-Length': String(cachedImg.length),
            'Cache-Control': 'private, max-age=2592000, immutable',
            'Content-Disposition': 'inline',
          },
        });
      }
    }

    const drive = getDriveClient();

    // 4. Téléchargement dédupliqué de la miniature (?thumb=1)
    if (isThumb && !forceDownload) {
      const key = `thumb:${id}`;
      let promise = inFlightFiles.get(key);
      if (!promise) {
        promise = (async (): Promise<CachedBinary | null> => {
          const meta = await withDriveRetry(() =>
            drive.files.get({
              fileId: id,
              fields: 'name, mimeType, thumbnailLink',
              supportsAllDrives: true,
            })
          );

          if (meta.data.thumbnailLink) {
            const sizedThumbUrl = meta.data.thumbnailLink.replace(
              /=s\d+$/,
              '=s500'
            );
            const accessToken = await getDriveAccessToken();
            const thumbRes = await fetch(sizedThumbUrl, {
              headers: accessToken
                ? { Authorization: `Bearer ${accessToken}` }
                : undefined,
            });
            if (thumbRes.ok) {
              const buffer = Buffer.from(await thumbRes.arrayBuffer());
              const thumbPath = path.join(getCacheDir('thumbs'), `${id}.webp`);
              await writeFileAtomic(thumbPath, buffer);
              return {
                buffer,
                contentType:
                  thumbRes.headers.get('Content-Type') ||
                  detectImageMime(buffer, 'image/webp'),
              };
            }
          }

          // Repli : télécharger l'image directement si pas de thumbnailLink
          const rawRes = await withDriveRetry(() =>
            drive.files.get(
              { fileId: id, alt: 'media', supportsAllDrives: true },
              { responseType: 'arraybuffer' }
            )
          );
          const buffer = Buffer.from(rawRes.data as ArrayBuffer);
          const thumbPath = path.join(getCacheDir('thumbs'), `${id}.webp`);
          await writeFileAtomic(thumbPath, buffer);
          return {
            buffer,
            contentType: detectImageMime(
              buffer,
              meta.data.mimeType || 'image/jpeg'
            ),
          };
        })();
        inFlightFiles.set(key, promise);
        promise.finally(() => inFlightFiles.delete(key));
      }

      const result = await promise;
      if (result) {
        return new NextResponse(new Uint8Array(result.buffer), {
          status: 200,
          headers: {
            'Content-Type': result.contentType,
            'Content-Length': String(result.buffer.length),
            'Cache-Control': 'private, max-age=2592000, immutable',
            'Content-Disposition': 'inline',
          },
        });
      }
    }

    // 5. Métadonnées pour les autres fichiers (STL, image grand format, PDF, téléchargement)
    const meta = await withDriveRetry(() =>
      drive.files.get({
        fileId: id,
        fields: 'name, mimeType, size',
        supportsAllDrives: true,
      })
    );

    const fileName = meta.data.name || 'fichier';
    let mimeType = meta.data.mimeType || 'application/octet-stream';
    if (fileName.toLowerCase().endsWith('.pdf')) {
      mimeType = 'application/pdf';
    }

    // 6. Fichier STL visualisé en 3D -> mise en cache SSD atomique + déduplication
    if (!forceDownload && fileName.toLowerCase().endsWith('.stl')) {
      const key = `stl:${id}`;
      let promise = inFlightFiles.get(key);
      if (!promise) {
        promise = (async (): Promise<CachedBinary> => {
          const stlRes = await withDriveRetry(() =>
            drive.files.get(
              { fileId: id, alt: 'media', supportsAllDrives: true },
              { responseType: 'arraybuffer' }
            )
          );
          const buffer = Buffer.from(stlRes.data as ArrayBuffer);
          await writeFileAtomic(stlCachePath, buffer);
          return { buffer, contentType: 'application/octet-stream' };
        })();
        inFlightFiles.set(key, promise);
        promise.finally(() => inFlightFiles.delete(key));
      }

      const result = await promise;
      if (result) {
        return new NextResponse(new Uint8Array(result.buffer), {
          status: 200,
          headers: {
            'Content-Type': result.contentType,
            'Content-Length': String(result.buffer.length),
            'Cache-Control': 'private, max-age=2592000, immutable',
            'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(fileName)}`,
          },
        });
      }
    }

    // 7. Image grand format (modale) -> mise en cache SSD atomique + déduplication
    if (!forceDownload && isImageNameOrMime(fileName, mimeType)) {
      const key = `img:${id}`;
      let promise = inFlightFiles.get(key);
      if (!promise) {
        promise = (async (): Promise<CachedBinary> => {
          const imgRes = await withDriveRetry(() =>
            drive.files.get(
              { fileId: id, alt: 'media', supportsAllDrives: true },
              { responseType: 'arraybuffer' }
            )
          );
          const buffer = Buffer.from(imgRes.data as ArrayBuffer);
          const imgCachePath = path.join(getCacheDir('images'), `${id}.img`);
          await writeFileAtomic(imgCachePath, buffer);
          return {
            buffer,
            contentType: detectImageMime(buffer, mimeType),
          };
        })();
        inFlightFiles.set(key, promise);
        promise.finally(() => inFlightFiles.delete(key));
      }

      const result = await promise;
      if (result) {
        return new NextResponse(new Uint8Array(result.buffer), {
          status: 200,
          headers: {
            'Content-Type': result.contentType,
            'Content-Length': String(result.buffer.length),
            'Cache-Control': 'private, max-age=2592000, immutable',
            'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(fileName)}`,
          },
        });
      }
    }

    // 8. Flux binaire direct pour PDF ou téléchargement forcé
    const fileRes = await withDriveRetry(() =>
      drive.files.get(
        { fileId: id, alt: 'media', supportsAllDrives: true },
        { responseType: 'stream' }
      )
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
