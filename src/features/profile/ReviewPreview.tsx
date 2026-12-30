import { useRef, useState, type ReactNode } from 'react';
import { FlatList, Platform } from 'react-native';
import { PageBackHeader, SectionHeader, Sheet } from '@/ui/components';
import type { ProfileNote } from './use-public-profile';

export function ReviewPreview({
  entries,
  children,
}: {
  entries: ProfileNote[];
  children: (entry: ProfileNote, leave: (action: () => void) => void) => ReactNode;
}) {
  const [all, setAll] = useState(false);
  const pending = useRef<(() => void) | null>(null);
  const more = entries.length > 5;
  function leaveSheet(action: () => void) {
    if (Platform.OS !== 'ios') {
      setAll(false);
      requestAnimationFrame(() => action());
      return;
    }
    pending.current = action;
    setAll(false);
  }
  function dismissed() {
    const action = pending.current;
    pending.current = null;
    action?.();
  }
  return (
    <>
      <SectionHeader
        title="Reviews"
        size="large"
        editorial
        actionLabel={more ? 'See all' : undefined}
        onPressAction={more ? () => setAll(true) : undefined}
      />
      {entries.slice(0, 5).map((entry) => children(entry, (action) => action()))}
      <Sheet
        label="Reviews"
        fullPage
        visible={all}
        onClose={() => setAll(false)}
        onDismissed={dismissed}
      >
        <PageBackHeader
          title="Reviews"
          onBack={() => setAll(false)}
          backLabel="Back to profile"
        />
        {all && (
          <FlatList
            accessibilityLabel={entries.length + ' reviews'}
            testID="all-reviews"
            data={entries}
            keyExtractor={(item) => item.id}
            renderItem={({ item }) => <>{children(item, leaveSheet)}</>}
            initialNumToRender={8}
          />
        )}
      </Sheet>
    </>
  );
}
