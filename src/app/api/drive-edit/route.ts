import { NextRequest, NextResponse } from 'next/server';
import type { drive_v3 } from 'googleapis';
import { getDriveClient, withDriveRetry } from '@/lib/drive';
import { getDriveConfig, isDriveConfigured } from '@/lib/localConfig';

export interface DriveEditorNode {
  id: string;
  name: string;
  mimeType: string;
  isFolder: boolean;
  isImage: boolean;
  isStl: boolean;
  isLys: boolean;
  isPdf: boolean;
  size?: string;
  parentId: string;
}

const IMAGE_EXTS = ['.jpg', '.jpeg', '.png', '.webp', '.gif'];

function classifyDriveFile(
  file: drive_v3.Schema$File,
  parentId: string
): DriveEditorNode {
  const name = file.name || 'Sans nom';
  const lower = name.toLowerCase();
  const mimeType = file.mimeType || '';
  const isFolder = mimeType === 'application/vnd.google-apps.folder';
  const isImage =
    !isFolder &&
    (mimeType.startsWith('image/') ||
      IMAGE_EXTS.some((ext) => lower.endsWith(ext)));
  const isStl = !isFolder && lower.endsWith('.stl');
  const isLys = !isFolder && lower.endsWith('.lys');
  const isPdf =
    !isFolder && (lower.endsWith('.pdf') || mimeType === 'application/pdf');

  return {
    id: file.id!,
    name,
    mimeType,
    isFolder,
    isImage,
    isStl,
    isLys,
    isPdf,
    size: file.size || undefined,
    parentId,
  };
}

// Liste en direct (sans cache JSON) le contenu d'un dossier Google Drive
export async function GET(request: NextRequest) {
  if (!isDriveConfigured()) {
    return new NextResponse('Google Drive non configuré', { status: 400 });
  }

  const rawFolderId = request.nextUrl.searchParams.get('folderId');
  const rootId = getDriveConfig().folderId;
  const targetId =
    !rawFolderId || rawFolderId === 'root' ? rootId : rawFolderId;

  try {
    const drive = getDriveClient();
    const allFiles: drive_v3.Schema$File[] = [];
    let pageToken: string | undefined = undefined;

    do {
      const currentToken: string | undefined = pageToken;
      const res: { data: drive_v3.Schema$FileList } = await withDriveRetry(() =>
        drive.files.list({
          q: `'${targetId}' in parents and trashed = false`,
          fields: 'nextPageToken, files(id, name, mimeType, size)',
          pageSize: 1000,
          pageToken: currentToken,
          supportsAllDrives: true,
          includeItemsFromAllDrives: true,
        })
      );
      if (res.data.files) {
        allFiles.push(...res.data.files);
      }
      pageToken = res.data.nextPageToken || undefined;
    } while (pageToken);

    const nodes: DriveEditorNode[] = allFiles
      .filter((f) => f.id && f.name && !f.name.startsWith('_vitrine_data'))
      .map((f) => classifyDriveFile(f, targetId))
      .sort((a, b) => {
        if (a.isFolder !== b.isFolder) return a.isFolder ? -1 : 1;
        return a.name.localeCompare(b.name, 'fr', { numeric: true });
      });

    return NextResponse.json({
      folderId: targetId,
      rootId,
      items: nodes,
    });
  } catch (error) {
    console.error('Erreur listing DriveEditor:', error);
    return new NextResponse('Impossible de lire le dossier Google Drive', {
      status: 500,
    });
  }
}

type EditBody =
  | { action: 'rename'; fileId: string; newName: string }
  | {
      action: 'move';
      items: Array<{ id: string; oldParentId: string }>;
      targetParentId: string;
    }
  | {
      action: 'copyFiles';
      fileIds: string[];
      targetParentId: string;
    }
  | {
      action: 'createFolder';
      parentId: string;
      name: string;
    }
  | {
      action: 'trash';
      fileIds: string[];
    };

function resolveParentId(id: string | undefined, rootId: string): string {
  return !id || id === 'root' ? rootId : id;
}

function extractDriveErrorMessage(error: unknown, fallback: string): string {
  const errObj = error as {
    message?: string;
    response?: { data?: { error?: { message?: string; errors?: Array<{ reason?: string }> } } };
  };
  const reasons = errObj?.response?.data?.error?.errors?.map((e) => e.reason) || [];
  if (reasons.includes('storageQuotaExceeded')) {
    return "Quota de stockage dépassé pour le compte de service Google Drive (la copie d'un fichier crée un nouvel objet appartenant au compte de service ; le déplacement reste illimité).";
  }
  return (
    errObj?.response?.data?.error?.message || errObj?.message || fallback
  );
}

