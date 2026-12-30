import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { act, render, screen, within } from '@testing-library/react-native';
import { useEffect } from 'react';
import { View } from 'react-native';

import { AppearanceProvider } from '../appearance/AppearanceProvider';
import { resetAppearanceForTests, setAppearance } from '../appearance/preference';
import { contrastRatio } from '../tokens/contrast';
import { HEADER_DOT, MASTHEAD, PALETTES, darkWine } from '../tokens/palettes';
import { wine } from '../tokens/wine';
import { AppHeader } from './AppHeader';
import { BrandMark, E1_INK, brandMarkVariant } from './BrandMark';

/**
 * **The E1 mark follows the live appearance** (§65 E1; §63 as kept by §65.1).
 *
 * The measured defect: the mark was chosen once at import from the layout switch, so the
 * new layout drew its light-stroked mark on Light, #FDEFE6 on #FBF8F4 (1.06:1), and it
 * vanished from the Feed, Collection and Search headers, as the lockup and as the compact
 * symbol alike. These tests fail on that code: it has no `brand-mark-*` variant to find, and
 * it never changes the file in an open header.
 */

let mockHoney = true;
jest.mock('../tokens/wine', () => {
  const actual = jest.requireActual('../tokens/wine');
  // A live getter: a getter inside an object spread would be read once.
  return Object.defineProperty({ ...actual }, 'HONEY', { get: () => mockHoney });
});

let mockWindow = { width: 390, height: 844, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindow,
}));

const BRAND = join(__dirname, '../../../assets/brand');
const fillsOf = (file: string) =>
  [...readFileSync(join(BRAND, file), 'utf8').matchAll(/fill="(#[0-9A-Fa-f]{6})"/g)].map(
    (match) => match[1]!.toUpperCase(),
  );

// The mark is decorative beside the name, so hidden from accessibility; it is still drawn.
const HIDDEN = { includeHiddenElements: true } as const;
const mark = (id: string | RegExp) => screen.queryByTestId(id, HIDDEN);

let mounts = 0;
function Mounted({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    mounts += 1;
  }, []);
  return <View>{children}</View>;
}

const header = () => (
  <AppearanceProvider>
    <Mounted>
      <AppHeader />
    </Mounted>
  </AppearanceProvider>
);

beforeEach(() => {
  mockHoney = true;
  mounts = 0;
  mockWindow = { width: 390, height: 844, scale: 3, fontScale: 1 };
  resetAppearanceForTests({ preference: 'light' });
});

describe('the files', () => {
  it('draws each E1 file in one ink, the palette’s symbol role for its surface', () => {
    expect(fillsOf('e1-symbol-on-light.svg')).toEqual([E1_INK['e1-on-light']]);
    expect(fillsOf('e1-symbol-on-wine.svg')).toEqual([E1_INK['e1-on-dark']]);
    expect(E1_INK['e1-on-light']).toBe(PALETTES.light.role.symbol);
    expect(E1_INK['e1-on-dark']).toBe(PALETTES.dark.role.symbol);
  });

  it('keeps the masthead filmstrips cream and the period tan in both modes', () => {
    for (const header of [PALETTES.mastheadLight, PALETTES.mastheadDark]) {
      expect(header.role.symbol).toBe(wine.text.primary);
      expect(header.role.wordmark).toBe(header.role.symbol);
      expect(header.role.wordmarkPeriod).toBe(HEADER_DOT);
      expect(contrastRatio(header.role.wordmarkPeriod, MASTHEAD)).toBeGreaterThan(3);
    }
  });

  it('draws E1 in one colour on each surface: Wine on Light, one warm white on Dark (§68 A1)', () => {
    for (const palette of [PALETTES.light, PALETTES.dark, darkWine]) {
      expect(palette.role.symbol).toBe(palette.role.wordmark);
      expect(palette.role.wordmarkPeriod).toBe(palette.role.wordmark);
    }
    expect(PALETTES.light.role.symbol).toBe(wine.surface.base);
    expect(PALETTES.dark.role.symbol).toBe(wine.text.primary);
    // The launcher family's Honey file is kept, and is no longer the header's.
    expect(fillsOf('e1-symbol-on-dark.svg')).toEqual([wine.semantic.action]);
  });

  it('stands out from every surface it is drawn on, at 3:1 or more', () => {
    const cases = [
      ['e1-on-light', PALETTES.light],
      ['e1-on-dark', PALETTES.dark],
      ['e1-on-dark', darkWine],
    ] as const;
    for (const [variant, palette] of cases) {
      for (const ground of Object.values(palette.surface)) {
        expect(contrastRatio(E1_INK[variant], ground)).toBeGreaterThanOrEqual(3);
      }
    }
    // The defect, as numbers: the old Cream-stroked mark on the Light page.
    expect(
      contrastRatio(PALETTES.dark.role.wordmark, PALETTES.light.surface.base),
    ).toBeLessThan(1.1);
  });
});

