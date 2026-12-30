import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';

import { createThemedStyles } from '@/ui/tokens';

import type { ProfileCover as Cover } from './use-profile-cover';

/** The backdrop's height. */
export const COVER_HEIGHT = 208;
/** Preview 12's card overlap, kept for reference by the earlier layout's tests; unused (§68). */
export const COVER_OVERLAP = 48;
/**
 * **The avatar alone meets the cover** (§68 C). Preview 12 laid a raised card 48pt over a
 * top-aligned image and two translucent bands (25% and 60%), leaving 128pt of the 176 clear.
 * Now nothing covers the image: it is centred in the whole visible area, and only the
 * avatar rises this far onto its lower edge. The identity sits on the page.
 */
export const AVATAR_MEET = 24;

export type ProfileCoverProps = {
  cover: Pick<Cover, 'uri' | 'source'>;
};

/**
 * **The taller backdrop under the shared header** (§65.2 #04, new layout only).
 *
 * Chosen art, else automatic art (`useProfileCover`), else a neutral panel: never an empty
 * box and never a guess. The avatar is not drawn here: the cover and the photo are
 * independent, and the identity below carries the photo (or its initials). The art is
 * decoration, so a screen reader skips it, and nothing on it can be pressed: the owner
 * chooses it from Edit profile (§68, Suraj's U4 review), so the profile has one edit action.
 */
export function ProfileCover({ cover }: ProfileCoverProps) {
  const styles = useStyles();
  return (
    <View style={styles.wrap} testID="profile-cover">
      {cover.uri ? (
        <>
          <Image
            source={{ uri: cover.uri }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            contentPosition="center"
            transition={150}
            accessible={false}
            testID="profile-cover-art"
          />
        </>
      ) : (
        <View
          style={[StyleSheet.absoluteFill, styles.neutral]}
          testID="profile-cover-neutral"
        />
      )}
    </View>
  );
}

const useStyles = createThemedStyles((theme) => ({
  wrap: { height: COVER_HEIGHT, overflow: 'hidden' },
  neutral: { backgroundColor: theme.surface.sunken },
}));
