import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { updateUserMetadata } from '@/lib/userData';

export async function POST(request: NextRequest) {
  const cookieStore = await cookies();
  const isAuthenticated =
    cookieStore.get('vitrine_auth')?.value === 'authenticated';

  if (!isAuthenticated) {
    return new NextResponse('Non autorisé', { status: 401 });
  }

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