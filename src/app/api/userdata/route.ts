import { NextRequest, NextResponse } from 'next/server';
import { getUserMetadata, updateUserMetadata } from '@/lib/userData';

export async function GET() {
  try {
    const data = await getUserMetadata(true);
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
      action !== 'removeCheck'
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
