import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import {
  getUserMetadata,
  saveUserMetadata,
  FavoriteItem,
} from '@/lib/userData';

async function checkAuth() {
  const cookieStore = await cookies();
  return cookieStore.get('vitrine_auth')?.value === 'authenticated';
}

export async function GET() {
  if (!(await checkAuth())) {
    return new NextResponse('Non autorisé', { status: 401 });
  }
  const data = await getUserMetadata();
  return NextResponse.json(data);
}

export async function POST(request: NextRequest) {
  if (!(await checkAuth())) {
    return new NextResponse('Non autorisé', { status: 401 });
  }

  try {
    const body = await request.json();
    const current = await getUserMetadata();

    if (body.action === 'toggleFavorite') {
      const item: FavoriteItem = body.item;
      const exists = current.favorites.some((f) => f.id === item.id);
      if (exists) {
        current.favorites = current.favorites.filter((f) => f.id !== item.id);
      } else {
        current.favorites.unshift({
          ...item,
          addedAt: new Date().toISOString().split('T')[0],
        });
      }
      await saveUserMetadata(current);
      return NextResponse.json(current);
    }

    if (body.action === 'setCheck') {
      const { id, name, date, ancestorIds } = body as {
        id: string;
        name: string;
        date: string;
        ancestorIds?: string[];
      };
      current.checked[id] = { id, name, date, ancestorIds };
      await saveUserMetadata(current);
      return NextResponse.json(current);
    }

    if (body.action === 'removeCheck') {
      const { id } = body as { id: string };
      delete current.checked[id];
      await saveUserMetadata(current);
      return NextResponse.json(current);
    }

    return new NextResponse('Action invalide', { status: 400 });
  } catch (error: unknown) {
    const err = error as { message?: string; response?: { data?: unknown } };
    const detail = err?.response?.data
      ? JSON.stringify(err.response.data)
      : err?.message || String(error);
    console.error('Erreur détaillée Google Drive:', detail);
    return new NextResponse(`Erreur Google Drive : ${detail}`, { status: 500 });
  }
}