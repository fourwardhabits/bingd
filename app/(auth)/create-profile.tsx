import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, StyleSheet, TextInput, View } from 'react-native';

import {
  applyInitialVisibility,
  clearPendingDisplayName,
  createProfile,
  signOut,
  takePendingDisplayName,
  UseDifferentAccountButton,
  usernameAvailability,
  useAuth,
} from '@/features/auth';
import { OnboardingHeader } from '@/features/onboarding/OnboardingHeader';
import { useStepViewed } from '@/features/onboarding/step-viewed';
import { type TasteOnboarding } from '@/features/onboarding/use-taste-onboarding';
import { track } from '@/lib/analytics';
import { openLegal } from '@/lib/legal';
import { queryKeys } from '@/lib/query';
import { Button, Field, KeyboardScreen, Screen, SegmentedControl, Text } from '@/ui/components';
import { theme } from '@/ui/tokens';

/**
 * Onboarding step one: the account itself.
 *
 * Reached whenever a session exists without a profile, which auth.md §4 treats as a
 * real state rather than a transient one — so a user who abandons this screen and
 * reopens the app comes back to it instead of to a broken empty account.
 */
export default function CreateProfileScreen() {
  const auth = useAuth();
  const queryClient = useQueryClient();
  const router = useRouter();

  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [birth, setBirth] = useState({ day: '', month: '', year: '' });
  /**
   * **Public, because that is what the column already does** — not because this screen
   * has an opinion. PRD §22 keeps public as the product default and `profiles.visibility`
   * defaults to it, so seeding the control any other way would show somebody a choice
   * whose answer differs from what `create_profile` is about to store.
   *
   * What has changed is that the default is now *shown* before the account exists
   * rather than described in a paragraph underneath the button that creates it.
   */
  const [visibility, setVisibility] = useState<'public' | 'private'>('public');
  /**
   * The answer *and the name it is about*. Storing only the boolean lets a slow
   * reply for `ros` land while the field reads `rosalind`, and the form then reports
   * availability for a name nobody asked about.
   */
  const [checked, setChecked] = useState<{ name: string; available: boolean | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refused, setRefused] = useState(false);
  /**
   * `onboarding_step_viewed` for the form (OB-1). The account id is the one the profile
   * will be created under (`profiles.id` is `auth.users.id`), so the guard's key matches
   * the later steps'. Not on the under-13 refusal, which is not the step.
   */
  useStepViewed(auth.status === 'onboarding' ? auth.userId : 'none', 'profile', !refused);
  const monthRef = useRef<TextInput>(null);
  const dayRef = useRef<TextInput>(null);
  const yearRef = useRef<TextInput>(null);

  // Apple hands over the name exactly once, at the first authorization, and never
  // again (auth.md §3). It was parked at that moment; this is the only screen that
  // can still use it.
  useEffect(() => {
    takePendingDisplayName().then((name) => {
      if (name) setDisplayName((current) => current || name);
    });
  }, []);

  const normalised = username.trim().toLowerCase();
  const formatOk = /^[a-z0-9_]{3,24}$/.test(normalised);

  // Debounced so a five-character name is one request rather than five.
  const latest = useRef(0);
  useEffect(() => {
    if (!formatOk) return;
    const ticket = ++latest.current;
    const timer = setTimeout(async () => {
      const result = await usernameAvailability(normalised);
      // Discards a reply that a later keystroke has already made irrelevant.
      if (ticket === latest.current) setChecked({ name: normalised, available: result });
    }, 400);
    return () => clearTimeout(timer);
  }, [normalised, formatOk]);

  const settled = formatOk && checked?.name === normalised;
  const available = settled ? checked!.available : null;
  const checking = formatOk && !settled;

  const dateOfBirth = useMemo(() => {
    const month = Number(birth.month);
    const day = Number(birth.day);
    const year = Number(birth.year);
    if (!month || !day || !year || birth.year.length !== 4) return null;
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    // Constructed in UTC and read back, which rejects 31 February rather than
    // silently rolling it into March.
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
    return date.toISOString().slice(0, 10);
  }, [birth]);

  const setMonth = (value: string) => {
    const clean = value.replace(/\D/g, '').slice(0, 2);
    setBirth((b) => ({ ...b, month: clean }));
    if (clean.length === 2) dayRef.current?.focus();
  };

  const setDay = (value: string) => {
    const clean = value.replace(/\D/g, '').slice(0, 2);
    setBirth((b) => ({ ...b, day: clean }));
    if (clean.length === 2) yearRef.current?.focus();
  };

  const setYear = (value: string) => {
    const clean = value.replace(/\D/g, '').slice(0, 4);
    setBirth((b) => ({ ...b, year: clean }));
  };

  const usernameError = () => {
    if (!username) return undefined;
    if (!formatOk) return '3–24 characters: lowercase letters, numbers, or underscores.';
    if (available === false) return 'That one is taken. Try another.';
    return undefined;
  };

  // `available !== false` rather than `=== true`: an availability check that could
  // not complete must not block signup, because the insert is the real authority and
  // it will refuse the name if it is taken. Requiring a successful check would make
  // a flaky connection look like a permanently unavailable username.
  const ready = formatOk && available !== false && dateOfBirth !== null && !busy;
  const birthError =
    birth.month.length === 2 && birth.day.length === 2 && birth.year.length === 4 && !dateOfBirth
      ? 'Enter a real date in MM/DD/YYYY.'
      : undefined;

  const submit = async () => {
    if (!dateOfBirth) return;

    // auth.md §4 requires an under-13 signup to be refused *and deleted*. That makes
    // a mistyped year destructive in a way no other field on this screen is, so the
    // date is confirmed before it is sent rather than after.
    const confirmed = await confirmDateOfBirth(dateOfBirth);
    if (!confirmed) return;

    setBusy(true);
    setError(null);
    try {
      // Passed rather than read again inside: the guard above is what proves it is
      // there, and a guard TypeScript cannot see across a function boundary is a cast
      // waiting to be written.
      await create(dateOfBirth);
    } finally {
      // **Cleared in a `finally`, after everything the submission does.**
      //
      // It used to be cleared the moment `create_profile` answered, which left the
      // button live while the visibility write was still in flight — so a second tap
      // could earn `already_exists`, invalidate the profile query, and let the router
      // gate admit somebody into the app before the account they asked to be private
      // was private. Review 41's first Major. The flag has to cover the whole act, not
      // the first call in it.
      setBusy(false);
    }
  };

  /**
   * The privacy choice, applied to whatever account this submission left behind.
   *
   * After `create_profile` rather than inside it: the RPC takes no visibility and giving
   * it one is a migration. `set_profile_visibility` is the same function the Privacy
   * screen calls, so this is the existing path rather than a second one.
   *
   * **Awaited before the gate is opened**, so that a private account is private before
   * the app lets anyone in — a beat spent public is a beat during which somebody's first
   * ranking is readable.
   *
   * **Not blocking.** A refusal leaves a real account with the default setting, and
   * holding somebody on a signup form for an account they already have is exactly the
   * dead end `already_exists` exists to prevent. They are told instead, and pointed at
   * the screen that finishes the job.
   *
   * A no-op for Public, which is the column default — so the only account this can ever
   * change is one whose owner asked for *more* privacy than they were about to get.
   * That is what makes it safe to call on the two uncertain outcomes below as well as on
   * the certain one.
   */
  const applyVisibility = async () => {
    const applied = await applyInitialVisibility(visibility);
    if (!applied.ok) {
      Alert.alert(
        'Your account is ready',
        'We could not set your profile to private just now. You can turn it on in Settings › Privacy.',
      );
    }
  };

  /** The gate re-reads the profile and moves the user. Navigating here would race it. */
  const openTheGate = () =>
    queryClient.invalidateQueries({
      queryKey: queryKeys.myProfile(auth.status === 'onboarding' ? auth.userId : 'none'),
    });

  const create = async (dateOfBirth: string) => {
    const result = await createProfile({
      username: normalised,
      displayName: displayName.trim() || null,
      dateOfBirth,
    });

    switch (result.outcome) {
      case 'created':
        // `created` only. `already_exists` below is a replay of an account that was
        // already there, and counting it would report a second signup for one person.
        track({ name: 'signup_completed' });
        /**
         * The profile step's completion, at the same moment and under the same rule
         * (OB-1, 2026-11-14). It was never sent before this build — the flow's first step
         * was the one step without a completion — so a funnel over older builds starts
         * at `pick`. `already_exists` is a replay and sends neither.
         */
        track({
          name: 'onboarding_step_completed',
          props: { step: 'profile', outcome: 'continued' },
        });
        /**
         * **A profile the server has just created belongs in the taste flow, and this
         * process knows it without asking** (pre-GTM audit, 2026-09-07).
         *
         * The first-run check is bounded at four seconds (`use-taste-onboarding.ts`),
         * and a timeout answers "not needed", because for the whole population that is
         * the safe answer: an existing account losing the app is worse than a new one
         * losing a suggestion. But *here* the population is one account, and `created`
         * is the server's own word that it has nothing in it — no ranking, no logged
         * title, no phase on this device. Seeding the check's cache with that answer
         * means the gate routes a brand-new account into Build your taste from what is
         * already known, rather than from two counts that can hang and strand it on an
         * empty Feed with nothing to show. The same answer the counts would give, minus
         * the two round trips and the deadline.
         *
         * `created` only — `already_exists` says nothing about the account's contents —
         * and the screen's own `begin` still refuses to enrol an account whose phase is
         * already decided, so nothing here can put an established reader through the
         * flow. Re-evaluation stays what it was for every other path: a timed-out
         * account is asked again on its next launch.
         */
        if (auth.status === 'onboarding') {
          queryClient.setQueryData<TasteOnboarding>(queryKeys.tasteOnboarding(auth.userId), {
            ranked: 0,
            needed: true,
          });
        }
        await clearPendingDisplayName();
        await applyVisibility();
        await openTheGate();
        return;

      /**
       * A profile that exists already — which, on a screen only reachable without one,
       * is almost always this signup's own first attempt committing and losing its
       * reply.
       *
       * **So the visibility still has to be applied here**, and review 41's first Major
       * is the reason: the retry that lands on this branch is the same person making the
       * same choice, and skipping it admits them to an account that is public because
       * their first attempt is the one that won.
       *
       * The remaining case — a genuinely pre-existing account, created on another device
       * between the gate's read and this call — is safe for the same reason the helper
       * above is: Public writes nothing, so nothing can be made *more* visible than its
       * owner left it.
       */
      case 'already_exists':
        await applyVisibility();
        await openTheGate();
        return;

      case 'under_13':
        // The account is already gone server-side. Ending the session locally keeps
        // the app from holding a token for a user that no longer exists.
        setRefused(true);
        await signOut();
        return;

      case 'username_taken':
        setChecked({ name: normalised, available: false });
        return;

      default:
        // The request was never answered, so the profile may exist. Re-reading it is
        // what lets the gate move somebody who already has an account instead of
        // leaving them on a form that will only ever answer `already_exists`
        // (`lib/write-outcome.ts`). Independent review 21e's invariant.
        //
        // **And the visibility goes with it** — review 41's second Major. This branch
        // is the one that admits a user on an *unproven* account, so it is the branch
        // where an unapplied Private is most likely to go unnoticed: the person is
        // shown an error, carried into the app by the gate anyway, and never told their
        // choice was dropped. `set_profile_visibility` raises 42704 when there is no
        // profile, which `applyInitialVisibility` reports as a failure rather than
        // throwing, so calling it on a maybe-account costs one refused request.
        if (result.outcome === 'failed' && result.changed) {
          await applyVisibility();
          await openTheGate();
        }
        setError(result.message);
    }
  };

  if (refused) {
    return (
      <Screen airy includeBottomInset>
        <Text variant="title1" heading="page" accessibilityRole="header">bingd is for ages 13 and over</Text>
        <Text variant="body" tone="secondary">
          We could not create this account with that date of birth. We have not kept your
          details.
        </Text>
        {/*
          Without this the screen is a dead end. The session is already signed out, and
          routing only moves signed-out users who are *outside* the auth group, so it
          leaves this screen alone and there is nothing to tap. The only way out is
          force-quitting the app, which reads as a crash. Navigating explicitly rather
          than clearing `refused`, which would show the signup form to a signed-out user.
        */}
        <Button
          label="Done"
          kind="secondary"
          onPress={() => router.replace('/(auth)/sign-in')}
        />
      </Screen>
    );
  }

  return (
    <Screen includeBottomInset>
      {/**
       * **The flow's own chrome, because this screen is inside the flow now** (founder's
       * reordering, 2026-09-09).
       *
       * `FLOW_STEPS` has counted `profile` as the third of eight since the flow was
       * written; what changed is that the form now actually sits there, between *How
       * bingd. helps* and the picker. Without the header the progress line would appear
       * on the two screens before it, vanish for this one, and come back — which reads as
       * having left the flow and returned to it.
       *
       * Nothing else about the screen moves. The age gate, the birthday, the visibility
       * default and the Terms line are exactly where they were, and they are still what
       * every ranking write downstream depends on.
       */}
      <OnboardingHeader step="profile" />
      {/* What this replaced was `KeyboardAvoidingView` with `behavior: undefined` on
          Android — which is not a behaviour, it is a deferral to
          `windowSoftInputMode=adjustResize`. Under edge-to-edge the window does not
          resize, so on the platform this app ships to first the component did nothing
          at all, and the birthday fields in the lower half of this form were behind
          the keyboard that had just been opened to fill them in. */}
      <KeyboardScreen contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* **One line, not three.** The founder's screenshot of this screen on a
            physical device is mostly prose: an intro paragraph, a hint under every
            field, a paragraph about privacy under the button, and the legal line. The
            fields themselves — which are the whole point — were the smallest part of
            it. What survives here is the half of the sentence that is a *fact the
            reader needs before typing*; "you can change it later, once a month" is
            true, is not needed now, and is on the Settings screen that changes it. */}
        <View style={styles.intro}>
          {/* `Pick your name` described one of the four things this screen asks for. The
              title changed with the founder's flow; nothing else on the screen did, and
              the age gate, the birthday, the visibility default and the Terms line are all
              exactly where they were. */}
          <Text variant="title1" heading="page" accessibilityRole="header">Set up your profile</Text>
          {/* `body`, not `footnote` (Onboarding 2.0, OB-2): the one sentence under the title
              is the reason for the field below it, and it was the smallest text on the
              screen. It names the app because a username is how friends find you *on
              bingd*, not in general. */}
          <Text variant="body" tone="secondary">
            Your username is how friends find you on bingd.
          </Text>
        </View>

        <View style={styles.form}>
          <Field
            label="Username"
            value={username}
            onChangeText={setUsername}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="username-new"
            maxLength={24}
            editable={!busy}
            error={usernameError()}
            // The steady-state hint is gone: the rule it stated is already in
            // `usernameError`, which says it at the moment it is broken and in more
            // useful words. A permanent line restating a constraint nobody has hit yet
            // is a line of prose per field, which is what made this screen long.
            hint={
              checking
                ? 'Checking…'
                : available === true
                  ? 'Available.'
                  : settled && available === null
                    ? 'Could not check just now. You can still continue.'
                    : undefined
            }
          />

          <Field
            label="Display name"
            value={displayName}
            onChangeText={setDisplayName}
            autoCapitalize="words"
            maxLength={50}
            editable={!busy}
            hint="Optional."
          />

          <View style={styles.birth}>
            <Text variant="caption" tone="secondary">
              Date of birth
            </Text>
            {/* **The question a beta tester actually asked.**
                The screen collected a birthday with no explanation at all — the two
                fields above it both carry a hint and this block carried none, so the
                only place the reason appeared was the refusal screen, which you see
                only if you are turned away.

                **"It is never shown to anyone" is gone, on founder review.** It was the
                broadest sentence on the screen and the only one this app cannot keep on
                its own account: "shown to anyone" reads as a claim about everything that
                ever touches the value — staff, processors, whoever operates the database
                — and what is actually true is narrower and checkable. The date lands in
                `profile_private`, which has RLS enabled with no policy and no select
                grant, so no API returns it to anybody including the person who typed it;
                it is on the analytics denylist; and nothing renders it on a profile.
                "Private and isn't shown on your profile" states exactly that and nothing
                wider. The whole handling story belongs in the Privacy Policy, which is
                linked at the foot of this screen.

                **"May use age to improve recommendations" is gone, on founder review
                after build 11.** It was a hedge written on the reasoning that nothing
                personalises from age *yet* — but a hedge about a thing the product does
                not do is still a sentence a reader takes as a reason their birthday was
                asked for, and it was the only clause on this screen describing a use that
                does not exist. `date_of_birth` lives in `profile_private` and its one
                reader anywhere is the 13+ comparison in `create_profile`
                (`date_of_birth <= current_date - interval '13 years'`); no recommendation,
                slate, taste or match path reads it. So the screen now names the only use
                there is.

                What is deliberately *not* here: "we don't save it", which would be false,
                and any broad promise such as "we never sell your data" — the kind of
                sentence this screen cannot keep on its own account. The handling story
                belongs in the Privacy Policy, linked at the foot of this screen.

                **Copy only.** Storage, the age threshold, the analytics denylist and the
                RLS on `profile_private` are untouched by this change. */}
            <Text variant="caption" tone="tertiary">
              Your birthday isn’t shown on your profile. We use it to confirm age
              eligibility.
            </Text>
            <View style={styles.birthRow}>
              <View style={styles.birthDay}>
                <Field
                  ref={monthRef}
                  label="Month"
                  value={birth.month}
                  onChangeText={setMonth}
                  keyboardType="number-pad"
                  inputMode="numeric"
                  maxLength={2}
                  editable={!busy}
                  returnKeyType="next"
                  onSubmitEditing={() => dayRef.current?.focus()}
                  error={birthError}
                />
              </View>
              <View style={styles.birthDay}>
                <Field
                  ref={dayRef}
                  label="Day"
                  value={birth.day}
                  onChangeText={setDay}
                  keyboardType="number-pad"
                  inputMode="numeric"
                  maxLength={2}
                  editable={!busy}
                  returnKeyType="next"
                  onSubmitEditing={() => yearRef.current?.focus()}
                  error={birthError}
                />
              </View>
              <View style={styles.birthYear}>
                <Field
                  ref={yearRef}
                  label="Year"
                  value={birth.year}
                  onChangeText={setYear}
                  keyboardType="number-pad"
                  inputMode="numeric"
                  maxLength={4}
                  editable={!busy}
                  returnKeyType="done"
                  error={birthError}
                />
              </View>
            </View>
          </View>

          {/**
            * **The choice, above the button that acts on it.**
            *
            * It used to be a paragraph *under* Create my account saying the account
            * starts public and can be changed in Settings — a description of a decision
            * already taken rather than a decision offered. The founder's correction is
            * that somebody should see and set this before the account exists.
            *
            * **The helper text is held to what the schema actually does.** A private
            * account is still findable: `search_users` moved to `can_discover_profile`
            * on 2026-08-19 precisely so somebody who knows you can find you and ask,
            * while `can_view_profile` keeps rankings, watchlist, reviews and activity
            * behind approval. So the sentence says "people can still find you" rather
            * than promising invisibility — the Privacy screen already learned this
            * lesson once, and a signup screen that overstates the protection is the
            * sentence somebody decides what to write against.
            *
            * The default stays Public (PRD §22), which is the column default too. The
            * control shows it rather than changing it.
            */}
          <View style={styles.visibility}>
            <Text variant="caption" tone="secondary">
              Profile visibility
            </Text>
            <SegmentedControl
              label="Profile visibility"
              value={visibility}
              onChange={setVisibility}
              disabled={busy}
              testID="profile-visibility"
              options={[
                {
                  id: 'public',
                  label: 'Public',
                  hint: 'Anyone can see your rankings and reviews.',
                },
                {
                  id: 'private',
                  label: 'Private',
                  hint: 'Only approved followers can see your activity.',
                },
              ]}
            />
            <Text variant="caption" tone="tertiary">
              {visibility === 'public'
                ? 'Anyone can see your rankings and reviews.'
                : 'People can still find you, but only approved followers can see your activity.'}
            </Text>
          </View>

          {error ? (
            <Text variant="caption" tone="action">
              {error}
            </Text>
          ) : null}

          <Button
            label={busy ? 'Creating…' : 'Create my account'}
            onPress={submit}
            disabled={!ready}
            disabledReason={
              busy
                ? 'Creating your account.'
                : 'Choose an available username and enter your date of birth.'
            }
          />

          {/* The paragraph that used to sit here — "Your account starts public, so
              people can find you and see what you rank. You can make it private
              whenever you like, in Settings." — is gone, and its job went with it. It
              existed because visibility was set by a column default and by nothing the
              reader did, so a sentence after the fact was the only way they would ever
              learn. There is a control above the button now, so the same sentence would
              be describing a choice the reader has just made for themselves. */}

          {/* **The acknowledgment, and deliberately not a checkbox.**

              A sentence under the button that creates the account is the standard
              form, and it is the honest one here: the act of creating the account is
              the agreement, so a tick box beside it asks the user to confirm the thing
              they are already doing. The two links are the substance — an
              acknowledgment referring to documents nobody can reach is worse than
              none, because it claims consent to something unread and unreachable.

              **Nothing is persisted, and that is a decision rather than an omission.**
              Storing an accepted-version stamp is what a product needs when it intends
              to *re-prompt* on a change — a versioned Terms table, a gate on the next
              launch, a screen that blocks the app until somebody taps Agree. None of
              that exists, none of it is planned for public v1, and adding the column
              now would be a legal data model with no reader, which is the kind of
              thing that later gets treated as evidence of a process that was never
              run. The account's creation timestamp already records when somebody
              agreed to the Terms as they stood that day. */}
          <Text variant="caption" tone="tertiary">
            By creating an account, you agree to the{' '}
            <Text
              variant="caption"
              tone="action"
              accessibilityRole="link"
              accessibilityHint="Opens in your browser"
              onPress={() => openLegal('terms')}
            >
              Terms of Use
            </Text>{' '}
            and{' '}
            <Text
              variant="caption"
              tone="action"
              accessibilityRole="link"
              accessibilityHint="Opens in your browser"
              onPress={() => openLegal('privacy')}
            >
              Privacy Policy
            </Text>
            .
          </Text>

          {/* **The way out of the wrong account.** This screen is reached signed in but
              before Settings exists to sign out from, and on iOS a Keychain session can
              survive a reinstall — so without this, an account somebody did not mean to
              enter holds the phone. Quiet and last, because it is an exit rather than a
              step. See `UseDifferentAccountButton` for the semantics. */}
          <UseDifferentAccountButton />
        </View>
      </KeyboardScreen>
    </Screen>
  );
}

/**
 * A real confirmation rather than a courtesy one. The consequence of an under-13
 * date is deletion, so the number is read back in words the user can check at a
 * glance instead of as the three boxes they just typed.
 */
function confirmDateOfBirth(iso: string) {
  const readable = new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

  return new Promise<boolean>((resolve) => {
    Alert.alert(
      'Is this your date of birth?',
      `${readable}\n\nPlease confirm this is correct before continuing.`,
      [
        { text: 'Change it', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Yes, that is right', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  // Tightened along with the prose. The gap between the heading and the form was
  // `space[8]` on a screen that also padded itself `space[8]` top and bottom — three of
  // the largest steps in the scale, on the one screen with the most to fit.
  // `justifyContent` stays `center` so a short form still sits mid-screen on a large
  // phone rather than clinging to the status bar.
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    gap: theme.space[5],
    paddingHorizontal: theme.layout.gutter,
    paddingVertical: theme.space[6],
  },
  intro: { gap: theme.space[2] },
  form: { gap: theme.space[4] },
  birth: { gap: theme.space[2] },
  visibility: { gap: theme.space[2] },
  birthRow: { flexDirection: 'row', gap: theme.space[3] },
  birthDay: { flex: 1 },
  birthYear: { flex: 1.4 },
});
