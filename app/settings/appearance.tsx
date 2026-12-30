import { Redirect } from 'expo-router';

/** Old bookmarks return to Settings without opening a picker or changing stored data. */
export default function AppearanceScreen() {
  return <Redirect href="/settings" />;
}
