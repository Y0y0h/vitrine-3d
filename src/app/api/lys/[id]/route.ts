import { NextRequest, NextResponse } from 'next/server';
import { promises as fsp } from 'fs';
import path from 'path';
import { getDriveClient, withDriveRetry } from '@/lib/drive';
import { getCacheDir } from '@/lib/localConfig';
import { parseLysArchive } from '@/lib/lysParser';

const inFlightLys = new Map<string, Promise<Buffer>>();

async function getLysBuffer(fileId: string): Promise<Buffer> {
  const cachePath = path.join(getCacheDir('stl'), `${fileId}.lys`);
  try {
    return await fsp.readFile(cachePath);
  } catch {
    // Non présent en cache SSD
  }

  const existing = inFlightLys.get(fileId);
  if (existing) return existing;

  const promise = (async () => {
    const drive = getDriveClient();
    const res = await withDriveRetry(() =>
      drive.files.get(
        { fileId, alt: 'media', supportsAllDrives: true },
        { responseType: 'arraybuffer' }
      )
    );
    const buffer = Buffer.from(res.data as ArrayBuffer);
    const tmpPath = `${cachePath}.${process.pid}.${Date.now()}.tmp`;
    await fsp.writeFile(tmpPath, buffer);
    await fsp.rename(tmpPath, cachePath);
    return buffer;
  })();

  inFlightLys.set(fileId, promise);
  try {
    return await promise;
  } finally {
    inFlightLys.delete(fileId);
  }
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  try {
    const rawBuffer = await getLysBuffer(id);
    const parsed = parseLysArchive(rawBuffer);

    if (parsed.kind === 'stl' && parsed.stlBuffer) {
      return new NextResponse(new Uint8Array(parsed.stlBuffer), {
        status: 200,
        headers: {
          'Content-Type': 'application/octet-stream',
          'Content-Length': String(parsed.stlBuffer.length),
          'Cache-Control': 'private, max-age=2592000, immutable',
          'X-Lys-Kind': 'stl',
        },
      });
    }

    return NextResponse.json({
      kind: parsed.kind,
      previewDataUrl: parsed.previewDataUrl || null,
      sceneInfo: parsed.sceneInfo || null,
    });
  } catch (error) {
    console.error('Erreur chargement fichier .lys:', error);
    return new NextResponse('Impossible de lire ce fichier .lys', {
      status: 500,
    });
  }
}
