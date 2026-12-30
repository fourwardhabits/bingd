import { fireEvent, waitFor, type RenderResult } from '@testing-library/react-native';

type View = Pick<RenderResult, 'queryAllByLabelText' | 'queryAllByRole'>;

/**
 * **Shows one facet's options in whichever filter panel is open** (BI3).
 *
 * The new layout's inline panel starts with every facet folded behind a row that names it
 * and its count (`Genre, 0 selected`); the minimal layout's sheet lists every option at
 * once. This waits for either, opens the named facet if it is folded and does nothing when
 * its options are already drawn, so one test reads the same in both layouts and still
 * presses the real controls.
 */
export async function showFacet(view: View, facet: string) {
  const head = new RegExp(`^${facet}, \\d+ selected$`);
  await waitFor(() =>
    expect(view.queryAllByLabelText(head).length + view.queryAllByRole('checkbox').length).toBeGreaterThan(0),
  );
  const [row] = view.queryAllByLabelText(head);
  if (row && row.props.accessibilityState?.expanded !== true) await fireEvent.press(row);
}
