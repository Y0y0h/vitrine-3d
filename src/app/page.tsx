import { getCachedFolderChildren } from '@/lib/drive';
import { getUserMetadata } from '@/lib/userData';
import { isDriveConfigured } from '@/lib/localConfig';
import VitrineClient from '@/components/VitrineClient';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const configured = isDriveConfigured();

  if (!configured) {
    return (
      <VitrineClient
        isConfigured={false}
        initialEntries={[]}
        initialUserData={{ favorites: [], checked: {} }}
      />
    );
  }

  try {
    const [rootData, userData] = await Promise.all([
      getCachedFolderChildren(),
      getUserMetadata(),
    ]);

    return (
      <VitrineClient
        isConfigured={true}
        initialEntries={rootData.entries}
        initialUserData={userData}
      />
    );
  } catch (error) {
    console.error('Erreur chargement initial HomePage:', error);
    return (
      <VitrineClient
        isConfigured={false}
        initialEntries={[]}
        initialUserData={{ favorites: [], checked: {} }}
      />
    );
  }
}