import { waitFor } from '@testing-library/react-native';

import { renderWithProviders } from '@/test-utils/render';

// Not colocated with the screen: everything under app/ is pulled into the bundle by
// expo-router's require.context, which has no exclusion for test files. See
// app-directory.test.ts.
import PrivacyScreen from '../../../app/settings/privacy';

/**
 * **The privacy screen had no test at all, and said something untrue.**
 *
 * Until 2026-08-23 the explanation under the switch told the reader that "while your
 * account is private, your profile does not appear in search". That stopped being true
 * on 2026-08-19, when `search_users` moved from `can_view_profile` to
 * `can_discover_profile` so that a private account can be *found* and asked to follow
 * without any of its content being readable. Nothing caught the drift, because nothing
 * rendered this screen.
 *
 * These are deliberately about the copy rather than about the switch. A privacy screen
 * is a promise, and the promise is the part that was wrong.
 */

const mockAccount = {
  visibility: 'public' as 'public' | 'private',
  /**
   * Holds the visibility read open, for the one test that is *about* the read being in
   * flight.
   *
   * That test used to rely on the query simply not having resolved yet by the time
   * `render` returned, which is a race rather than an assertion: on a quiet machine the
   * promise was still pending and it passed, and under a full parallel run it had already
   * settled and the test failed on copy that was correct. Exactly the class of flake
   * `jest.setup.js` records for the Log screen.
   *
   * A gate makes "still loading" a state the test *creates* instead of one it hopes for.
   */
  gate: null as Promise<void> | null,
};

jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: () => Promise.resolve({ data: null, error: null }),
    from: () => {
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: () => chain,
        is: () => chain,
        maybeSingle: async()=>({data:{token:'exampletoken'},error:null}),
        single: async () => {
          if (mockAccount.gate) await mockAccount.gate;
          return { data: { visibility: mockAccount.visibility }, error: null };
        },
        then: (resolve: (value: unknown) => unknown) => resolve({ data: [], error: null }),
      };
      return chain;
    },
  },
  startSessionRefresh: () => () => {},
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: () => {} }),
  Stack: { Screen: () => null },
}));

jest.mock('@/features/auth', () => ({
  useCurrentProfile: () => ({
    id: 'user-1',
    username: 'sai',
    display_name: 'Sai',
    avatar_path: null,
    avatarUri: null,
  }),
}));

jest.mock('@/features/profile/use-social', () => ({
  useMyBlocks: () => ({ data: [], isPending: false }),
  useSocialWrites: () => ({ unblock: jest.fn(), busy: false }),
}));

jest.mock('@/features/settings/use-account', () => ({
  useAccountWrites: () => ({ setVisibility: jest.fn(), busy: false }),
}));

jest.mock('@/features/invite', () => ({ revokeInviteLink: jest.fn() }));

beforeEach(() => {
  mockAccount.visibility = 'public';
  mockAccount.gate = null;
});

const open = async () => {
  const view = await renderWithProviders(<PrivacyScreen />);
  await waitFor(() => expect(view.getByLabelText('Private account')).toBeTruthy());
  return view;
};

describe('what the privacy screen promises', () => {
  it('keeps existing invitation links off the privacy screen',async()=>{
    const view=await open();
    expect(view.queryByText(/bingd.app\/i\//)).toBeNull();
    expect(view.queryByText('Copy link')).toBeNull();
  });
  it('never claims a private account is hidden from search', async () => {
    mockAccount.visibility = 'private';
    const view = await open();

    // **The positive form first, because it is the only one that can gate on the read.**
    //
    // These two were the other way round, and the absence was doing the waiting — which
    // it cannot: `queryByText(...).toBeNull()` is *trivially true* before the visibility
    // row arrives, so the wait returned on the first tick and the assertion below ran
    // against a screen that had not decided which setting it was describing yet. It
    // passed for as long as the mocked read happened to settle inside `render`, and it
    // failed in CI the day an unrelated branch changed how the workers were scheduled.
    // The sibling tests below were already written this way round.
    await waitFor(() =>
      expect(view.getByText(/can still find you by name or @handle/)).toBeTruthy(),
    );
    // And the negative, which is the claim this test is actually named for. Safe here
    // because the wait above has established that the private copy is on screen.
    expect(view.queryByText(/does not appear in search/)).toBeNull();
  });

  it('names what a private account actually withholds', async () => {
    mockAccount.visibility = 'private';
    const view = await open();

    await waitFor(() =>
      expect(view.getByText(/scores, watchlist, reviews and activity/)).toBeTruthy(),
    );
  });

  /**
   * The public case had no explanation at all — the old block described the private
   * setting whichever one you were on, so a public account was told nothing about what
   * that meant.
   */
  it('tells a public account what public means', async () => {
    const view = await open();

    await waitFor(() =>
      expect(view.getByText(/Anyone on bingd can follow you/)).toBeTruthy(),
    );
    expect(view.getByText(/can still find you by name or @handle/)).toBeTruthy();
  });

  it('promises watch dates and unshared notes on both settings', async () => {
    const publicView = await open();
    await waitFor(() =>
      expect(publicView.getByText(/Your watch dates are never shown to anybody/)).toBeTruthy(),
    );

    mockAccount.visibility = 'private';
    const privateView = await open();
    await waitFor(() =>
      expect(privateView.getByText(/Your watch dates are never shown to anybody/)).toBeTruthy(),
    );
  });

  /**
   * `isPrivate` is false while the read is in flight, so branching on it would describe
   * the public setting to somebody who is private for as long as the query takes. The
   * switch already refuses to guess; the copy has to refuse too.
   */
  it('leaves the live state unknown while explaining both options', async () => {
    // Held open for the whole test, so "still loading" is a state this creates rather
    // than one it hopes the scheduler leaves it in. See `mockAccount.gate`.
    mockAccount.gate = new Promise<void>(() => {});
    const view = await renderWithProviders(<PrivacyScreen />);

    expect(view.getByText(/Checking your setting/)).toBeTruthy();
    expect(view.getByText(/can still find you by name or @handle/)).toBeTruthy();
  });
});
