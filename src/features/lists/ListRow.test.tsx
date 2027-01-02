import { StyleSheet } from 'react-native';

import { renderWithProviders } from '@/test-utils/render';

import { ListRow } from './ListRow';
import { coverLayout, ListCover } from './ListCover';
import type { MyListSummary } from './types';

/**
 * The My lists row, and the cover it carries.
 *
 * The row contract is §I's: **one row, three facts, no controls.** Each of the three
 * assertions below is a thing that was decided rather than a thing that happened —
 * `Numbered` appears only when the list is, the chip is a word and not a bare glyph, and
 * `Updated <date>` is line three because it is also the sort key.
 */

const summary = (over: Partial<MyListSummary> = {}): MyListSummary => ({
  id: 'a',
  title: 'Best breakup movies',
  itemCount: 14,
  orderStyle: 'unranked',
  visibility: 'private',
  hidden: false,
  updatedAt: '2026-09-12T10:00:00Z',
  posterUris: [],
  ...over,
});

const open = (list: MyListSummary) =>
  renderWithProviders(<ListRow list={list} onPress={() => {}} />);

/**
 * The cover's own elements, which are **deliberately hidden from assistive technology**.
 *
 * Every fact a cover carries is in the text beside it, and a screen reader meeting four
 * unlabelled images before the list's name would be meeting the row's least useful part
 * first. RNTL honours `accessibilityElementsHidden` by default, so finding them at all
 * needs `includeHiddenElements` — and that this is necessary is itself the assertion
 * that the cover is hidden.
 */
const hidden = (
  view: Awaited<ReturnType<typeof renderWithProviders>>,
  testID: string,
) => view.queryAllByTestId(testID, { includeHiddenElements: true });

