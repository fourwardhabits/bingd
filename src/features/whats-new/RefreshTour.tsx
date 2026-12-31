import { editorial } from '@/ui/tokens/color';
import { useIsFocused, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Modal, View, ScrollView, Image, AccessibilityInfo } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '@/lib/supabase';
import { Button, Text } from '@/ui/components';
import { useReducedMotion } from '@/ui/motion';
import { useTheme } from '@/ui/tokens';
import { HONEY } from '@/ui/tokens/wine';

const cards = [
  {
    title: 'Find your next watch',
    image: require('./screens/search.jpg'),
    alt: 'Action on Rails and Behind the Camera in Search',
    body: 'Open Search to browse eight rotating categories. Tap a category to see the movies and shows inside.',
  },
  {
    title: 'Keep a thought for yourself',
    image: require('./screens/notes.jpg'),
    alt: 'The bingd review and Private note options when logging a watch',
    body: 'Share a bingd review and keep a private note for yourself. Each rewatch gets its own entry.',
  },
  {
    title: 'Give your profile a cover',
    image: require('./screens/cover.jpg'),
    alt: 'A profile cover showing a scene from Ratatouille',
    body: 'In Edit Profile, tap Edit cover image. Choose a favorite title and save to put a scene above your name.',
  },
  {
    title: 'Show off your awards',
    image: require('./screens/awards.jpg'),
    alt: 'Five featured awards on a profile',
    body: 'Open Awards from your profile to track your progress. Pin up to five favorites to show them on your profile.',
  },
] as const;

const introducedThisLaunch = new Set<string>();

// A claim can finish while Home is covered. Keep that answer for the
// next eligible focus instead of asking the server to claim it twice.
type Intro = 'tour' | 'quick' | 'none';
const outstanding = new Map<string, Promise<Intro>>();
async function claimIntro(userId: string): Promise<Intro> {
  const { data, error } = await supabase.rpc('claim_refresh21', { p_viewer: userId });
  if (error) throw error;
  if (data === true) return 'tour';
  if (data !== false || introducedThisLaunch.has(userId)) return 'none';
  const claim = await supabase.rpc('claim_quick_add', { p_viewer: userId, p_dismiss: false });
  if (claim.error) throw claim.error;
  return claim.data === true ? 'quick' : 'none';
}

export function RefreshTour({ userId, pendingLink }: { userId: string; pendingLink: boolean }) {
  return HONEY ? <Returning key={userId} userId={userId} pendingLink={pendingLink} /> : null;
}
// The server atomically claims this release per account. An offline launch or
// ambiguous response never guesses eligibility from a missing local preference.
function Returning({ userId, pendingLink }: { userId: string; pendingLink: boolean }) {
  const router = useRouter();
  const [quick, setQuick] = useState(false);
  const focused = useIsFocused();
  const [show, setShow] = useState(false);
  const resolved = useRef(false);
  const heldForLink = useRef(pendingLink);
  const [index, setIndex] = useState(0);
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const card = cards[index]!;
  useEffect(() => {
    if (pendingLink) heldForLink.current = true;
    if (!focused) heldForLink.current = false;
    if (!focused || pendingLink || heldForLink.current) {
      setShow(false);
      return;
    }
    if (resolved.current) return;
    let active = true;
    const timer = setTimeout(async () => {
      const pending = outstanding.get(userId) ?? claimIntro(userId);
      outstanding.set(userId, pending);
      try {
        const intro = await pending;
        if (!active || outstanding.get(userId) !== pending) return;
        outstanding.delete(userId);
        resolved.current = true;
        if (intro === 'tour') introducedThisLaunch.add(userId);
        setQuick(intro === 'quick');
        setShow(intro !== 'none');
      } catch {
        if (outstanding.get(userId) === pending) outstanding.delete(userId);
      }
    }, 350);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [userId, focused, pendingLink]);
  useEffect(() => {
    if (show && !quick)
      AccessibilityInfo.announceForAccessibility?.(
        `What's new, ${index + 1} of ${cards.length}. ${card.title}`,
      );
  }, [show, index, card, quick]);
  if (!show || !focused || pendingLink) return null;
  if (quick)
    return (
      <Modal
        visible
        transparent
        onRequestClose={() => setShow(false)}
        animationType={reduced ? 'none' : 'fade'}
      >
        <View
          style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(28,16,22,0.5)' }}
        >
          <ScrollView
            style={{
              flexGrow: 0,
              backgroundColor: theme.surface.base,
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
            }}
            contentContainerStyle={{ padding: 24, paddingBottom: insets.bottom + 20, gap: 12 }}
          >
            <Text variant="headline" tone="action">
              What’s new
            </Text>
            <Text variant="title1" accessibilityRole="header">
              Add movies and TV shows you’ve seen
            </Text>
            <Text>
              Tap posters to build your collection. Rank your picks whenever you’re ready.
            </Text>
            <Text variant="footnote" tone="secondary">
              Settings → Manage Collection
            </Text>
            <Button
              label="Try Quick Add"
              onPress={() => {
                setShow(false);
                router.push('/settings/import');
              }}
            />
            <Button label="Got it" kind="secondary" onPress={() => setShow(false)} />
          </ScrollView>
        </View>
      </Modal>
    );
  const back = () => setIndex(Math.max(0, index - 1));
  const last = index === cards.length - 1;
  return (
    <Modal
      visible
      transparent
      statusBarTranslucent
      onRequestClose={back}
      animationType={reduced ? 'none' : 'fade'}
    >
      <View
        style={{
          flex: 1,
          justifyContent: 'flex-end',
          backgroundColor: 'rgba(28,16,22,0.5)',
          paddingTop: insets.top + 12,
        }}
      >
        <View
          accessibilityViewIsModal
          style={{
            maxHeight: '100%',
            backgroundColor: theme.surface.base,
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            padding: 20,
            paddingBottom: insets.bottom + 18,
            gap: 12,
          }}
        >
          <Text variant="headline" tone="action">
            What’s new · {index + 1} of {cards.length}
          </Text>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {cards.map((item, i) => (
              <View
                key={item.title}
                style={{
                  flex: 1,
                  height: 4,
                  borderRadius: 2,
                  backgroundColor: i <= index ? theme.semantic.action : theme.border.strong,
                }}
              />
            ))}
          </View>
          <ScrollView
            key={index}
            style={{ flexShrink: 1 }}
            contentContainerStyle={{ gap: 12, paddingVertical: 8 }}
          >
            <View
              style={{
                width: '100%',
                aspectRatio: 2.4,
                backgroundColor: editorial.tourPaper,
                borderRadius: 14,
                overflow: 'hidden',
                justifyContent: 'center',
              }}
            >
              <Image
                source={card.image}
                accessible
                accessibilityLabel={card.alt}
                resizeMode="contain"
                style={{ width: '100%', height: '100%' }}
              />
            </View>
            <Text variant="title1" accessibilityRole="header">
              {card.title}
            </Text>
            <Text tone="secondary">{card.body}</Text>
          </ScrollView>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {index > 0 ? (
              <View style={{ flex: 1 }}>
                <Button kind="secondary" label="Back" onPress={back} />
              </View>
            ) : null}
            <View style={{ flex: 1 }}>
              <Button
                label={last ? 'Done' : 'Next'}
                onPress={() => (last ? setShow(false) : setIndex(index + 1))}
              />
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}
