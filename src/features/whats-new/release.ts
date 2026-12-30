import type { ComponentProps } from 'react';
import type { Ionicons } from '@expo/vector-icons';
import type { Href } from 'expo-router';

/**
 * **What's new in this release** (§25, as kept by §65's release boundary).
 *
 * One release id. An account that has seen this release's notes is not shown them again
 * on this device; the next release's id shows them once more.
 */
export const WHATS_NEW_RELEASE = '65';

export type WhatsNewItem = {
  id: string;
  icon: ComponentProps<typeof Ionicons>['name'];
  title: string;
  body: string;
  /** Where "Show me" goes. Kept with the item whether or not it is shown. */
  href?: Href;
  /**
   * **Only verified features are shown.** `pending` keeps an item, and its link, here and
   * out of sight until what it needs is in place, so it is switched on by a status rather
   * than rewritten.
   */
  status: 'verified' | 'pending';
  /** Why a pending item is waiting, for the register. Never shown. */
  waitingFor?: string;
};

export const WHATS_NEW: readonly WhatsNewItem[] = [
  {
    id: 'search',
    icon: 'search-outline',
    title: 'A new Search',
    body: 'Recent searches, Popular and categories wait under the search field.',
    href: '/(tabs)/log',
    status: 'verified',
  },
  {
    id: 'group-picks',
    icon: 'people-outline',
    title: 'Find for a Group',
    body: 'Search your friends, pick a group, and come back to the same results.',
    href: '/group-picks',
    status: 'verified',
  },
  {
    id: 'profile-cover',
    icon: 'image-outline',
    title: 'A cover for your profile',
    body: 'Choose one of your titles as the backdrop at the top of your profile.',
    href: '/(tabs)/profile',
    status: 'pending',
    waitingFor: 'The profile cover migration (03-L2) on the backend this build talks to.',
  },
];

/** What the notes show: the verified items, in order. */
export const shownItems = (items: readonly WhatsNewItem[] = WHATS_NEW) =>
  items.filter((item) => item.status === 'verified');
