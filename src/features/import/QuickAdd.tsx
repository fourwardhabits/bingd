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
import { Button, Screen, SearchField, Text } from '@/ui/components';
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

const fields = 'id,title,poster_path,release_date,genres,original_language';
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
    start ? Promise.resolve({ data: [] }) : query().in('title', anchors[kind]),
    start ? query().range(start, start + 999) : query().limit(1000),
  ]);
  if (tail.error) throw tail.error;
  return broad(kind, [...(opening.data ?? []), ...tail.data] as Option[]);
}
type Props = { user: string; kind: Kind; onClose: (added: number, skipped: number) => void };
export function QuickAdd(props: Props) {
  const { user, kind, onClose } = props;
  const client = useQueryClient();
  const theme = useTheme();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [query, setQuery] = useState('');
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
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
            )
          : [],
    [frozen, available, logged.data, draft, history, seen],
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
    );
    setPages((prev) =>
      prev.length === frozen.length && pages.length ? [...pages, ...batch] : prev,
    );
  };
  const update = (d: Draft) => {
    setDraft(d);
    void persist(user, kind, d.items.length ? d : null);
  };
  const locked = busy || !logged.data || !draft || !!draft.operation;
  const toggle = (item: Option) => {
    if (locked || working.current) return;
    const map = new Map(picks);
    if (!map.delete(item.id)) map.set(item.id, item);
    update({ ...(draft ?? empty()), items: [...map.values()] });
    if (!map.size) setReview(false);
  };
  const save = async () => {
    if (!draft || working.current || !picks.size) return;
    working.current = true;
    setBusy(true);
    setFailed(false);
    let d = { ...draft, items: [...picks.values()] };
    try {
      while (d.items.length) {
        const batch = d.items.slice(0, 200);
        const op = d.operation ?? Crypto.randomUUID();
        d = { ...d, operation: op };
        await persist(user, kind, d);
        if (!alive.current) return;
        const { data, error } = await supabase.rpc('quick_add', {
          p_operation: op,
          p_kind: kind,
          p_ids: batch.map((t) => t.id),
          p_viewer: user,
        });
        if (error || !Array.isArray(data?.added)) {
          if (error?.code === '22023') d = { ...d, operation: null };
          throw Error('save');
        }
        d = {
          items: d.items.slice(batch.length),
          operation: null,
          added: d.added + data.added.length,
          skipped: d.skipped + batch.length - data.added.length,
        };
        if (!alive.current) return;
        await persist(user, kind, d.items.length ? d : null);
      }
      if (alive.current) onClose(d.added, d.skipped);
    } catch {
      if (alive.current) {
        update(d);
        setFailed(true);
      }
    } finally {
      invalidateAfterImport(client);
      for (const key of ['ranking-backlog', 'recommendations', 'onboarding-starter-movies'])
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
  return (
    <Modal
      visible
      animationType="slide"
      onRequestClose={() => {
        if (!working.current) onClose(0, 0);
      }}
    >
      <Screen includeBottomInset>
        <View style={{ flex: 1, paddingHorizontal: 16, gap: 10 }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <Button
              label="Back"
              kind="secondary"
              size="sm"
              disabled={busy}
              onPress={() => onClose(0, 0)}
            />
            {picks.size > 0 ? (
              <Button
                size="sm"
                kind="secondary"
                disabled={busy}
                label={reviewing ? 'Browse' : 'Selected (' + picks.size + ')'}
                onPress={() => {
                  if (!searching && !review) setOffset(scrollY.current);
                  setReview(!reviewing);
                }}
              />
            ) : null}
          </View>
          <Text variant="title1" heading="page" accessibilityRole="header">
            {movies ? 'Quick Add Movies' : 'Quick Add TV Shows'}
          </Text>
          <Text variant="callout" tone="secondary">
            {movies
              ? 'Tap movies you’ve seen. Rank them anytime.'
              : 'Tap shows you’ve watched, even if you haven’t finished them.'}
          </Text>
          {reviewing ? (
            <Button
              kind="secondary"
              label="Discard selections"
              disabled={busy}
              onPress={() => {
                update(empty());
                setReview(false);
                setFailed(false);
              }}
            />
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
                      style={{ flex: 1, opacity: checked ? 0.58 : 1 }}
                    />
                  ) : (
                    <Text variant="footnote">{name}</Text>
                  )}
                  {checked ? (
                    <View
                      style={{
                        position: 'absolute',
                        inset: 0,
                        borderWidth: 3,
                        borderColor: theme.semantic.action,
                        borderRadius: 9,
                        alignItems: 'flex-end',
                      }}
                    >
                      <View
                        style={{
                          backgroundColor: theme.semantic.action,
                          borderBottomLeftRadius: 10,
                        }}
                      >
                        <Ionicons name="checkmark" color={theme.surface.raised} size={24} />
                      </View>
                    </View>
                  ) : null}
                </Pressable>
              );
            }}
          />
          {failed || draft?.operation ? (
            <Text accessibilityRole="alert">
              {draft?.added ? draft.added + ' saved. ' : null}
              {draft?.operation
                ? 'Check the last save by retrying. Your selections are safe.'
                : 'Couldn’t add these titles. Check your selections or retry.'}
            </Text>
          ) : null}
          <Button
            label={
              busy
                ? 'Saving…'
                : draft?.operation
                  ? 'Retry save'
                  : 'Add ' + picks.size + ' ' + label(kind, picks.size)
            }
            disabled={!picks.size || busy || !logged.data}
            onPress={() => void save()}
          />
        </View>
      </Screen>
    </Modal>
  );
}
