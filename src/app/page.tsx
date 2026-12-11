import { cookies } from 'next/headers';
import { getCachedFolderChildren, BrowseEntry } from '@/lib/drive';
import { getUserMetadata, UserMetadata } from '@/lib/userData';
import VitrineClient from '@/components/VitrineClient';

export default async function HomePage() {
  const cookieStore = await cookies();
  const isAuthenticated = cookieStore.get('vitrine_auth')?.value === 'authenticated';

  let rootEntries: BrowseEntry[] = [];
  let initialUserData: UserMetadata = { favorites: [], checked: {} };

  if (isAuthenticated) {
    try {
      const [rootData, userData] = await Promise.all([
        getCachedFolderChildren(),
        getUserMetadata(),
      ]);
      rootEntries = rootData.entries;
      initialUserData = userData;
    } catch (error) {
      console.error('Erreur chargement initial:', error);
    }
  }

  return (
    <VitrineClient
      isAuthenticated={isAuthenticated}
      initialEntries={rootEntries}
      initialUserData={initialUserData}
    />
  );
}