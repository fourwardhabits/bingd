import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { Keyboard, Platform, StyleSheet } from 'react-native';

import { closest, hitRect, parentView, type Host } from '@/test-utils/hit-rect';
import { renderWithProviders } from '@/test-utils/render';
import { theme } from '@/ui/tokens';

/**
 * The three auth screens, under the founder's final 2026-08-26 decision.
 *
 * What these assert is the *hierarchy and the routing*, which is where an OTP-first
 * product with a retained password capability goes wrong in ways nothing else catches:
 *
 *   · The primary screen offers email, Apple and Google — and no password field.
 *   · There is no create-account-with-a-password path anywhere.
 *   · One code screen serves a new address and a returning one, with copy that does not
 *     say which it is talking to.
 *   · Password sign-in exists, is secondary, and cannot create an account.
 *
 * The API-level contract — which Supabase call, which `EmailOtpType`, `shouldCreateUser`
 * — is pinned in `methods.email.test.ts`. These are the screens on top of it.
 */

const mockNav = { pushed: [] as unknown[], replaced: [] as unknown[], back: 0, canGoBack: true };

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: (href: unknown) => mockNav.pushed.push(href),
    replace: (href: unknown) => mockNav.replaced.push(href),
    back: () => {
      mockNav.back += 1;
    },
    canGoBack: () => mockNav.canGoBack,
  }),
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
}));

let mockParams: Record<string, string> = {};

const mockAuth = {
  signInPassword: jest.fn(),
  sendCode: jest.fn(),
  verifyCode: jest.fn(),
  apple: jest.fn(),
  google: jest.fn(),
  appleAvailable: true,
};

jest.mock('@/features/auth', () => ({
  signInWithEmailPassword: (...a: unknown[]) => mockAuth.signInPassword(...a),
  sendEmailCode: (...a: unknown[]) => mockAuth.sendCode(...a),
  verifyEmailCode: (...a: unknown[]) => mockAuth.verifyCode(...a),
  signInWithApple: (...a: unknown[]) => mockAuth.apple(...a),
  signInWithGoogle: (...a: unknown[]) => mockAuth.google(...a),
  isAppleSignInAvailable: () => Promise.resolve(mockAuth.appleAvailable),
}));

import PasswordSignInScreen from '../../../app/(auth)/password-sign-in';
import SignInScreen from '../../../app/(auth)/sign-in';
import VerifyScreen from '../../../app/(auth)/verify';

beforeEach(() => {
  mockNav.pushed = [];
  mockNav.replaced = [];
  mockNav.back = 0;
  mockNav.canGoBack = true;
  mockParams = {};
  Object.values(mockAuth).forEach((v) => {
    if (typeof v === 'function' && 'mockReset' in v) (v as jest.Mock).mockReset();
  });
  mockAuth.appleAvailable = true;
});

type View = Awaited<ReturnType<typeof renderWithProviders>>;

const typeInto = async (view: View, label: string, value: string) => {
  await act(async () => {
    fireEvent.changeText(view.getByLabelText(label), value);
  });
};

// ---------------------------------------------------------------------------

