import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderWithProviders } from '@/test-utils/render';
import { HONEY } from '@/ui/tokens/wine';
import { RefreshTour } from './RefreshTour';
const mockClaim = jest.fn();
const mockNavigate = jest.fn();
jest.mock('@/lib/supabase', () => ({
  supabase: { rpc: (...a: unknown[]) => mockClaim(...a) },
}));
jest.mock('expo-router', () => ({
  useIsFocused: () => true,
  useRouter: () => ({ push: mockNavigate }),
}));
const open = () => renderWithProviders(<RefreshTour userId="owner" pendingLink={false} />);
beforeEach(() => {
  mockClaim.mockReset();
  mockNavigate.mockReset();
});
(HONEY ? describe : describe.skip)('one-time introduction', () => {
  it('leaves a pending deep link in control without spending the tour claim', async () => {
    jest.useFakeTimers();
    try {
      mockClaim.mockResolvedValue({ data: true });
      const view = await renderWithProviders(<RefreshTour userId="owner" pendingLink />);
      await act(async () => {
        await jest.advanceTimersByTimeAsync(1000);
      });
      expect(mockClaim).not.toHaveBeenCalled();
      expect(screen.queryByText('Find your next watch')).toBeNull();
      await view.unmount();
      // A later ordinary launch remains eligible.
      await open();
      await act(async () => {
        await jest.advanceTimersByTimeAsync(1000);
      });
      expect(mockClaim).toHaveBeenCalledTimes(1);
      expect(screen.getByText('Find your next watch')).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });
  it.each([
    ['Quick Add Movies', '/settings/import?quick=movie'],
    ['Quick Add TV Shows', '/settings/import?quick=series'],
    ['Import from Letterboxd or IMDb', '/settings/import'],
  ])('opens %s directly once the prior tour is claimed', async (label, destination) => {
    mockClaim.mockResolvedValueOnce({ data: false }).mockResolvedValueOnce({ data: true });
    await renderWithProviders(<RefreshTour userId="returning" pendingLink={false} />);
    await fireEvent.press(await screen.findByLabelText(label));
    expect(mockNavigate).toHaveBeenCalledWith(destination);
    expect(screen.queryByText('Got it')).toBeNull();
    expect(mockClaim).toHaveBeenLastCalledWith('claim_quick_add', {
      p_viewer: 'returning',
      p_dismiss: false,
    });
  });
  it('keeps a late Quick Add claim for the next Home visit', async () => {
    let finish!: (v: { data: boolean }) => void;
    mockClaim.mockResolvedValueOnce({ data: false }).mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const home = () => renderWithProviders(<RefreshTour userId="late" pendingLink={false} />);
    const first = await home();
    await waitFor(() => expect(mockClaim).toHaveBeenCalledTimes(2));
    await first.unmount();
    finish({ data: true });
    const next = await home();
    await next.findByText('Quick Add Movies');
    expect(mockClaim).toHaveBeenCalledTimes(2);
  });
  it('keeps all four screenshots inside the tour until Done', async () => {
    mockClaim.mockResolvedValue({ data: true });
    await open();
    await screen.findByText('Find your next watch');
    const tap = async (label: string) => fireEvent.press(screen.getByText(label));
    for (const [page, image] of [
      'Action on Rails',
      'Private note',
      'Ratatouille',
      'Five featured awards',
    ].entries()) {
      expect(screen.getByText(`What’s new · ${page + 1} of 4`)).toBeTruthy();
      expect(screen.getByLabelText(new RegExp(image))).toBeTruthy();
      expect(screen.queryByRole('link')).toBeNull();
      expect(
        screen.queryByText(
          /Skip|Explore Search|Explore awards|Find a title to rank|Edit Profile ›/,
        ),
      ).toBeNull();
      expect(screen.queryByLabelText('Close tour')).toBeNull();
      if (page === 2) {
        await tap('Back');
        expect(screen.getByText('Keep a thought for yourself')).toBeTruthy();
        await tap('Next');
      }
      await tap(page === 3 ? 'Done' : 'Next');
    }
    expect(screen.queryByText(/What’s new/)).toBeNull();
    expect(mockClaim).toHaveBeenCalledTimes(1);
    expect(mockNavigate).not.toHaveBeenCalled();
  });
  it.each([{ data: false }, { data: null, error: { message: 'offline' } }, { data: 'true' }])(
    'does not infer eligibility from local state %j',
    async (result) => {
      mockClaim.mockResolvedValue(result);
      await open();
      await waitFor(() => expect(mockClaim).toHaveBeenCalledTimes(1));
      expect(screen.queryByText(/What’s new/)).toBeNull();
    },
  );
});
