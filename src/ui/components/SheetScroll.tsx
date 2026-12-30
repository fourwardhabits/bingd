import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';

import { createThemedStyles } from '../tokens';

/**
 * **A sheet's words that scroll, and its actions that stay in reach** (C17).
 *
 * A structured sheet (one with a `footer`) gives its content the room left after its
 * handle and footer, and lets it shrink. A plain View there does not scroll: at 390×850 the
 * What's new footer overlapped its fourth entry, and at 320pt with 1.6× text the offer lost
 * content under Continue and Skip. The body here is the sheet's scroll region, heading
 * included, `flexShrink: 1` so it gives way to the footer and scrolls to its last line.
 * Both parts take the page gutter at the sides. The footer sits outside the scroll, so
 * however large the text, the actions are never scrolled away. The sheet pays the bottom
 * safe area under the footer.
 */
export function SheetScrollBody({
  children,
  testID,
}: {
  children: ReactNode;
  testID?: string;
}) {
  const styles = useStyles();
  return (
    <ScrollView
      testID={testID}
      style={styles.scroll}
      contentContainerStyle={styles.body}
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  );
}

export function SheetActions({ children, testID }: { children: ReactNode; testID?: string }) {
  const styles = useStyles();
  return (
    <View testID={testID} style={styles.actions}>
      {children}
    </View>
  );
}

const useStyles = createThemedStyles((theme) => ({
  scroll: { flexShrink: 1, minHeight: 0 },
  body: {
    gap: theme.space[3],
    paddingHorizontal: theme.layout.gutter,
    paddingTop: theme.space[2],
    paddingBottom: theme.space[4],
  },
  actions: {
    gap: theme.space[2],
    paddingHorizontal: theme.layout.gutter,
    paddingTop: theme.space[3],
    paddingBottom: theme.space[2],
  },
}));