describe('Sign in', () => {
  /**
   * The hierarchy, as a list. Three ways in, and the fourth thing on the screen is not a
   * fourth way in — it is a labelled back door.
   */
  it('offers email, Apple and Google, and no password field', async () => {
    const view = await renderWithProviders(<SignInScreen />);

    expect(view.getByLabelText('Email')).toBeTruthy();
    expect(view.getByText('Continue with email')).toBeTruthy();
    await waitFor(() => expect(view.getByText('Continue with Apple')).toBeTruthy());
    expect(view.getByText('Continue with Google')).toBeTruthy();

    // The revert, asserted from the other direction: no password on the primary screen,
    // and nothing anywhere offering to create an account with one.
    expect(view.queryByLabelText('Password')).toBeNull();
    expect(view.queryByText('Create account')).toBeNull();
    expect(view.queryByText('Sign in without a password')).toBeNull();
  });

  /**
   * **Sign in with password answers a full 44pt, and the column has not moved** (A11Y-44,
   * design-system v3 A.2 #7). It is an `sm` button, 36pt with 4pt of slop either side; the
   * gap above it held the top 4, but nothing was below it inside its column, so RN clipped
   * the bottom 4 and it answered 40. Laid out from the rendered styles at 360pt with the
   * slop clipped by every box up to the screen's content (`hit-rect.ts`).
   */
  it('gives the password button a 44pt target without moving the column', async () => {
    const view = await renderWithProviders(<SignInScreen />);
    await waitFor(() => expect(view.getByText('Continue with Apple')).toBeTruthy());

    const button = view.getByRole('button', {
      name: 'Sign in with password',
    }) as unknown as Host;
    const more = parentView(button);
    // The airy screen's content: the column that centres the four blocks.
    const content = closest(
      more,
      (node) =>
        (StyleSheet.flatten(node.props.style as never) as { justifyContent?: string } | undefined)
          ?.justifyContent === 'center',
    );
    const hit = hitRect(content, button, 360);

    expect(hit.box.height).toBe(theme.layout.control.compactAction.visibleHeight);
    expect(hit.height).toBeGreaterThanOrEqual(theme.layout.minTapTarget);
    // The 4pt under the button is the column's own, and the column takes no more room for
    // it: what it adds as padding it gives back as margin, so nothing in the centred stack
    // moves. That 4pt lies in the screen's bottom padding, inside the content's bounds.
    const moreStyle = StyleSheet.flatten(more.props.style as never) as {
      paddingBottom: number;
      marginBottom: number;
    };
    expect(moreStyle.paddingBottom + moreStyle.marginBottom).toBe(0);
    const moreBox = hit.boxes.get(more)!;
    expect(moreBox.top + moreBox.height).toBeLessThanOrEqual(hit.boxes.get(content)!.height);
  });

  it('keeps password sign-in as a secondary option, under a heading that says so', async () => {
    const view = await renderWithProviders(<SignInScreen />);

    expect(view.getByText('More sign-in options')).toBeTruthy();
    expect(view.getByText('Sign in with password')).toBeTruthy();

    await act(async () => {
      fireEvent.press(view.getByText('Sign in with password'));
    });
    expect(mockNav.pushed).toEqual(['/(auth)/password-sign-in']);
    // Navigating there signs nobody in and creates nothing.
    expect(mockAuth.signInPassword).not.toHaveBeenCalled();
  });

  it('sends a code and goes to the code screen', async () => {
    mockAuth.sendCode.mockResolvedValue({ ok: true });
    const view = await renderWithProviders(<SignInScreen />);

    await typeInto(view, 'Email', ' ada@bingd.app ');
    await act(async () => {
      fireEvent.press(view.getByText('Continue with email'));
    });

    expect(mockAuth.sendCode).toHaveBeenCalledWith(' ada@bingd.app ');
    // No `mode`: there is one flow, and the screen it lands on does not branch.
    expect(mockNav.pushed).toEqual([
      { pathname: '/(auth)/verify', params: { email: 'ada@bingd.app' } },
    ]);
  });

  /**
   * A new address and a returning one are the same tap with the same outcome, which is
   * both the product decision — nobody declares whether they are new — and the
   * anti-enumeration property.
   */
  it('does the same thing for an address that has never been seen', async () => {
    mockAuth.sendCode.mockResolvedValue({ ok: true });
    const view = await renderWithProviders(<SignInScreen />);

    await typeInto(view, 'Email', 'brand-new@bingd.app');
    await act(async () => {
      fireEvent.press(view.getByText('Continue with email'));
    });

    expect(mockNav.pushed).toEqual([
      { pathname: '/(auth)/verify', params: { email: 'brand-new@bingd.app' } },
    ]);
    expect(view.queryByText(/create an account/i)).toBeNull();
  });

  /**
   * The send happens before the navigation, so a refusal is shown beside the field
   * somebody would fix rather than on a code screen for a code nobody sent.
   */
  it('stays put when the code could not be sent', async () => {
    // A refusal with no `retryAfterSeconds`: nothing went out, so there is nothing to
    // go and check, and the message belongs beside the field.
    mockAuth.sendCode.mockResolvedValue({
      ok: false,
      cancelled: false,
      message: 'We cannot send codes right now. Try again in a few minutes.',
    });
    const view = await renderWithProviders(<SignInScreen />);

    await typeInto(view, 'Email', 'ada@bingd.app');
    await act(async () => {
      fireEvent.press(view.getByText('Continue with email'));
    });

    // A Field's error/hint caption is drawn but hidden from the a11y tree (the input speaks
    // it), so queries for it include hidden elements (design-system v3 A.2 #26).
    await waitFor(() => expect(view.getByText(/cannot send codes right now/, { includeHiddenElements: true })).toBeTruthy());
    expect(mockNav.pushed).toEqual([]);
  });

  /**
   * **A cooldown is a code that already arrived, so it moves forward.**
   *
   * `retryAfterSeconds` is only present when GoTrue refused *because the previous send
   * succeeded*. Holding somebody on the email form and telling them it failed, while the
   * code sits in their inbox, is how the 2026-09-21 production incident ended as an
   * abandoned signup.
   */
  it('goes on to the code screen when the refusal means a code is already out', async () => {
    mockAuth.sendCode.mockResolvedValue({
      ok: false,
      cancelled: false,
      message: 'You just asked for a code. Try again in 5 seconds.',
      retryAfterSeconds: 5,
    });
    const view = await renderWithProviders(<SignInScreen />);

    await typeInto(view, 'Email', 'ada@bingd.app');
    await act(async () => {
      fireEvent.press(view.getByText('Continue with email'));
    });

    await waitFor(() => expect(mockNav.pushed).toHaveLength(1));
    expect(mockNav.pushed[0]).toEqual({
      pathname: '/(auth)/verify',
      // The server's remaining seconds ride along, so the next screen's countdown is
      // the server's clock rather than a fresh guess at a full minute.
      params: { email: 'ada@bingd.app', cooldown: '5' },
    });
    expect(view.queryByText(/did not work/i)).toBeNull();
  });

  it('signs in with Apple and lets routing move the user', async () => {
    mockAuth.apple.mockResolvedValue({ ok: true });
    const view = await renderWithProviders(<SignInScreen />);

    await waitFor(() => expect(view.getByText('Continue with Apple')).toBeTruthy());
    await act(async () => {
      fireEvent.press(view.getByText('Continue with Apple'));
    });

    expect(mockAuth.apple).toHaveBeenCalled();
    expect(mockNav.pushed).toEqual([]);
    expect(mockNav.replaced).toEqual([]);
  });

  it('keeps native Apple errors out of the email field and offers recovery', async () => {
    mockAuth.apple.mockResolvedValue({ ok: false, message: 'RequestUnknownException.swift:61' });
    const view = await renderWithProviders(<SignInScreen />);
    await fireEvent.press(await view.findByText('Continue with Apple'));
    expect(await view.findByText(/sign you in with Apple/)).toBeTruthy();
    expect(view.queryByText(/RequestUnknownException/)).toBeNull();
    expect(view.getByLabelText('Email')).toBeTruthy();
  });

  it('says nothing when a provider sheet is dismissed', async () => {
    mockAuth.google.mockResolvedValue({ ok: false, cancelled: true });
    const view = await renderWithProviders(<SignInScreen />);

    await act(async () => {
      fireEvent.press(view.getByText('Continue with Google'));
    });

    expect(view.queryByText(/did not work/)).toBeNull();
  });

  it('hides Apple where the entitlement is not there', async () => {
    mockAuth.appleAvailable = false;
    const view = await renderWithProviders(<SignInScreen />);

    await waitFor(() => expect(view.getByText('Continue with Google')).toBeTruthy());
    expect(view.queryByText('Continue with Apple')).toBeNull();
  });
});

