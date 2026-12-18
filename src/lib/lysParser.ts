import { inflateRawSync } from 'zlib';

export interface LysParseResult {
  kind: 'stl' | 'preview' | 'unsupported';
  stlBuffer?: Buffer;
  stlName?: string;
  previewDataUrl?: string;
  sceneInfo?: {
    fileCount: number;
    entries: string[];
    printer?: string;
    resin?: string;
  };
}

interface ZipEntry {
  name: string;
  compressionMethod: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

// Parseur ZIP léger natif Node (sans dépendance npm externe)
function readZipEntries(buffer: Buffer): ZipEntry[] {
  // Recherche de l'End of Central Directory (EOCD: 0x06054b50) dans les derniers 64 Ko
  const minOffset = Math.max(0, buffer.length - 65557);
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= minOffset; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) return [];

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const centralDirOffset = buffer.readUInt32LE(eocdOffset + 16);

  const entries: ZipEntry[] = [];
  let offset = centralDirOffset;

  for (let i = 0; i < totalEntries && offset + 46 <= buffer.length; i++) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) break;

    const compressionMethod = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const nameLen = buffer.readUInt16LE(offset + 28);
    const extraLen = buffer.readUInt16LE(offset + 30);
    const commentLen = buffer.readUInt16LE(offset + 32);
    const localHeaderOffset = buffer.readUInt32LE(offset + 42);

    const name = buffer
      .subarray(offset + 46, offset + 46 + nameLen)
      .toString('utf-8');

    entries.push({
      name,
      compressionMethod,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });

    offset += 46 + nameLen + extraLen + commentLen;
  }

  return entries;
}

function extractZipEntry(buffer: Buffer, entry: ZipEntry): Buffer | null {
  const lh = entry.localHeaderOffset;
  if (lh + 30 > buffer.length || buffer.readUInt32LE(lh) !== 0x04034b50) {
    return null;
  }
  const nameLen = buffer.readUInt16LE(lh + 26);
  const extraLen = buffer.readUInt16LE(lh + 28);
  const dataStart = lh + 30 + nameLen + extraLen;
  const compressed = buffer.subarray(dataStart, dataStart + entry.compressedSize);

  if (entry.compressionMethod === 0) {
    return Buffer.from(compressed);
  }
  if (entry.compressionMethod === 8) {
    return inflateRawSync(compressed);
  }
  return null;
}

export function parseLysArchive(buffer: Buffer): LysParseResult {
  // Vérifier si c'est bien un conteneur ZIP (signature PK..)
  if (buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
    return { kind: 'unsupported' };
  }

  try {
    const entries = readZipEntries(buffer);
    if (entries.length === 0) {
      return { kind: 'unsupported' };
    }

    // 1. Chercher un maillage .stl embarqué
    const stlEntry = entries.find((e) => e.name.toLowerCase().endsWith('.stl'));
    if (stlEntry) {
      const stlBuffer = extractZipEntry(buffer, stlEntry);
      if (stlBuffer && stlBuffer.length > 84) {
        return {
          kind: 'stl',
          stlBuffer,
          stlName: stlEntry.name,
        };
      }
    }

    // 2. Sinon, extraire la miniature PNG/JPG et les métadonnées de scène Lychee
    let previewDataUrl: string | undefined;
    const imgEntry = entries.find((e) => {
      const lower = e.name.toLowerCase();
      return (
        lower.endsWith('.png') ||
        lower.endsWith('.jpg') ||
        lower.endsWith('.jpeg') ||
        lower.endsWith('.webp')
      );
    });

    if (imgEntry) {
      const imgBuf = extractZipEntry(buffer, imgEntry);
      if (imgBuf && imgBuf.length > 0) {
        const lower = imgEntry.name.toLowerCase();
        const mime = lower.endsWith('.png')
          ? 'image/png'
          : lower.endsWith('.webp')
          ? 'image/webp'
          : 'image/jpeg';
        previewDataUrl = `data:${mime};base64,${imgBuf.toString('base64')}`;
      }
    }

    let printer: string | undefined;
    let resin: string | undefined;
    const jsonEntry = entries.find((e) =>
      e.name.toLowerCase().endsWith('.json')
    );
    if (jsonEntry) {
      try {
        const jsonBuf = extractZipEntry(buffer, jsonEntry);
        if (jsonBuf) {
          const parsed = JSON.parse(jsonBuf.toString('utf-8')) as Record<
            string,
            unknown
          >;
          if (typeof parsed.printerName === 'string') {
            printer = parsed.printerName;
          } else if (
            parsed.printer &&
            typeof (parsed.printer as Record<string, unknown>).name === 'string'
          ) {
            printer = (parsed.printer as Record<string, unknown>).name as string;
          }
          if (typeof parsed.resinName === 'string') {
            resin = parsed.resinName;
          } else if (
            parsed.resin &&
            typeof (parsed.resin as Record<string, unknown>).name === 'string'
          ) {
            resin = (parsed.resin as Record<string, unknown>).name as string;
          }
        }
      } catch {
        // ignorer JSON non standard
      }
    }

    return {
      kind: 'preview',
      previewDataUrl,
      sceneInfo: {
        fileCount: entries.length,
        entries: entries.slice(0, 15).map((e) => e.name),
        printer,
        resin,
      },
    };
  } catch (err) {
    console.error('Erreur lecture archive .lys:', err);
    return { kind: 'unsupported' };
  }
}
