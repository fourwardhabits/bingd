import { Ionicons } from '@expo/vector-icons';
import { ComedyMark } from './ComedyMark';
import { FilterIconButton } from '@/ui/components/FilterIconButton';
import { useQueryClient } from '@tanstack/react-query';
import { Alert } from 'react-native';
import { tierName, orderedAwards, orders, type Order, bookMilestone } from './model';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Image, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { supabase } from '@/lib/supabase';
import { Sheet, PageBackHeader, SectionHeader, Text } from '@/ui/components';
import { createThemedStyles, useTheme } from '@/ui/tokens';
import type { ProfileAwardsProps } from '../ProfileAwards';
import { awardArt } from './assets';
import { album, featured, lookup, metals, progress, type Book, type Track } from './model';

function useBook(viewerId: string, userId: string) {
  return useQuery({
    queryKey: ['awards', viewerId, userId, 'v2', 'expanded'],
    enabled: !!viewerId && !!userId,
    staleTime: 30000,
    retry: 1,
    queryFn: async (): Promise<Book> => {
      const { data, error } = await supabase.rpc('award_book_v2', { p_user: userId });
      if (error || !data) throw error ?? new Error('Awards unavailable');
      return data;
    },
  });
}
export async function savePins(pins: string[]) {
  const { error } = await supabase.rpc('save_award_pins_v2', { p_keys: pins });
  if (error) throw error;
}
function Icon({ track, n, size }: { track: Track; n: number; size: number }) {
  if (track.key === 'lol-mode') return <ComedyMark tier={n} size={size} />;
  const key = track.key + '-' + (n === 0 ? 'locked' : track.tierKeys[n - 1]);
  return (
    <Image
      accessible={false}
      testID={'illustration-' + key}
      source={awardArt[key as keyof typeof awardArt]}
      resizeMode="contain"
      style={{ width: size, height: size }}
    />
  );
}
function Action({
  text,
  onPress,
  selected = false,
  disabled = false,
}: {
  text: string;
  onPress: () => void;
  selected?: boolean;
  disabled?: boolean;
}) {
  const s = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[s.action, selected && s.active, disabled && s.dim]}
    >
      <Text variant="callout" tone={selected ? 'inverse' : 'action'}>
        {text}
      </Text>
    </Pressable>
  );
}
function openAward(router: ReturnType<typeof useRouter>, user: string, key?: string) {
  router.push({ pathname: '/awards/book', params: { user, ...(key ? { key } : {}) } });
}
export function Display({ viewerId, userId, headingSize }: ProfileAwardsProps) {
  const { data } = useBook(viewerId, userId);
  const router = useRouter();
  const s = useStyles();
  const { width } = useWindowDimensions();
  const list = data ? featured(data) : [];
  const size = Math.min(62, Math.max(32, Math.floor((width - 64) / 5)));
  return (
    <View style={s.section}>
      <SectionHeader
        title="bingd. Awards"
        exactCase
        size={headingSize}
        editorial
        actionLabel="See all"
        onPressAction={() => openAward(router, userId)}
      />
      <View style={s.slots}>
        {list.map((a) => (
          <Pressable
            key={a.key}
            style={s.slot}
            accessibilityRole="button"
            accessibilityLabel={tierName(a, data!) + ', ' + metals[data!.earned[a.key]!]}
            onPress={() => openAward(router, userId, a.key)}
          >
            <Icon track={a} n={data!.earned[a.key]!} size={size} />
            <Text variant="caption" style={s.center}>
              {tierName(a, data!)}
            </Text>
          </Pressable>
        ))}
        {data && list.length === 0 ? (
          <Pressable style={s.action} onPress={() => openAward(router, userId)}>
            <Text tone="secondary">
              {viewerId === userId ? 'Explore your first award' : 'View awards'}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

export function FeaturedEditor({
  userId,
  draft,
  onChange,
  disabled,
}: {
  userId: string;
  draft?: string[];
  onChange: (keys: string[] | undefined) => void;
  disabled: boolean;
}) {
  const book = useBook(userId, userId);
  const s = useStyles();
  const [open, setOpen] = useState(false);
  const [replace, setReplace] = useState<Track | null>(null);
  const data = book.data;
  if (!data)
    return book.isError ? (
      <Action text="Retry loading awards" onPress={() => void book.refetch()} />
    ) : null;
  const pins = draft ?? data.pins;
  const preview = featured({ ...data, pins });
  const set = (keys: string[]) =>
    onChange(JSON.stringify(keys) === JSON.stringify(data.pins) ? undefined : keys);
  const choices = album.filter((a) => data.earned[a.key] && !pins.includes(a.key));
  return (
    <View style={s.section}>
      <SectionHeader
        title="Featured awards"
        editorial
        actionLabel={open ? 'Done' : 'Choose'}
        onPressAction={() => setOpen(!open)}
      />
      <View style={s.inset}>
        <Text variant="footnote" tone="secondary">
          {pins.length} of 5 pinned. Pins appear first. Other earned awards fill the row automatically.
        </Text>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          {Array.from({ length: 5 }, (_, i) => {
            const a = preview[i];
            return (
              <View
                key={i}
                style={[
                  s.card,
                  {
                    flex: 1,
                    padding: 2,
                    alignItems: 'center',
                    minHeight: 44,
                    justifyContent: 'center',
                  },
                ]}
              >
                {a ? (
                  <Icon track={a} n={data.earned[a.key] ?? 0} size={36} />
                ) : (
                  <Text tone="secondary">{i + 1}</Text>
                )}
              </View>
            );
          })}
        </View>
        <Sheet
          visible={open}
          fullPage
          onClose={() => {
            setOpen(false);
            setReplace(null);
          }}
          label="Featured awards"
        >
          <PageBackHeader
            title="Featured awards"
            onBack={() => {
              setOpen(false);
              setReplace(null);
            }}
            backLabel="Back to profile settings"
          />
          <ScrollView contentContainerStyle={s.page}>
            <Text>{pins.length} of 5 selected</Text>
            {replace && <Text>Choose a slot for {tierName(replace, data)}.</Text>}
            {pins.map((key, i) => {
              const a = lookup(key);
              if (!a) return null;
              return (
                <View style={s.row} key={key}>
                  <Icon track={a} n={data.earned[a.key] ?? 0} size={36} />
                  <Text style={s.fill}>
                    {i + 1}. {tierName(a, data)}
                  </Text>
                  {replace ? (
                    <Action
                      text="Replace"
                      onPress={() => {
                        set(pins.map((k) => (k === key ? replace.key : k)));
                        setReplace(null);
                      }}
                      disabled={disabled}
                    />
                  ) : (
                    <>
                      {i > 0 && (
                        <Action
                          text="Up"
                          onPress={() => {
                            const next = pins.slice();
                            next.splice(i, 1);
                            next.splice(i - 1, 0, key);
                            set(next);
                          }}
                          disabled={disabled}
                        />
                      )}
                      <Action
                        text="Unpin"
                        disabled={disabled}
                        onPress={() => set(pins.filter((k) => k !== key))}
                      />
                    </>
                  )}
                </View>
              );
            })}
            {replace ? (
              <Action text="Cancel" onPress={() => setReplace(null)} />
            ) : (
              <>
                {pins.length > 0 && (
                  <Action
                    text="Use automatic selection"
                    disabled={disabled}
                    onPress={() => set([])}
                  />
                )}
                {!choices.length && !pins.length && (
                  <Text>Your awards will appear here as you earn them.</Text>
                )}
                {choices.map((a) => (
                  <Pressable
                    key={a.key}
                    accessibilityRole="button"
                    accessibilityLabel={'Pin ' + tierName(a, data)}
                    disabled={disabled}
                    style={s.row}
                    onPress={() => (pins.length < 5 ? set([...pins, a.key]) : setReplace(a))}
                  >
                    <Icon track={a} n={data.earned[a.key]!} size={38} />
                    <Text style={s.fill}>{tierName(a, data)}</Text>
                    <Text tone="action">+ Pin</Text>
                  </Pressable>
                ))}
              </>
            )}
          </ScrollView>
          <View style={{ paddingHorizontal: 16 }}>
            <Action
              text="Done"
              selected
              onPress={() => {
                setOpen(false);
                setReplace(null);
              }}
            />
          </View>
        </Sheet>
      </View>
    </View>
  );
}
export function Album({
  viewerId,
  userId,
  award,
}: {
  viewerId: string;
  userId: string;
  award?: string;
}) {
  const book = useBook(viewerId, userId);
  const router = useRouter();
  const client = useQueryClient();
  const own = viewerId === userId;
  const initialOrder: Order = own ? 'Default' : 'Earned first';
  const [order, sort] = useState<Order>(initialOrder);
  const [draft, setDraft] = useState<Order>(initialOrder);
  const [pending, setPending] = useState(false);
  const [replace, setReplace] = useState<Track | null>(null);
  const theme = useTheme();
  const [expanded, expand] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const s = useStyles();
  const { fontScale, width } = useWindowDimensions();
  const data = book.data;
  if (!data)
    return (
      <View style={s.inset}>
        {book.isError ? (
          <Action text="Retry loading awards" onPress={() => void book.refetch()} />
        ) : (
          <Text>Loading awards…</Text>
        )}
      </View>
    );
  const pins = data.pins;
  async function commit(keys: string[]) {
    if (!own || pending) return;
    setPending(true);
    try {
      await savePins(keys);
      setReplace(null);
      await client.invalidateQueries({ queryKey: ['awards', viewerId, userId] });
    } catch {
      Alert.alert('Could not save featured awards', 'Please try again.');
    } finally {
      setPending(false);
    }
  }
  function pin(a: Track) {
    if (!own || !data?.earned[a.key] || pending) return;
    const pinned = pins.includes(a.key);
    if (!pinned && pins.length >= 5) setReplace(a);
    else void commit(pinned ? pins.filter((k) => k !== a.key) : [...pins, a.key]);
  }
  if (replace)
    return (
      <ScrollView contentContainerStyle={s.page}>
        <Text variant="title2">Replace a featured award</Text>
        <Text>Choose which award to replace with {tierName(replace, data)}.</Text>
        {pins.map((key) => (
          <Action
            key={key}
            disabled={pending}
            text={lookup(key) ? tierName(lookup(key)!, data) : key}
            onPress={() => void commit(pins.map((k) => (k === key ? replace.key : k)))}
          />
        ))}
        <Action text="Cancel" onPress={() => setReplace(null)} />
      </ScrollView>
    );
  const track = award ? lookup(award) : undefined;
  if (track) {
    const n = data.earned[track.key] ?? 0;
    return (
      <ScrollView contentContainerStyle={s.page}>
        <View style={s.hero}>
          <View style={{ opacity: n ? 1 : 0.34 }}>
            <Icon track={track} n={n} size={140} />
          </View>
          <Text variant="title2" style={s.center}>
            {tierName(track, data)}
          </Text>

          {own && <Text tone="action">{progress(track, data)?.replaceAll(' / ', ' of ')}</Text>}
        </View>
        {own && n > 0 ? (
          <Action
            text={pins.includes(track.key) ? 'Unpin from profile' : 'Pin to profile'}
            disabled={pending}
            onPress={() => pin(track)}
          />
        ) : null}
        {track.titles.map((title, i) => (
          <View key={title} style={[s.card, s.row]}>
            <View
              style={{ width: 58, height: 58, alignItems: 'center', justifyContent: 'center' }}
              accessible
              accessibilityLabel={metals[i + 1] + (n > i ? ' earned' : ' locked')}
            >
              {n > i ? (
                <Icon track={track} n={i + 1} size={58} />
              ) : (
                <Ionicons name="lock-closed-outline" size={26} color={theme.text.tertiary} />
              )}
            </View>
            <View style={s.fill}>
              <Text variant="caption" tone="secondary">
                {metals[i + 1]}
                {n > i ? '  ✓' : ''}
              </Text>
              <Text variant="headline">{title}</Text>
              <Text variant="footnote">{bookMilestone(track, i, data)}</Text>
            </View>
          </View>
        ))}
      </ScrollView>
    );
  }
  const list = orderedAwards(data, order);
  return (
    <ScrollView contentContainerStyle={s.page}>
      <View style={s.row}>
        <Text variant="title2" heading="section" accessibilityRole="header" style={s.fill}>
          bingd Awards ({list.filter((a) => !!data.earned[a.key]).length})
        </Text>
        <FilterIconButton
          accessibilityLabel="Sort awards"
          activeCount={0}
          onPress={() => {
            expand(false);
            setDraft(order);
            setSelecting(!selecting);
          }}
        />
      </View>
      {selecting ? (
        <View style={[s.card, { gap: 10 }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            accessibilityLabel={'Sort, ' + draft}
            testID="inline-sort-row"
            style={{
              borderRadius: 22,
              backgroundColor: theme.surface.sunken,
              minHeight: 44,
              paddingHorizontal: 14,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
            }}
            onPress={() => expand(!expanded)}
          >
            <Text tone="action" variant="footnote">
              Sort
            </Text>
            <Text style={s.fill}>{draft}</Text>
            <Text>{expanded ? '⌃' : '⌄'}</Text>
          </Pressable>
          {expanded &&
            orders.map((name) => (
              <Pressable
                key={name}
                accessibilityRole="radio"
                accessibilityState={{ checked: name === draft }}
                style={{ minHeight: 44, justifyContent: 'center' }}
                onPress={() => {
                  setDraft(name);
                  expand(false);
                }}
              >
                <Text tone={name === draft ? 'action' : 'primary'}>{name}</Text>
              </Pressable>
            ))}
          <View style={s.row}>
            <View style={s.fill}>
              <Action
                text="Reset"
                onPress={() => {
                  setDraft(initialOrder);
                  expand(false);
                }}
              />
            </View>
            <View style={s.fill}>
              <Action
                text="Apply"
                selected
                onPress={() => {
                  sort(draft);
                  setSelecting(false);
                }}
              />
            </View>
          </View>
        </View>
      ) : null}
      <View style={s.wrap}>
        {list.map((a) => {
          const n = data.earned[a.key] ?? 0;
          return (
            <Pressable
              key={a.key}
              style={[
                s.card,
                s.tile,
                { width: fontScale > 1.25 || width < 340 ? '100%' : '48%' },
              ]}
              accessibilityRole="button"
              accessibilityLabel={
                own ? undefined : tierName(a, data) + ', ' + (n ? metals[n] : 'Locked')
              }
              onLongPress={own && n ? () => pin(a) : undefined}
              onPress={() => openAward(router, userId, a.key)}
            >
              <View style={{ opacity: n ? 1 : 0.34 }}>
                <Icon track={a} n={n} size={84} />
              </View>
              <Text variant="headline" style={s.center}>
                {tierName(a, data!)}
              </Text>
              {own ? (
                <Text variant="caption" tone="secondary" style={s.center}>
                  {(progress(a, data) ?? '').replace('  ·  ', '\n')}
                </Text>
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}
const useStyles = createThemedStyles((t) => ({
  section: { paddingTop: 24, gap: 8 },
  slots: { flexDirection: 'row', paddingHorizontal: t.layout.gutter, gap: 4 },
  slot: { flexBasis: '20%', flexShrink: 1, alignItems: 'center', gap: 4 },
  center: { textAlign: 'center' },
  fill: { flex: 1 },
  inset: { paddingHorizontal: t.layout.gutter, gap: 10 },
  page: { padding: 16, gap: 12, paddingBottom: 48 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  hero: { alignItems: 'center', gap: 8, paddingVertical: 16 },
  group: { gap: 8, marginTop: 8 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between' },
  tile: { alignItems: 'center', gap: 4 },
  card: {
    backgroundColor: t.surface.raised,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: t.border.hairline,
  },
  action: {
    paddingHorizontal: 12,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: t.border.hairline,
  },
  active: { backgroundColor: t.semantic.action },
  dim: { opacity: 0.5 },
}));