// ---------------------------------------------------------------------------

describe('Password sign-in', () => {
  it('takes an email and a password, and offers no way to create an account', async () => {
    const view = await renderWithProviders(<PasswordSignInScreen />);

    expect(view.getByLabelText('Email')).toBeTruthy();
    expect(view.getByLabelText('Password')).toBeTruthy();
    expect(view.getByText('Sign in')).toBeTruthy();

    // The three things this screen must never grow.
    expect(view.queryByText(/create/i)).toBeNull();
    expect(view.queryByText(/sign up/i)).toBeNull();
    expect(view.queryByText(/forgot/i)).toBeNull();
  });

  it('signs in and lets routing move the user', async () => {
    mockAuth.signInPassword.mockResolvedValue({ ok: true });
    const view = await renderWithProviders(<PasswordSignInScreen />);

    await typeInto(view, 'Email', 'review@bingd.app');
    await typeInto(view, 'Password', 'hunter22');
    await act(async () => {
      fireEvent.press(view.getByText('Sign in'));
    });

    expect(mockAuth.signInPassword).toHaveBeenCalledWith('review@bingd.app', 'hunter22');
    expect(mockNav.pushed).toEqual([]);
    expect(mockNav.replaced).toEqual([]);
  });

  /**
   * A passwordless account reaching this screen gets the same sentence as a wrong
   * password. The method under it returns one message for every refusal; what the screen
   * must not do is decorate it with a second, more specific one.
   */
  it('shows the one generic refusal and nothing more', async () => {
    mockAuth.signInPassword.mockResolvedValue({
      ok: false,
      cancelled: false,
      message: 'We could not sign you in with that email and password.',
    });
    const view = await renderWithProviders(<PasswordSignInScreen />);

    await typeInto(view, 'Email', 'ordinary@bingd.app');
    await typeInto(view, 'Password', 'guess');
    await act(async () => {
      fireEvent.press(view.getByText('Sign in'));
    });

    await waitFor(() =>
      expect(view.getByText('We could not sign you in with that email and password.', { includeHiddenElements: true })).toBeTruthy(),
    );
    expect(mockNav.pushed).toEqual([]);
    // Not routed anywhere to "finish" or "verify" an account: there is no such state on
    // this path, and inventing one would tell the person their address exists.
    expect(mockNav.replaced).toEqual([]);
  });

  it('will not submit without both fields', async () => {
    const view = await renderWithProviders(<PasswordSignInScreen />);

    await typeInto(view, 'Email', 'review@bingd.app');
    await act(async () => {
      fireEvent.press(view.getByText('Sign in'));
    });

    expect(mockAuth.signInPassword).not.toHaveBeenCalled();
  });

  it('offers a way back to the primary screen', async () => {
    const view = await renderWithProviders(<PasswordSignInScreen />);

    await act(async () => {
      fireEvent.press(view.getByText('Back to sign in'));
    });

    expect(mockNav.back).toBe(1);
  });
});

