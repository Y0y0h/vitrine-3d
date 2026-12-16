import { NextRequest, NextResponse } from 'next/server';
import {
  getDriveConfig,
  isDriveConfigured,
  saveDriveConfig,
  clearJsonCache,
} from '@/lib/localConfig';

export async function GET() {
  const configured = isDriveConfigured();
  const cfg = getDriveConfig();
  return NextResponse.json({
    configured,
    clientEmail: cfg.clientEmail,
    privateKey: cfg.privateKey,
    folderId: cfg.folderId,
  });
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { clientEmail, privateKey, folderId } = body;

    if (!clientEmail || !privateKey || !folderId) {
      return new NextResponse(
        'Tous les champs (Email, Clé privée, ID du dossier) sont requis.',
        { status: 400 }
      );
    }

    saveDriveConfig({ clientEmail, privateKey, folderId });
    clearJsonCache();

    return NextResponse.json({ saved: true });
  } catch (error) {
    console.error('Erreur sauvegarde config locale:', error);
    return new NextResponse('Erreur lors de la sauvegarde', { status: 500 });
  }
}