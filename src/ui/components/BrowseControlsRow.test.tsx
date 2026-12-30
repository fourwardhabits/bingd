import { render } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';

import { BrowseControlsRow, CONTROLS_REFLOW_SCALE } from './BrowseControlsRow';

/**
 * **The controls row gives way at enlarged text, in the new layout only** (§65 QA). From
 * `CONTROLS_REFLOW_SCALE` the marquee keeps its natural width and the tools may take a line
 * of their own, right-aligned; at ordinary text, and always in the minimal layout, the row
 * never wraps and the marquee is what gives way (C9).
 */
let mockHoney = true;
jest.mock('../tokens/wine', () => {
  const actual = jest.requireActual('../tokens/wine');
  return Object.defineProperty({ ...actual }, 'HONEY', { get: () => mockHoney });
});
let mockWindow = { width: 320, height: 640, scale: 2, fontScale: 1.6 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindow,
}));

const draw = () =>
  render(
    <BrowseControlsRow
      testID="row"
      leading={<Text>Recommended</Text>}
      trailing={<Text>Tools</Text>}
    />,
  );
const styleOf = (view: Awaited<ReturnType<typeof draw>>, id: string) =>
  StyleSheet.flatten(view.getByTestId(id).props.style);

beforeEach(() => {
  mockHoney = true;
  mockWindow = { width: 320, height: 640, scale: 2, fontScale: 1.6 };
});

it('lets the tools take their own right-aligned line at 320 and 390pt × 1.6', async () => {
  for (const width of [320, 390]) {
    mockWindow = { ...mockWindow, width };
    const view = await draw();
    expect(styleOf(view, 'row')).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap' });
    expect(styleOf(view, 'row-leading')).toMatchObject({
      flexBasis: 'auto',
      flexShrink: 0,
      maxWidth: '100%',
    });
    expect(styleOf(view, 'row-trailing')).toMatchObject({
      flexShrink: 0,
      flexWrap: 'nowrap',
      marginLeft: 'auto',
    });
    await view.unmount();
  }
});

it('keeps one line below the reflow scale', async () => {
  mockWindow = { ...mockWindow, fontScale: CONTROLS_REFLOW_SCALE - 0.01 };
  const view = await draw();
  expect(styleOf(view, 'row')).toMatchObject({ flexWrap: 'nowrap' });
  expect(styleOf(view, 'row-leading')).toMatchObject({
    flexBasis: 0,
    flexShrink: 1,
    minWidth: 0,
  });
});

it('keeps one line in the minimal layout at any size', async () => {
  mockHoney = false;
  const view = await draw();
  expect(styleOf(view, 'row')).toMatchObject({ flexWrap: 'nowrap' });
  expect(styleOf(view, 'row-trailing').marginLeft).toBeUndefined();
});
