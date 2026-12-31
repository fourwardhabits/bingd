import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Modal, Pressable, View } from 'react-native';
import { invalidateAfterImport } from '@/features/collection/invalidate';
import { useLoggedCollection } from '@/features/collection/use-collection';
import { useTitleSearch } from '@/features/search/use-title-search';
import { posterUri } from '@/lib/images';
import { supabase } from '@/lib/supabase';
import { brand } from '@/ui/tokens/color';
import { AppHeader, Button, Screen, SearchField, Text } from '@/ui/components';
import { useTheme } from '@/ui/tokens';
import {
  anchors,
  broad,
  label,
  nextBatch,
  signal,
  type Kind,
  type Option,
  type Signal,
} from './quick-add';
import { empty, persist, restore, type Draft } from './quick-drafts';

const fields = 'id,tmdb_id,title,poster_path,release_date,genres,original_language';
const today = () => new Date().toISOString().slice(0, 10);
async function catalog(kind: Kind, start = 0) {
  const query = () =>
    supabase
      .from('media_items')
      .select(fields)
      .eq('kind', kind)
      .gt('tmdb_id', 0)
      .lte('release_date', today())
      .not('poster_path', 'is', null)
      .order('popularity', { ascending: false, nullsFirst: false })
      .order('id');
  const [opening, tail] = await Promise.all([
    start ? Promise.resolve({ data: [] }) : query().in('tmdb_id', anchors[kind]),
    start ? query().range(start, start + 999) : query().limit(1000),
  ]);
  if (tail.error) throw tail.error;
  return broad(kind, [...(opening.data ?? []), ...tail.data] as Option[]);
}
type Props = {
  user: string;
  kind: Kind;
  onClose: (added: number, skipped: number) => void;
  /** A direct route hosts the grid inline. Only a completed save opens its sheet. */
  onSaved?: (added: number, skipped: number) => void;
};
export function QuickAdd(props: Props) {
  const { user, kind, onClose } = props;
  const client = useQueryClient();
  const theme = useTheme();
  const [draft, setDraft] = useState<Draft | null>(null);
  // Native press events can arrive in a single render. A tap and an immediate
  // Save must both see the most recent selection, even before React commits.
  const latest = useRef<Draft | null>(null);
  const [query, setQuery] = useState('');
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [unavailable, setUnavailable] = useState<string[]>([]);
  const [frozen, setPages] = useState<Option[]>([]);
  const [missing, setMissing] = useState(new Set<string>());
  const working = useRef(false);
  const alive = useRef(true);
  const logged = useLoggedCollection(user);
  const list = useQuery({
    queryKey: ['quick-catalog', kind],
    queryFn: () => catalog(kind),
    staleTime: 3600000,
  });
  const search = useTitleSearch(query);
  const movies = kind === 'movie';
  useEffect(() => {
    alive.current = true;
    void restore(user, kind).then((d) => {
      if (alive.current) {
        latest.current = d;
        setDraft(d);
        if (d.items.length) setReview(true);
      }
    });
    return () => {
      alive.current = false;
    };
  }, [user, kind]);
  const { seen, history } = useMemo(() => {
    const entries = new Map<string, Signal>();
    for (const row of logged.data?.entries ?? []) {
      if ((row.kind === 'movie') !== movies) continue;
      entries.set(row.seriesId ?? row.mediaItemId, row);
    }
    return { seen: new Set(entries.keys()), history: [...entries.values()] };
  }, [logged.data, movies]);
  const picks = useMemo(
    () =>
      new Map(
        (draft?.items ?? [])
          .filter((t) => draft?.operation || !seen.has(t.id))
          .map((t) => [t.id, t]),
      ),
    [draft, seen],
  );
  const deeper = useQuery({
    queryKey: ['quick-catalog', kind, 1000],
    queryFn: () => catalog(kind, 1000),
    staleTime: 3600000,
    enabled:
      !!list.data &&
      !!logged.data &&
      list.data.length >= 1000 &&
      list.data.filter((t) => !seen.has(t.id)).length - frozen.length < 72,
  });
  const available = useMemo(
    () =>
      list.data &&
      Array.from(
        new Map([...list.data, ...(deeper.data ?? [])].map((t) => [t.id, t])).values(),
      ),
    [list.data, deeper.data],
  );
  const pages = useMemo(
    () =>
      frozen.length
        ? frozen
        : available && logged.data && draft
          ? nextBatch(
              available.filter((x) => !seen.has(x.id)),
              history,
              history.length > 5,
              { kind, catalog: available, seen, picks: [], drawn: [] },
            )
          : [],
    [frozen, available, logged.data, draft, history, seen, kind],
  );
  const pool = useMemo(() => {
    const drawn = new Set(pages.map((x) => x.id));
    return (available ?? []).filter((x) => !seen.has(x.id) && !drawn.has(x.id));
  }, [pages, available, seen]);
  const more = () => {
    if (!pool.length) return;
    const batch = nextBatch(
      pool,
      [...history, ...Array.from(picks.values(), signal)],
      pages.length > 0 || history.length > 5,
      { kind, catalog: available ?? [], seen, picks: [...picks.values()], drawn: pages },
    );
    setPages((prev) =>
      prev.length === frozen.length && pages.length ? [...pages, ...batch] : prev,
    );
  };
  const update = (d: Draft) => {
    latest.current = d;
    setDraft(d);
    void persist(user, kind, d.items.length ? d : null);
  };
  useEffect(() => {
    if (
      !draft ||
      draft.operation ||
      working.current ||
      !logged.data ||
      latest.current !== draft ||
      picks.size === draft.items.length
    )
      return;
    const reconciled = { ...draft, items: [...picks.values()] };
    latest.current = reconciled;
    void persist(user, kind, reconciled.items.length ? reconciled : null).then(() => {
      if (!alive.current || latest.current !== reconciled) return;
      setDraft(reconciled);
      if (!reconciled.items.length) setReview(false);
    });
  }, [draft, logged.data, picks, user, kind]);
  const locked = busy || !logged.data || !draft || !!draft.operation;
  const toggle = (item: Option) => {
    const current = latest.current;
    if (locked || working.current || !current || current.operation || seen.has(item.id)) return;
    const map = new Map(current.items.filter((t) => !seen.has(t.id)).map((t) => [t.id, t]));
    if (failure) {
      setFailure('');
      setUnavailable([]);
    }
    if (!map.delete(item.id)) map.set(item.id, item);
    update({ ...current, items: [...map.values()] });
    if (!map.size || !picks.size) setReview(false);
  };
  const close = (completed = false) => {
    if (!alive.current) return;
    alive.current = false;
    const d = latest.current ?? empty();
    // Counts belong to this visit. Keep unfinished picks and the exact
    // request ID for any batch whose outcome we don't know yet.
    if (d.added || d.skipped) {
      void persist(user, kind, d.items.length ? { ...d, added: 0, skipped: 0 } : null);
    }
    const report = completed && props.onSaved ? props.onSaved : onClose;
    report(d.added, d.skipped);
  };
  const save = async () => {
    const current = latest.current;
    if (!current || working.current || !logged.data) return;
    let d = {
      ...current,
      items: current.items.filter((t) => current.operation || !seen.has(t.id)),
    };
    if (!d.items.length) return;
    working.current = true;
    setBusy(true);
    setFailure('');
    setUnavailable([]);
    try {
      while (d.items.length) {
        const batch = d.items.slice(0, 200);
        const before = d;
        const op = d.operation ?? Crypto.randomUUID();
        d = { ...d, operation: op };
        latest.current = d;
        if (!(await persist(user, kind, d))) {
          if (alive.current) {
            // No request was sent. A new batch is still editable. A prior
            // unconfirmed request keeps its original receipt for retry.
            update(before);
            setFailure(
              'Couldn’t store your selections on this device. Free up space and retry.',
            );
          }
          return;
        }
        if (!alive.current) return;
        const { data, error } = await supabase.rpc('quick_add', {
          p_operation: op,
          p_kind: kind,
          p_ids: batch.map((t) => t.id),
          p_viewer: user,
        });
        if (!alive.current) return;
        if (error || !Array.isArray(data?.added)) {
          if (error?.code === '22023') {
            // A rejected request wrote nothing. Keep all picks editable
            // and offer to remove only titles the catalog can no longer accept.
            d = { ...d, operation: null };
            update(d);
            const valid = await supabase
              .from('media_items')
              .select('id')
              .eq('kind', kind)
              .lte('release_date', today())
              .in(
                'id',
                batch.map((t) => t.id),
              );
            if (!alive.current) return;
            if (!valid.error && valid.data) {
              const ids = new Set(valid.data.map((row) => row.id));
              const invalid = batch.filter((t) => !ids.has(t.id));
              if (invalid.length) {
                setReview(true);
                setUnavailable(invalid.map((t) => t.id));
                setFailure(
                  'Unavailable: ' +
                    invalid
                      .map((t) => t.title)
                      .slice(0, 2)
                      .join(', ') +
                    (invalid.length > 2 ? ' and ' + (invalid.length - 2) + ' more.' : '.'),
                );
                return;
              }
            }
          }
          throw Error('save');
        }
        d = {
          items: d.items.slice(batch.length),
          operation: null,
          added: d.added + data.added.length,
          skipped: d.skipped + batch.length - data.added.length,
        };
        latest.current = d;
      }
      close(true);
    } catch {
      if (alive.current) {
        update(d);
        setFailure(
          d.operation ? '' : 'Couldn’t add these titles. Check your selections or retry.',
        );
      }
    } finally {
      invalidateAfterImport(client);
      for (const key of [
        'recommendations',
        'onboarding-starter-movies',
        'my-scores',
        'log-state',
        'watch-history',
        'watch-count',
      ])
        void client.invalidateQueries({ queryKey: [key, user] });
      working.current = false;
      if (alive.current) setBusy(false);
    }
  };
  const [offset, setOffset] = useState(0);
  const scrollY = useRef(0);
  const searching = !!query.trim();
  const results = search.results.filter(
    (t) => t.kind === kind && t.release_date && t.release_date <= today() && !seen.has(t.id),
  );
  const reviewing = review && picks.size > 0;
  const rows = reviewing
    ? [...picks.values()]
    : searching
      ? results
      : pages.filter((t) => !seen.has(t.id));
  const error =
    deeper.isError ||
    logged.isError ||
    (!reviewing && (searching ? search.isError : list.isError));
  const pending =
    !draft ||
    logged.isPending ||
    deeper.isFetching ||
    (!reviewing && (searching ? search.isPending : list.isPending));
  const grid = (
      <Screen masthead includeBottomInset>
        <AppHeader
          back={{ onPress: () => close() }}
          right={
            picks.size > 0 ? (
              <Pressable
                accessibilityRole="button"
                disabled={busy}
                style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 }}
                onPress={() => {
                  if (!searching && !review) setOffset(scrollY.current);
                  setReview(!reviewing);
                }}
              >
                <Text variant="headline" style={{ color: brand.parchment }}>
                  {reviewing ? 'Browse' : 'Selected (' + picks.size + ')'}
                </Text>
              </Pressable>
            ) : undefined
          }
        />
        <View style={{ flex: 1, paddingHorizontal: 16, paddingTop: 12, gap: 10 }}>
          <Text variant="title1" heading="page" accessibilityRole="header">
            {movies ? 'Quick Add Movies' : 'Quick Add TV Shows'}
          </Text>
          <Text variant="callout" tone="secondary">
            {movies
              ? 'Tap movies you’ve seen. Rank them anytime.'
              : 'Tap shows you’ve watched, even if you haven’t finished them.'}
          </Text>
          {reviewing ? (
            draft?.operation || unavailable.length ? null : (
              <Button
                kind="secondary"
                label="Discard selections"
                disabled={busy}
                onPress={() => {
                  update({
                    ...empty(),
                    added: draft?.added ?? 0,
                    skipped: draft?.skipped ?? 0,
                  });
                  setReview(false);
                  setFailure('');
                }}
              />
            )
          ) : (
            <SearchField
              value={query}
              onChangeText={(text) => {
                if (!searching) setOffset(scrollY.current);
                setQuery(text);
              }}
              onClear={() => setQuery('')}
              placeholder={movies ? 'Search movies' : 'Search TV shows'}
              accessibilityLabel={movies ? 'Search movies' : 'Search TV shows'}
            />
          )}
          {error ? (
            <Button
              kind="secondary"
              label="Can’t load titles. Retry"
              onPress={() => {
                void logged.refetch();
                if (searching) search.retry();
                else {
                  void list.refetch();
                  if (deeper.isError) void deeper.refetch();
                }
              }}
            />
          ) : null}
          <FlatList
            key={reviewing ? 'review' : searching ? 'results' : 'catalog'}
            contentOffset={{ x: 0, y: searching || reviewing ? 0 : offset }}
            onScroll={(e) => {
              if (!reviewing && !searching) scrollY.current = e.nativeEvent.contentOffset.y;
            }}
            scrollEventThrottle={100}
            numColumns={3}
            data={rows}
            style={{ flex: 1 }}
            columnWrapperStyle={{ gap: 8 }}
            keyboardShouldPersistTaps="handled"
            keyExtractor={(r) => r.id}
            onEndReached={!reviewing && !searching ? more : undefined}
            onEndReachedThreshold={0.6}
            ListEmptyComponent={
              pending ? (
                <ActivityIndicator color={theme.semantic.action} />
              ) : error ? null : (
                <Text>
                  {searching
                    ? 'No matches. Try another title.'
                    : 'Search for more titles to add.'}
                </Text>
              )
            }
            renderItem={({ item }) => {
              const checked = picks.has(item.id);
              const name = item.title + ' (' + item.release_date?.slice(0, 4) + ')';
              const uri = posterUri(item.poster_path, 'card');
              return (
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked }}
                  accessibilityLabel={name}
                  disabled={locked}
                  onPress={() => toggle(item)}
                  style={{
                    width: '31.5%',
                    aspectRatio: 2 / 3,
                    marginBottom: 8,
                    borderRadius: 9,
                    overflow: 'hidden',
                    backgroundColor: theme.surface.raised,
                  }}
                >
                  {uri && !missing.has(item.id) ? (
                    <Image
                      source={{ uri }}
                      onError={() => setMissing((x) => new Set(x).add(item.id))}
                      style={{ flex: 1 }}
                    />
                  ) : (
                    <Text variant="footnote">{name}</Text>
                  )}
                  {checked ? (
                    <View
                      style={{
                        position: 'absolute',
                        top: 6,
                        right: 6,
                        width: 26,
                        height: 26,
                        borderRadius: 13,
                        backgroundColor: theme.semantic.action,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                      testID="quick-check"
                    >
                      <Ionicons name="checkmark" color={brand.parchment} size={19} />
                    </View>
                  ) : null}
                </Pressable>
              );
            }}
          />
          {!busy && (failure || draft?.operation) ? (
            <Text accessibilityRole="alert">
              {draft?.added ? draft.added + ' saved. ' : null}
              {failure || 'Retry to confirm your last save. You can also come back later.'}
            </Text>
          ) : null}
          {unavailable.length ? (
            <Button
              label={'Remove unavailable (' + unavailable.length + ')'}
              kind="secondary"
              onPress={() => {
                const d = latest.current;
                if (!d || working.current) return;
                const items = d.items.filter((t) => !unavailable.includes(t.id));
                update({ ...d, items });
                setUnavailable([]);
                setFailure('');
                if (!items.length) setReview(false);
              }}
            />
          ) : null}
          <Button
            label={
              busy
                ? 'Saving…'
                : draft?.operation
                  ? 'Retry save'
                  : picks.size
                    ? 'Add ' + picks.size + ' ' + label(kind, picks.size)
                    : movies
                      ? 'Select movies'
                      : 'Select TV shows'
            }
            disabled={!picks.size || busy || !logged.data}
            onPress={() => void save()}
          />
        </View>
      </Screen>
  );
  return props.onSaved ? grid : (
    <Modal visible animationType="slide" statusBarTranslucent onRequestClose={() => close()}>
      {grid}
    </Modal>
  );
}