describe('the row', () => {
  it('names the list, counts it, and dates it', async () => {
    const view = await open(summary());
    view.getByText('Best breakup movies');
    view.getByText('14 titles');
    view.getByText(/^Updated /);
  });

  it('says Numbered only when the list is', async () => {
    const plain = await open(summary());
    expect(plain.queryByText('Numbered')).toBeNull();

    const numbered = await open(summary({ orderStyle: 'ranked' }));
    numbered.getByText('Numbered');
  });

  it('draws the visibility as a word, never a bare glyph', async () => {
    // §I. A padlock beside a list name could mean private, locked or spoiler-hidden;
    // the three words are the picker's own, so the chip is recognisable as the choice.
    for (const [visibility, word] of [
      ['private', 'Only you'],
      ['link', 'Anyone with the link'],
      ['public', 'Public'],
    ] as const) {
      const view = await open(summary({ visibility }));
      view.getByText(word);
    }
  });

  it('says a moderation-hidden list is hidden, in place of its mode', async () => {
    const view = await open(summary({ visibility: 'public', hidden: true }));
    view.getByText('Hidden');
    expect(view.queryByText('Public')).toBeNull();
  });

  it('carries no controls at all', async () => {
    // No swipe-to-delete, no overflow, no long press (§D, §Q.6). The row is one button.
    const view = await open(summary());
    expect(view.getAllByRole('button')).toHaveLength(1);
  });

  /**
   * The clock is pinned to later in September 2026 in the tests below. `Updated <date>`
   * leaves the year out for this year's dates only, so a September 2026 fixture read
   * against a moving clock gained `, 2026` on 1 January (PR #415).
   */
  it('is spoken as one sentence rather than as four results', async () => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 8, 20, 12));
    try {
      const view = await open(summary({ orderStyle: 'ranked', visibility: 'link' }));
      view.getByLabelText('Best breakup movies. 14 titles. Numbered. Anyone with the link. Updated Sep 12');
    } finally {
      jest.useRealTimers();
    }
  });

  it('dates a list last updated in an earlier year with its year', async () => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 8, 20, 12));
    try {
      const view = await open(summary({ updatedAt: '2025-09-12T10:00:00Z' }));
      view.getByText('Updated Sep 12, 2025');
      view.getByLabelText('Best breakup movies. 14 titles. Only you. Updated Sep 12, 2025');
    } finally {
      jest.useRealTimers();
    }
  });

  it('on 1 January, dates a list updated in December with last year', async () => {
    jest.useFakeTimers().setSystemTime(new Date(2027, 0, 1, 12));
    try {
      const view = await open(summary({ updatedAt: '2026-12-12T10:00:00Z' }));
      view.getByText('Updated Dec 12, 2026');
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('the cover (founder QA, 2026-09-21)', () => {
  const uris = (n: number) => Array.from({ length: n }, (_, i) => `https://x/${i + 1}.jpg`);

  it('picks the layout from the poster count', () => {
    expect(coverLayout(0)).toBe('empty');
    expect(coverLayout(1)).toBe('single');
    expect(coverLayout(3)).toBe('single');
    expect(coverLayout(4)).toBe('mosaic');
    expect(coverLayout(9)).toBe('mosaic');
  });

  it('draws one to three posters as the first poster, full cover', async () => {
    const view = await renderWithProviders(<ListCover posterUris={uris(3)} size={64} />);
    expect(hidden(view, 'list-cover-poster')).toHaveLength(1);
    expect(hidden(view, 'list-cover-empty')).toHaveLength(0);
  });

  it('draws four or more as a 2×2 mosaic of the first four', async () => {
    const view = await renderWithProviders(<ListCover posterUris={uris(5)} size={64} />);
    expect(hidden(view, 'list-cover-poster')).toHaveLength(4);
  });

  /**
   * The device bug (founder QA, 2026-09-21): a six-title list drew two half-width strips
   * over beige. Tiles sized as `(size - seam) / 2` did not fit inside the cover's hairline
   * border, so each wrapped onto its own line. The mosaic must be two rows of two cells
   * that flex to fill, with no width computed from `size` anywhere inside it.
   */
  it('fills the whole cover for a six-title list: two rows of two flexing cells', async () => {
    const view = await renderWithProviders(<ListCover posterUris={uris(6)} size={64} />);
    const rows = hidden(view, 'list-cover-row');
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(StyleSheet.flatten(row.props.style)).toMatchObject({ flex: 1, flexDirection: 'row' });
      const cells = row.children as unknown as { props: { style: unknown } }[];
      expect(cells).toHaveLength(2);
      for (const cell of cells) {
        const style = StyleSheet.flatten(cell.props.style as never) as Record<string, unknown>;
        expect(style.flex).toBe(1);
        expect(style.width).toBeUndefined();
        expect(style.flexWrap).toBeUndefined();
      }
    }
    expect(hidden(view, 'list-cover-poster')).toHaveLength(4);
  });

  // One render per test (the RNTL trap this repo documents), so one case per poster count.
  it.each([1, 2, 3])('draws %i poster(s) as the first poster alone, full cover', async (n) => {
    const view = await renderWithProviders(<ListCover posterUris={uris(n)} size={64} />);
    const posters = hidden(view, 'list-cover-poster');
    expect(posters).toHaveLength(1);
    expect(JSON.stringify(posters[0]?.props.source)).toContain('https://x/1.jpg');
  });

  it('draws a neutral placeholder for a list with nothing in it', async () => {
    const view = await renderWithProviders(<ListCover posterUris={[]} size={64} />);
    expect(hidden(view, 'list-cover-empty')).toHaveLength(1);
    expect(hidden(view, 'list-cover-poster')).toHaveLength(0);
    // Still a shape: a transparent square would leave the row's lines unattached.
    expect(hidden(view, 'list-cover')).toHaveLength(1);
  });
});

/**
 * **The fanned posters** (founder, marquee cohesion sprint, 2026-11-07): up to four of the
 * list's own posters, the first in front, from the four the server already sends.
 */
describe('the poster stack', () => {
  const uris = ['a', 'b', 'c', 'd', 'e'].map((x) => `https://image.tmdb.org/t/p/w185/${x}.jpg`);

  it('fans up to four posters, the first drawn last so it sits in front', async () => {
    const view = await open(summary({ posterUris: uris }));
    const posters = hidden(view, 'list-stack-poster');
    expect(posters).toHaveLength(4);
    const lefts = posters.map((p) => StyleSheet.flatten(p.props.style).left);
    expect(lefts).toEqual([48, 32, 16, 0]);
  });

  it('keeps one stack width for one poster or none, so every title starts on one line', async () => {
    const one = await open(summary({ posterUris: uris.slice(0, 1) }));
    const none = await open(summary({ posterUris: [] }));
    const width = (v: typeof one) => StyleSheet.flatten(hidden(v, 'list-stack')[0]!.props.style).width;
    expect(width(one)).toBe(width(none));
    expect(hidden(one, 'list-stack-poster')).toHaveLength(1);
    expect(hidden(none, 'list-stack-empty')).toHaveLength(1);
  });

  it('is hidden from a screen reader, which hears the row instead', async () => {
    const view = await open(summary({ posterUris: uris }));
    expect(view.queryAllByTestId('list-stack-poster')).toHaveLength(0);
    expect(view.getByRole('button', { name: /^Best breakup movies\. 14 titles/ })).toBeTruthy();
  });
});