export async function POST(request: NextRequest) {
  if (!isDriveConfigured()) {
    return new NextResponse('Google Drive non configuré', { status: 400 });
  }

  const rootId = getDriveConfig().folderId;
  const drive = getDriveClient();

  try {
    const body = (await request.json()) as EditBody;

    if (body.action === 'rename') {
      const cleaned = body.newName?.trim();
      if (!body.fileId || !cleaned) {
        return new NextResponse('Nom invalide', { status: 400 });
      }
      await withDriveRetry(() =>
        drive.files.update({
          fileId: body.fileId,
          requestBody: { name: cleaned },
          fields: 'id, name',
          supportsAllDrives: true,
        })
      );
      return NextResponse.json({ ok: true, id: body.fileId, name: cleaned });
    }

    if (body.action === 'createFolder') {
      const cleaned = body.name?.trim();
      if (!cleaned) {
        return new NextResponse('Nom de dossier requis', { status: 400 });
      }
      const parentId = resolveParentId(body.parentId, rootId);
      const created = await withDriveRetry(() =>
        drive.files.create({
          requestBody: {
            name: cleaned,
            mimeType: 'application/vnd.google-apps.folder',
            parents: [parentId],
          },
          fields: 'id, name, mimeType',
          supportsAllDrives: true,
        })
      );
      return NextResponse.json({
        ok: true,
        item: classifyDriveFile(created.data, parentId),
      });
    }

    if (body.action === 'move') {
      const targetParentId = resolveParentId(body.targetParentId, rootId);
      const items = Array.isArray(body.items) ? body.items : [];
      if (items.length === 0) {
        return new NextResponse('Aucun élément à déplacer', { status: 400 });
      }

      for (const item of items) {
        const oldParentId = resolveParentId(item.oldParentId, rootId);
        if (item.id === targetParentId || oldParentId === targetParentId) {
          continue;
        }
        await withDriveRetry(() =>
          drive.files.update({
            fileId: item.id,
            addParents: targetParentId,
            removeParents: oldParentId,
            fields: 'id, parents',
            supportsAllDrives: true,
          })
        );
      }

      return NextResponse.json({ ok: true, movedCount: items.length });
    }

    if (body.action === 'copyFiles') {
      const targetParentId = resolveParentId(body.targetParentId, rootId);
      const fileIds = Array.isArray(body.fileIds) ? body.fileIds : [];
      if (fileIds.length === 0) {
        return new NextResponse('Aucun fichier à copier', { status: 400 });
      }

      const copiedItems: DriveEditorNode[] = [];
      for (const fileId of fileIds) {
        const meta = await withDriveRetry(() =>
          drive.files.get({
            fileId,
            fields: 'id, name, mimeType',
            supportsAllDrives: true,
          })
        );
        if (meta.data.mimeType === 'application/vnd.google-apps.folder') {
          continue; // Copie de fichiers uniquement (pas de dossiers)
        }
        const copied = await withDriveRetry(() =>
          drive.files.copy({
            fileId,
            requestBody: {
              name: meta.data.name || undefined,
              parents: [targetParentId],
            },
            fields: 'id, name, mimeType, size',
            supportsAllDrives: true,
          })
        );
        copiedItems.push(classifyDriveFile(copied.data, targetParentId));
      }

      return NextResponse.json({ ok: true, copiedItems });
    }

    if (body.action === 'trash') {
      const fileIds = Array.isArray(body.fileIds) ? body.fileIds : [];
      if (fileIds.length === 0) {
        return new NextResponse('Aucun élément à supprimer', { status: 400 });
      }
      for (const fileId of fileIds) {
        await withDriveRetry(() =>
          drive.files.update({
            fileId,
            requestBody: { trashed: true },
            fields: 'id, trashed',
            supportsAllDrives: true,
          })
        );
      }
      return NextResponse.json({ ok: true, trashedCount: fileIds.length });
    }

    return new NextResponse('Action non reconnue', { status: 400 });
  } catch (error) {
    console.error('Erreur opération DriveEditor:', error);
    const msg = extractDriveErrorMessage(
      error,
      'Erreur lors de la modification sur Google Drive'
    );
    return new NextResponse(msg, { status: 500 });
  }
}
