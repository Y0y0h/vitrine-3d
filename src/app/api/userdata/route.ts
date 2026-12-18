import { NextRequest, NextResponse } from 'next/server';
import { getCachedFolderChildren } from '@/lib/drive';
import {
  ensureCheckedAncestorsComplete,
  getUserMetadata,
  updateUserMetadata,
} from '@/lib/userData';

export async function GET() {
  try {
    const [rawData, rootData] = await Promise.all([
      getUserMetadata(true),
      getCachedFolderChildren(),
    ]);
    const data = await ensureCheckedAncestorsComplete(
      rawData,
      rootData.entries.map((e) => e.id)
    );
    return NextResponse.json(data);
  } catch (error) {
    console.error('Erreur lecture _vitrine_data.json:', error);
    return new NextResponse(
      'Erreur lors de la lecture sur Google Drive',
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { action } = body;

    if (
      action !== 'toggleFavorite' &&
      action !== 'setFavorite' &&
      action !== 'removeFavorite' &&
      action !== 'setCheck' &&
      action !== 'removeCheck' &&
      action !== 'setCover' &&
      action !== 'removeCover'
    ) {
      return new NextResponse('Action invalide', { status: 400 });
    }

    const updated = await updateUserMetadata({
      action,
      item: body.item,
      id: body.id,
      name: body.name,
      date: body.date,
      ancestorIds: Array.isArray(body.ancestorIds) ? body.ancestorIds : [],
      comment: body.comment,
      folderId: body.folderId,
      imageId: body.imageId,
    });

    return NextResponse.json(updated);
  } catch (error) {
    console.error('Erreur mise à jour _vitrine_data.json:', error);
    return new NextResponse(
      'Erreur lors de la sauvegarde sur Google Drive',
      { status: 500 }
    );
  }
}
