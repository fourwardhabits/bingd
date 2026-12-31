import { useQueryClient } from '@tanstack/react-query';
import { useNavigation, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Keyboard, Platform, ScrollView, View } from 'react-native';
import { track } from '@/lib/analytics';
import { supabase } from '@/lib/supabase';
import { Button, Sheet, Text } from '@/ui/components';
import { QuickAdd } from './QuickAdd';
import { label, type Kind } from './quick-add';
import { clearVisit, rememberSave, type Saved } from './quick-visit';

type Result = Saved & { kind: Kind; added: number; skipped: number };

export function DirectQuickAdd({ user, kind }: { user: string; kind: Kind }) {
  const router = useRouter();
  const client = useQueryClient();
  const navigation = useNavigation();
  const recorded = useRef(false);
  const [result, setResult] = useState<Result | null>(null);
  const [visible, setVisible] = useState(true);
  const afterDismiss = useRef<(() => void) | null>(null);
  const [started] = useState(() => Date.now());
  const media = kind === 'movie' ? 'movie' : 'tv_series';

  useEffect(() => {
    track({
      name: 'quick_add_opened',
      props: { surface: 'settings', media_kind: media, list_version: 1 },
    });
    void Promise.resolve(
      supabase.rpc('claim_quick_add', { p_viewer: user, p_dismiss: true }),
    ).catch(() => {});
  }, [media, user]);

  const leave = () => (router.canGoBack() ? router.back() : router.replace('/settings'));
  const record = useCallback((applied: number) => {
    if (recorded.current) return;
    recorded.current = true;
    track({
      name: 'quick_add_closed',
      props: {
        surface: 'settings',
        media_kind: media,
        list_version: 1,
        applied,
        elapsed_seconds: Math.max(0, Math.round((Date.now() - started) / 1000)),
      },
    });
  }, [media, started]);
  // System Back and swipe-back bypass the grid button. Unfinished batches
  // keep their draft and receipt for the next attempt.
  useEffect(
    () => navigation.addListener('beforeRemove', () => record(0)),
    [navigation, record],
  );
  const navigate = () => {
    const action = afterDismiss.current;
    afterDismiss.current = null;
    action?.();
  };
  const finish = (rank: boolean) => {
    if (!result || afterDismiss.current || !visible) return;
    afterDismiss.current = rank
      ? () => {
          clearVisit(client, user);
          router.replace(
            result.movie > 0
              ? '/rank-session?medium=movies&start=backlog'
              : '/rank-session?medium=tv_shows&start=backlog',
          );
        }
      : leave;
    setVisible(false);
    // Wait for UIKit to release the presented controller before replacing the route.
    if (Platform.OS !== 'ios') navigate();
  };

  return (
    <>
      <View
        style={{ flex: 1 }}
        pointerEvents={result ? 'none' : 'auto'}
        accessibilityElementsHidden={!!result}
        importantForAccessibility={result ? 'no-hide-descendants' : 'auto'}
      >
        <QuickAdd
          user={user}
          kind={kind}
          onClose={(added) => {
            record(added);
            leave();
          }}
          onSaved={(added, skipped) => {
            Keyboard.dismiss();
            record(added);
            const counts = added
              ? rememberSave(client, user, kind, added)
              : { movie: 0, series: 0 };
            setResult({ ...counts, kind, added, skipped });
          }}
        />
      </View>
      {result && (
        <SavedSheet result={result} visible={visible} onDismissed={navigate} finish={finish} />
      )}
    </>
  );
}

function SavedSheet({
  result,
  visible,
  onDismissed,
  finish,
}: {
  result: Result;
  visible: boolean;
  onDismissed: () => void;
  finish: (rank: boolean) => void;
}) {
  const { movie, series, skipped, kind, added } = result;
  const mixed = movie > 0 && series > 0;
  const amount = (kind: Kind) => result[kind] + ' ' + label(kind, result[kind]);
  const title =
    added === 0
      ? 'Already in your collection'
      : added + ' ' + label(kind, added) + ' added';
  return (
    <Sheet
      visible={visible}
      draggable
      label={title}
      onClose={() => finish(false)}
      onDismissed={onDismissed}
    >
      <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ padding: 20, gap: 12 }}>
        <Text variant="title2" accessibilityRole="header">
          {title}
        </Text>
        {added > 0 ? (
          <Text tone="secondary">
            {mixed
              ? 'This visit, you added ' +
                amount('movie') +
                ' and ' +
                amount('series') +
                '. Movies come first.'
              : added === 1
                ? 'It’s in your collection and ready to rank.'
                : 'They’re in your collection and ready to rank.'}
          </Text>
        ) : null}
        {skipped > 0 && added > 0 ? (
          <Text tone="secondary">{skipped} already in your collection</Text>
        ) : null}
        {added > 0 ? <Button label="Start ranking" onPress={() => finish(true)} /> : null}
        <Button
          label="Done"
          kind={added ? 'secondary' : 'primary'}
          onPress={() => finish(false)}
        />
      </ScrollView>
    </Sheet>
  );
}