// ---------------------------------------------------------------------------

describe('The code screen', () => {
  const enter = async (view: View, code: string) => {
    await act(async () => {
      fireEvent.changeText(view.getByLabelText('Six-digit code'), code);
    });
  };

  /**
   * One mode, and the copy is the assertion.
   *
   * A screen that said "finish creating your account" to one person and "sign in" to
   * another would be telling whoever typed the address which of the two they are — from
   * the one flow whose property is that it does not know and does not say.
   */
  it('verifies a code without knowing whether the account is new', async () => {
    mockParams = { email: 'ada@bingd.app' };
    mockAuth.verifyCode.mockResolvedValue({ ok: true });
    const view = await renderWithProviders(<VerifyScreen />);

    expect(view.getByText('Check your email')).toBeTruthy();
    expect(view.queryByText(/creating your account/i)).toBeNull();

    await enter(view, '123456');
    await act(async () => {
      fireEvent.press(view.getByText('Continue'));
    });

    expect(mockAuth.verifyCode).toHaveBeenCalledWith('ada@bingd.app', '123456');
    // Nothing to navigate to: `useAuthRouting` sends a session with no profile to
    // create-profile and one with a profile to the feed.
    expect(mockNav.pushed).toEqual([]);
  });

  /**
   * **Resending, and the cooldown that keeps it usable** (founder, 2026-08-29).
   *
   * The control existed and had no bound at all, so an impatient double-tap earned
   * `over_email_send_rate_limit` — a dead end the reader cannot act on. Arriving on this
   * screen *is* the moment a code was sent, so the cooldown is armed on mount and the
   * button says how long is left rather than sitting greyed and unexplained.
   *
   * The clock is faked here and nowhere else in this file: real time cannot be waited
   * out in a unit test, and the countdown is arithmetic on `Date.now()` rather than an
   * effect that could be nudged.
   */
  it('holds the resend for a cooldown and says how long is left', async () => {
    mockParams = { email: 'ada@bingd.app' };
    const view = await renderWithProviders(<VerifyScreen />);

    // Named with the wait in it: a disabled button with no explanation is
    // indistinguishable from a broken one.
    // `1:00` on arrival: the client cooldown is the server's `max_frequency`, so the
    // minute is real and the label has to be able to render one.
    expect(view.getByText(/^Resend code in \d:\d\d$/)).toBeTruthy();

    await act(async () => {
      fireEvent.press(view.getByText(/^Resend code in/));
    });
    expect(mockAuth.sendCode).not.toHaveBeenCalled();
  });

  it('resends through the one endpoint there is, once the cooldown is out', async () => {
    jest.useFakeTimers();
    try {
      mockParams = { email: 'ada@bingd.app' };
      mockAuth.sendCode.mockResolvedValue({ ok: true });
      const view = await renderWithProviders(<VerifyScreen />);

      await act(async () => {
        jest.advanceTimersByTime(61_000);
      });

      await act(async () => {
        fireEvent.press(view.getByText('Resend code'));
      });

      expect(mockAuth.sendCode).toHaveBeenCalledWith('ada@bingd.app');
      expect(mockAuth.sendCode).toHaveBeenCalledTimes(1);
      expect(view.getByText(/New code sent/, { includeHiddenElements: true })).toBeTruthy();
      // And straight back into a cooldown, so the next tap cannot be immediate.
      expect(view.getByText(/^Resend code in/)).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });

  it('sends exactly one code however fast the button is pressed twice', async () => {
    jest.useFakeTimers();
    try {
      mockParams = { email: 'ada@bingd.app' };
      mockAuth.sendCode.mockResolvedValue({ ok: true });
      const view = await renderWithProviders(<VerifyScreen />);

      await act(async () => {
        jest.advanceTimersByTime(61_000);
      });

      // Two presses inside one frame. Both read the same render's state, which is why
      // the guard is a ref rather than the `busy` flag the buttons are drawn from.
      const button = view.getByText('Resend code');
      await act(async () => {
        fireEvent.press(button);
        fireEvent.press(button);
      });

      expect(mockAuth.sendCode).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('clears the stale rejection and the stale digits when a new code goes out', async () => {
    jest.useFakeTimers();
    try {
      mockParams = { email: 'ada@bingd.app' };
      mockAuth.verifyCode.mockResolvedValue({ ok: false, cancelled: false, message: 'x' });
      mockAuth.sendCode.mockResolvedValue({ ok: true });
      const view = await renderWithProviders(<VerifyScreen />);

      await act(async () => {
        fireEvent.changeText(view.getByLabelText('Six-digit code'), '000000');
      });
      await act(async () => {
        fireEvent.press(view.getByText('Continue'));
      });
      expect(view.getByText(/That code did not work/, { includeHiddenElements: true })).toBeTruthy();

      await act(async () => {
        jest.advanceTimersByTime(61_000);
      });
      await act(async () => {
        fireEvent.press(view.getByText('Resend code'));
      });

      // The rejection was about a code that has just been superseded, so it goes with
      // it — and the digits go too, because they belong to that code.
      expect(view.queryByText(/That code did not work/, { includeHiddenElements: true })).toBeNull();
      expect(view.getByLabelText('Six-digit code').props.value).toBe('');
      expect(view.getByText(/New code sent/, { includeHiddenElements: true })).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });

  /**
   * **The 2026-09-21 incident, pinned.**
   *
   * One successful send, one Resend tap about 55 seconds later, and GoTrue refusing with
   * "you can only request this after 5 seconds" because its per-address `max_frequency`
   * is a full minute. The old screen showed that as an error on the code field, so a new
   * user read "your signup failed" while holding a working code.
   *
   * Two things have to be true now: no error, and a countdown re-armed from the server's
   * own remainder rather than from a fresh client-side minute.
   */
  it('treats a cooldown refusal as a code already sent, not a failure', async () => {
    jest.useFakeTimers();
    try {
      mockParams = { email: 'ada@bingd.app' };
      mockAuth.sendCode.mockResolvedValue({
        ok: false,
        cancelled: false,
        message: 'You just asked for a code. Try again in 5 seconds.',
        retryAfterSeconds: 5,
      });
      const view = await renderWithProviders(<VerifyScreen />);

      await act(async () => {
        jest.advanceTimersByTime(61_000);
      });
      await act(async () => {
        fireEvent.press(view.getByText('Resend code'));
      });

      // Not an error, and not the lie that a new code went out.
      expect(view.queryByText(/cannot send/i)).toBeNull();
      expect(view.queryByText(/New code sent/, { includeHiddenElements: true })).toBeNull();
      expect(view.getByText(/already on its way/, { includeHiddenElements: true })).toBeTruthy();

      // Re-armed to the server's 5 seconds, not to a fresh 60.
      expect(view.getByText(/^Resend code in 0:0\d$/)).toBeTruthy();
      await act(async () => {
        jest.advanceTimersByTime(7_000);
      });
      expect(view.getByText('Resend code')).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });

  it('says what went wrong on a refused resend, and comes back', async () => {
    jest.useFakeTimers();
    try {
      mockParams = { email: 'ada@bingd.app' };
      mockAuth.sendCode.mockResolvedValue({
        ok: false,
        cancelled: false,
        message: 'We cannot send codes right now. Try again in a few minutes.',
      });
      const view = await renderWithProviders(<VerifyScreen />);

      await act(async () => {
        jest.advanceTimersByTime(61_000);
      });
      await act(async () => {
        fireEvent.press(view.getByText('Resend code'));
      });

      // Whatever GoTrue said, as `sendEmailCode` maps it — and nothing about whether
      // this address has an account.
      expect(view.getByText(/cannot send codes right now/, { includeHiddenElements: true })).toBeTruthy();
      expect(view.queryByText(/no account/i)).toBeNull();

      // The screen is not permanently disabled by one failure: the same countdown runs
      // and the control comes back.
      expect(view.getByText(/^Resend code in/)).toBeTruthy();
      await act(async () => {
        jest.advanceTimersByTime(61_000);
      });
      expect(view.getByText('Resend code')).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });

  /**
   * **The keyboard can be put away** (founder, iOS device pass, 2026-08-29).
   *
   * `number-pad` has no return key, so on iOS this screen had no gesture that dismissed
   * it at all. Two answers, and the test is the same for both: the native dismissal is
   * what is called, not a blur on a ref, which is the ornamental version that leaves the
   * pad on screen.
   */
  it('dismisses the keyboard when the screen outside the field is tapped', async () => {
    mockParams = { email: 'ada@bingd.app' };
    const dismiss = jest.spyOn(Keyboard, 'dismiss');
    try {
      const view = await renderWithProviders(<VerifyScreen />);
      await act(async () => {
        fireEvent.press(view.getByText('Check your email').parent as never);
      });
      expect(dismiss).toHaveBeenCalled();
    } finally {
      dismiss.mockRestore();
    }
  });

  it('offers a Done accessory the number pad does not come with', async () => {
    mockParams = { email: 'ada@bingd.app' };
    const dismiss = jest.spyOn(Keyboard, 'dismiss');
    try {
      const view = await renderWithProviders(<VerifyScreen />);
      if (Platform.OS === 'android') {
        expect(view.queryByLabelText('Done. Hides the keyboard')).toBeNull();
        return;
      }
      await act(async () => {
        fireEvent.press(view.getByLabelText('Done. Hides the keyboard'));
      });
      expect(dismiss).toHaveBeenCalled();
    } finally {
      dismiss.mockRestore();
    }
  });

  it('says a bad code is bad without saying which kind of bad', async () => {
    mockParams = { email: 'ada@bingd.app' };
    mockAuth.verifyCode.mockResolvedValue({ ok: false, cancelled: false, message: 'x' });
    const view = await renderWithProviders(<VerifyScreen />);

    await enter(view, '000000');
    await act(async () => {
      fireEvent.press(view.getByText('Continue'));
    });

    await waitFor(() => expect(view.getByText(/That code did not work/, { includeHiddenElements: true })).toBeTruthy());
  });

  it('will not submit a code that is not six digits', async () => {
    mockParams = { email: 'ada@bingd.app' };
    const view = await renderWithProviders(<VerifyScreen />);

    await enter(view, '123');
    await act(async () => {
      fireEvent.press(view.getByText('Continue'));
    });

    expect(mockAuth.verifyCode).not.toHaveBeenCalled();
  });

  it('offers a way back when the address was mistyped', async () => {
    mockParams = { email: 'typo@bingd.app' };
    const view = await renderWithProviders(<VerifyScreen />);

    await act(async () => {
      fireEvent.press(view.getByText('Use a different email'));
    });

    expect(mockNav.back).toBe(1);
  });

  it('recovers rather than waiting for a code it cannot verify', async () => {
    mockParams = {};
    const view = await renderWithProviders(<VerifyScreen />);

    expect(view.getByText('Start again')).toBeTruthy();
    await act(async () => {
      fireEvent.press(view.getByText('Back to sign in'));
    });
    expect(mockNav.replaced).toEqual(['/(auth)/sign-in']);
  });
});