describe('the choice', () => {
  it('is the classic mark in the minimal layout, whatever the scheme', () => {
    expect(brandMarkVariant(false, 'light')).toBe('classic');
    expect(brandMarkVariant(false, 'dark')).toBe('classic');
    expect(brandMarkVariant(false, 'dark', true)).toBe('classic');
  });

  it('is the Wine file on a light surface and the warm-white file on a dark one in the new layout', () => {
    expect(brandMarkVariant(true, 'light')).toBe('e1-on-light');
    expect(brandMarkVariant(true, 'dark')).toBe('e1-on-dark');
    // A fixed light surface in Dark (a cream panel) takes the Wine mark.
    expect(brandMarkVariant(true, 'dark', true)).toBe('e1-on-light');
  });
});

const page = () => (
  <AppearanceProvider>
    <Mounted>
      <BrandMark />
    </Mounted>
  </AppearanceProvider>
);

describe('on the page', () => {
  it.each(['light', 'dark', 'system'] as const)('uses the standard light page for stored %s', async (preference) => {
    resetAppearanceForTests({ preference });
    await render(page());
    expect(mark('brand-mark-e1-on-light')).not.toBeNull();
    expect(mark('brand-mark-e1-on-dark')).toBeNull();
  });
});

describe('in the header', () => {
  it('keeps the outlined lockup when an old preference changes', async () => {
    await render(header());
    const logo = screen.getByTestId('app-header-lockup');
    expect(screen.queryByText(/^bingd/)).toBeNull();
    expect(fillsOf('e1-header.svg')).toEqual([wine.text.primary, wine.text.primary, HEADER_DOT]);
    expect(contrastRatio(HEADER_DOT, MASTHEAD)).toBeGreaterThanOrEqual(4.5);
    await act(async () => {
      await setAppearance('dark');
    });
    expect(screen.getByTestId('app-header-lockup')).toBe(logo);
    expect(mounts).toBe(1);
  });

  it('draws the compact symbol on the masthead too (320pt at 1.6x text)', async () => {
    mockWindow = { width: 320, height: 640, scale: 2, fontScale: 1.6 };
    await render(header());
    const symbol = screen.getByTestId('app-header-symbol');
    expect(within(symbol).getByTestId('brand-mark-e1-on-dark', HIDDEN)).toBeTruthy();
    expect(screen.queryByText(/^bingd/)).toBeNull();

    await act(async () => {
      await setAppearance('dark');
    });
    expect(
      within(screen.getByTestId('app-header-symbol')).getByTestId(
        'brand-mark-e1-on-dark',
        HIDDEN,
      ),
    ).toBeTruthy();
    expect(mounts).toBe(1);
  });

  it('keeps an explicit light surface on the Wine mark in Dark', async () => {
    resetAppearanceForTests({ preference: 'dark' });
    await render(
      <AppearanceProvider>
        <BrandMark onLight />
      </AppearanceProvider>,
    );
    expect(mark('brand-mark-e1-on-light')).not.toBeNull();
  });

  it('keeps the minimal layout on the classic mark in both preferences', async () => {
    mockHoney = false;
    await render(header());
    expect(mark('brand-mark-classic')).not.toBeNull();
    await act(async () => {
      await setAppearance('dark');
    });
    expect(mark('brand-mark-classic')).not.toBeNull();
    expect(mark(/^brand-mark-e1/)).toBeNull();
  });
});
