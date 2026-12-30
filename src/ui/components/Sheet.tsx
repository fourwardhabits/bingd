import { Ionicons } from '@expo/vector-icons';
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import {
  Animated,
  Modal,
  PanResponder,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { theme, createThemedStyles, useTheme } from '../tokens';
import { BottomInsetPaidContext } from './DismissFooter';
import { Text } from './Text';
import { useStableBottomInset } from './use-stable-bottom-inset';
import { useKeyboardHeight } from './use-keyboard-height';

export type SheetProps = {
  visible: boolean;
  onClose: () => void;
  /** Announced when the sheet opens. */
  label: string;
  children: React.ReactNode;
  /**
   * Called when iOS has **finished** dismissing the presented view controller.
   *
   * ---------------------------------------------------------------------------
   * WHY THIS EXISTS, AND WHY IT IS OPTIONAL
   *
   * Almost every caller in this app renders `<Sheet visible ...>` — the literal `true` —
   * and dismisses by unmounting the component. That is fine when nothing else wants the
   * screen next: UIKit is asked to dismiss, and the frame it takes to animate is nobody's
   * business.
   *
   * It is **not** fine when a second sheet is mounted in the same commit, because UIKit
   * cannot present a view controller while it is still dismissing another from the same
   * presenter. The presentation is refused, React believes it succeeded, and the window
   * that is left behind is transparent and swallows every touch — the screen underneath
   * draws correctly and is dead. Force-quitting clears it because the window is
   * process-local. That is the 2026-09-10 onboarding freeze, reproduced twice.
   *
   * So a caller that hands straight over to another sheet keeps this one mounted, sets
   * `visible` false, waits for this callback, and only then mounts the next.
   *
   * **`app/onboarding/taste.tsx` is the only caller doing that today**, and deliberately
   * so: it is the one place the failure was reproduced on a device.
   *
   * ---------------------------------------------------------------------------
   * THE REST OF THE CLASS IS KNOWN, AND IS NOT FIXED HERE
   *
   * The audit of 2026-09-10 found the same unserialised swap — one `<Modal>` unmounted
   * and another presented in the same commit — in six more places, none of them ever
   * reported:
   *
   *   - `app/(tabs)/log.tsx` and `app/title/[id].tsx`, log sheet <-> comparison, both ways
   *   - `app/(tabs)/log.tsx`, `SeasonPicker` -> log sheet
   *   - `app/title/[id].tsx`, the Ranked options sheet -> log, comparison, or an `Alert`
   *   - `src/features/profile/ProfileMenu.tsx`, Report -> `ReportSheet`, Block -> `Alert`
   *
   * They are held for a separate change on the founder's decision, so that the release
   * carrying the reproduced fix stays small enough to trust. The work exists on
   * `defer/modal-handoff-audit` with a `useSheetHandoff` hook that generalises what
   * `taste.tsx` does by hand.
   *
   * **Two warnings for whoever picks that up.** The audit's own list was wrong twice
   * before it was right — its first pass enumerated named sheet *components* and so
   * missed a bare `<Modal>` and an inline one; a later pass missed the profile menu — so
   * treat any list of these as the state of a search rather than a proof. And an `Alert`
   * counts: it is a `UIAlertController` presented from the same view controller.
   *
   * **Do not "simplify" a serialised handover back into a pair of `setState` calls.**
   * That is precisely the shape of the bug, and it does not look like one: the screen
   * renders perfectly and stops accepting touches.
   *
   * A caller that opens *one* sheet and closes it back to the screen underneath needs
   * none of this and passes the literal `true`, as most of them do.
   *
   * **iOS only.** React Native fires `onDismiss` on iOS and not on Android, which is
   * correct rather than a gap: an Android modal is a view in the same window and has no
   * presentation to serialise against. Callers branch on the platform rather than waiting
   * for a callback that will not arrive.
   */
  onDismissed?: () => void;
  /**
   * Called when iOS has **finished presenting** this sheet.
   *
   * The mirror of `onDismissed`, and it closes the same hazard from the other side.
   * **UIKit will not run a dismissal issued while the presentation is still animating** —
   * it refuses it and never calls the completion — so a caller that can ask for a
   * dismissal within the first third of a second of opening must wait for this first, or
   * its `onDismissed` never arrives and the sheet sits over a dead screen. That is the
   * freeze again, on the exit leg.
   *
   * It is reachable in onboarding and only there: the first title on a new account has an
   * empty band, so `rank_start` "places it outright" and the comparison sheet is finished
   * with a round trip after it opened — before it has finished appearing.
   */
  onShown?: () => void;
  /**
   * **Pinned below the content, never inside its scroll** (founder spec §4, 2026-11-13).
   *
   * Usually a `DismissFooter`. With a footer the content area flexes to the room the sheet
   * has left after its handle and footer, so a `ScrollView` inside it with
   * `flexShrink: 1` (or `flex: 1` in a `dense` sheet) scrolls to its last row and that
   * row finishes *above* the footer rather than under it. No fixed `maxHeight` on a list
   * is needed, and none should be added: a cap is what made Profile Collection cramped.
   *
   * The sheet pays the bottom safe-area inset under the footer, once.
   */
  footer?: ReactNode;
  /**
   * How much of the screen the sheet takes (founder spec §4: "do not force every sheet to
   * an identical height").
   *
   *   - `short` (default): sized to its content, up to 90%. Selection and statement sheets.
   *   - `dense`: **an alias of `size="standard"` since FU1113-B** — the standard 85% height
   *     replaced the 90% this used to take.
   */
  density?: 'dense' | 'short';
  /**
   * **The standard browsing sheet** (FU1113-B, 2026-11-13).
   *
   *   - `content` (default): today's behaviour — sized to its content, up to 90%.
   *   - `standard`: a fixed height of `STANDARD_SHEET_FRACTION` (85%) of the window below
   *     the top safe-area inset, whatever the content — so a list sheet is the same size
   *     with four rows or four hundred, loading or loaded, and never jumps. The header the
   *     caller draws first stays put, the content flexes and scrolls, and the `footer`
   *     (`DismissFooter`) is pinned under it, safe-area aware, never over a row.
   *
   * For full-size browsing lists only: Profile Collection, Following / Followers, Awards,
   * Group Recommendations and their like. Never confirmations, menus, inline editors, the
   * log and ranking sheets, Report or small pickers — those stay `content`.
   *
   * With the keyboard open the sheet may shrink below the standard height (it still never
   * exceeds 90% of what the keyboard leaves), so the footer and any field in it stay above
   * the keyboard.
   */
  size?: SheetSize;
  /**
   * **Swipe to expand and to dismiss** (founder iPhone QA, 2026-11-24). Opt-in; every
   * other sheet is exactly as it was.
   *
   * The grab area — the handle and `header` — answers a vertical drag: up expands the
   * sheet from its content height to the standard 85% (`STANDARD_SHEET_FRACTION`), down
   * collapses an expanded sheet or, from its content height, dismisses it (`onClose`, the
   * same way out as the backdrop and Android Back). Only the grab area drags, so a scroll
   * inside the content is never mistaken for a dismissal, and a plain tap on something in
   * the header (its Close) is still a tap. Content that should grow into the expanded
   * height reads `useSheetExpanded()`.
   */
  draggable?: boolean;
  /** Drawn in the grab area under the handle: a title and a Close, for a `draggable` sheet. */
  header?: ReactNode;
  /**
   * Honey Group Recommendations: the whole height the keyboard leaves, square-cornered, with
   * no handle or scrim and the header below the real safe top. Every other sheet is unchanged.
   */
  fullPage?: boolean;
  /** The artwork fills the top inset. Its controls pay the inset themselves. */
  immersiveArtwork?: boolean;
};

/** Whether a `draggable` sheet has been swiped up to its expanded height. */
const SheetExpandedContext = createContext(false);
export const useSheetExpanded = () => useContext(SheetExpandedContext);

/** How far a drag must travel to count, and how fast a flick must be. */
const DRAG_THRESHOLD = 60;
const FLICK_VELOCITY = 0.8;

/**
 * What a released drag on a `draggable` sheet's grab area means, decided apart from the
 * gesture plumbing so it can be stated and tested on its own: down collapses an expanded
 * sheet and closes one at its content height; up expands; anything short is nothing.
 */
export function dragOutcome(
  dy: number,
  vy: number,
  expanded: boolean,
): 'close' | 'collapse' | 'expand' | 'stay' {
  if (dy > DRAG_THRESHOLD || vy > FLICK_VELOCITY) return expanded ? 'collapse' : 'close';
  if (dy < -DRAG_THRESHOLD || vy < -FLICK_VELOCITY) return expanded ? 'stay' : 'expand';
  return 'stay';
}

export type SheetSize = 'content' | 'standard';

/**
 * The standard sheet's share of the usable window height (FU1113-B). 85% since founder QA,
 * 2026-11-16: 90% felt too tall on Group Recommendations, 80% too short.
 */
export const STANDARD_SHEET_FRACTION = 0.85;

/**
 * The standard sheet's height in points: `STANDARD_SHEET_FRACTION` of the window height
 * less the top safe-area inset — the status bar or notch is not room a sheet can use.
 */
export function useStandardSheetHeight(): number {
  const { height } = useWindowDimensions();
  const { top } = useSafeAreaInsets();
  return Math.round(STANDARD_SHEET_FRACTION * (height - top));
}

/**
 * The modal pattern for the whole app (design-system.md §8).
 *
 * It was specified there from the start and never built: `LogSheet`, `RankingSheet`
 * and `SeasonPicker` each reached for `<Modal presentationStyle="pageSheet">`, which
 * is a *full-height* native sheet. That is the reason the log flow reads as a
 * sequence of screens rather than as one small act — a page-sheet has to be filled,
 * so the content inside it spreads out to justify the height it was given.
 *
 * This anchors to the bottom and takes only the height its content needs, up to 90%.
 * The context the user was looking at stays visible above it, which is what makes
 * logging feel incidental (Beli 224, reference-notes.md §2).
 *
 * The backdrop is capped at 40% per §8: a warm light ground under a heavy scrim turns
 * muddy rather than dark.
 *
 * **It rises with the keyboard, which is the founder's device finding answered at the
 * one place that fixes every sheet at once.** A bottom-anchored sheet with a composer
 * at its foot — comments, the note in the log sheet, a goal's target — is covered by
 * the keyboard *by construction* on Android, where edge-to-edge means the window never
 * resizes and `adjustResize` has nothing to adjust. The measured height goes on the
 * root's padding rather than the sheet's margin, which does two things with one value:
 * it lifts the sheet clear, and it re-resolves `maxHeight: '90%'` against the space
 * that is actually left, so a tall sheet shrinks instead of running off the top.
 */
export function Sheet({
  visible,
  onClose,
  label,
  children,
  onDismissed,
  onShown,
  footer,
  density = 'short',
  size = 'content',
  draggable = false,
  header,
  fullPage = false,
  immersiveArtwork = false,
}: SheetProps) {
  const styles = useStyles();
  const keyboard = useKeyboardHeight();
  const pageInsets = useSafeAreaInsets();
  const bottomInset = useStableBottomInset();
  const standardHeight = useStandardSheetHeight();
  /** `density="dense"` is the old name for the standard sheet. */
  const standard = size === 'standard' || density === 'dense';

  /**
   * The foot of every sheet in the app, decided in one place.
   *
   * A bottom-edge safe area is right about the device and wrong about the design: it
   * pads by the inset and by *nothing else*, so on a display that reports no bottom
   * inset — an Android device with three-button navigation, a simulator, every test —
   * a sticky footer’s buttons finish flush against the edge of the sheet. The founder
   * found that twice on one device, on Collection Filters and on Bingd Awards, which
   * are simply the two sheets whose last element is a button rather than a list.
   *
   * A sum, not `Math.max` (founder, physical-device QA, 2026-09-25; `Sheet.test.tsx`,
   * "the bottom edge"): the inset says how much room the hardware takes and the gutter how
   * much the design wants, so they add. With `Math.max`, a phone reporting a 48pt
   * navigation bar gave the last row 48pt of system clearance and none of the app's own
   * spacing. Never less than a gutter, even where the system reports no inset.
   */
  const bottomPadding = bottomInset + theme.space[4];
  /**
   * The structured form: content that flexes, and a footer pinned under it. Opted into by
   * passing `footer` or `density`, so the sheets that do neither keep exactly the layout
   * they had — their children are direct children of the body, as before.
   */
  const structured = footer !== undefined || standard;

  /**
   * **A dismissal is never asked for before the presentation has finished.**
   *
   * UIKit refuses a dismissal issued while the presentation is still animating, and it
   * never runs the completion — so `onDismiss` never arrives, a caller waiting on it waits
   * for ever, and the sheet sits over a screen that takes no touches. It is the freeze
   * again, from the other side, and it is reachable wherever a sheet can be closed within
   * about a third of a second of opening: a backdrop tap as it slides up, or a placement
   * that lands that fast because the first title on a new account has an empty band.
   *
   * Enforcing it **here** rather than in each caller's state machine is the whole point.
   * Three separate paths reached it in onboarding alone — the placement, the comparison
   * sheet's own dismissal, and the bucket sheet's — and each would have needed its own
   * `shown` flag and its own guard. One rule in the primitive covers every path, every
   * caller, and every path added later.
   *
   * `held` is only ever true between being asked to close and iOS confirming the sheet
   * arrived, so a caller that passes the literal `true` never reaches it.
   *
   * **What this does not cover**, stated so nobody reads more into it: the mirror case, a
   * presentation asked for while a dismissal is still animating. `shown` is cleared in
   * `onDismiss`, so it is still true for the whole slide-out and `held` is false there.
   * Reaching it needs `visible` driven false then true again inside about 300ms, which no
   * caller in the app does: onboarding’s step machine refuses the re-entry
   * itself, and the two other dynamic callers would need a double tap inside the animation.
   * The handoffs that could reach it belong to the deferred audit, not to this fix.
   */
  const [shown, setShown] = useState(false);
  const [asked, setAsked] = useState(visible);
  // Adjusted during render rather than in an effect or a ref: React's own answer for state
  // that has to follow a prop. It is conditional and idempotent, so it settles in the same
  // pass and never loops.
  if (visible && !asked) setAsked(true);
  const held = !visible && asked && !shown;

  /**
   * The drag. `expanded` is state because the height and the content's room render from
   * it; the drag's own offset is an `Animated.Value`, because following a finger through
   * React state would re-render the sheet on every frame. The responder follows `onClose`
   * and `expanded`; nothing re-renders during a drag, so it is never replaced mid-gesture.
   */
  const [expanded, setExpanded] = useState(false);
  if (!visible && expanded && !held) setExpanded(false);
  const [drag] = useState(() => new Animated.Value(0));
  const responder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) =>
          Math.abs(g.dy) > 8 && Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderMove: (_, g) => {
          // Only a downward drag moves the sheet; an upward one is answered on release.
          drag.setValue(Math.max(0, g.dy));
        },
        onPanResponderRelease: (_, g) => {
          Animated.spring(drag, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start();
          const outcome = dragOutcome(g.dy, g.vy, expanded);
          if (outcome === 'close') onClose();
          else if (outcome === 'collapse') setExpanded(false);
          else if (outcome === 'expand') setExpanded(true);
        },
        onPanResponderTerminate: () => {
          Animated.spring(drag, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start();
        },
      }),
    [drag, expanded, onClose],
  );
  const grows = draggable && expanded;

  return (
    <Modal
      visible={visible || held}
      transparent
      animationType="slide"
      onRequestClose={onClose}
      onDismiss={() => {
        // Ready for the next presentation of this same sheet.
        setShown(false);
        setAsked(false);
        onDismissed?.();
      }}
      onShow={() => {
        setShown(true);
        onShown?.();
      }}
      accessibilityViewIsModal
      statusBarTranslucent
    >
      {/**
       * **Nothing in a dismissing sheet answers, and this is where that is decided once.**
       *
       * iOS keeps a modal's children mounted for the whole slide-out, so every control on
       * a sheet that is closing is still live: its Close button, its Done, its chips, and
       * the backdrop behind them. Any of them taken during that window unmounts this
       * `<Modal>` **mid-dismissal**, which is the operation the whole serialisation exists
       * to avoid, and it lands the screen in exactly the state it was fixed out of.
       *
       * Guarding the handlers one at a time was the first attempt and an independent
       * review found the ones that had been missed — a sheet has more ways out than
       * anybody enumerates correctly. `pointerEvents` is the same rule stated once, for
       * every sheet in the app and every control on it, including ones added later.
       *
       * Only reachable for a caller that drives `visible`; the twenty-odd callers that
       * pass the literal `true` are unaffected, because it is never false for them.
       */}
      <View
        pointerEvents={visible ? 'auto' : 'none'}
        style={[styles.root, keyboard > 0 && { paddingBottom: keyboard }]}
      >
        {/* Tapping away closes.

            Hidden from the accessibility tree on purpose. Every sheet in the app
            carries its own labelled Close control, and an accessible scrim would put
            a *second* element called "Close" in front of a screen reader before it
            reached any of the content — two identical announcements for the same
            action. Dismissal stays available to those users through that control and
            through the hardware back button, which `onRequestClose` handles. */}
        {fullPage ? null : (
          <Pressable
            style={styles.backdrop}
            onPress={onClose}
            accessibilityElementsHidden
            importantForAccessibility="no"
          />
        )}
        <Animated.View
          testID="sheet-body"
          style={[
            styles.sheet,
            (standard || grows) && { height: standardHeight },
            { paddingBottom: footer !== undefined ? bottomInset : bottomPadding },
            draggable && { transform: [{ translateY: drag }] },
            fullPage && [styles.page, { paddingTop: immersiveArtwork ? 0 : pageInsets.top, backgroundColor: theme.surface.base }],
          ]}
          accessibilityLabel={label}
        >
          {draggable ? (
            <View testID="sheet-grab" {...responder.panHandlers}>
              <View
                style={styles.handle}
                accessibilityElementsHidden
                importantForAccessibility="no"
              />
              {header}
            </View>
          ) : fullPage ? null : (
            <View
              style={styles.handle}
              accessibilityElementsHidden
              importantForAccessibility="no"
            />
          )}
          <SheetExpandedContext.Provider value={grows}>
            <BottomInsetPaidContext.Provider value>
              {/* A draggable sheet always has the wrapper, so expanding or collapsing only
                  restyles it: changing the tree would remount the content — a composer and
                  its unsent words with it (Codex review, PR #374). */}
              {structured || draggable ? (
                <View
                  testID="sheet-content"
                  style={standard || grows ? styles.contentDense : styles.content}
                >
                  {children}
                </View>
              ) : (
                children
              )}
              {footer !== undefined ? <View testID="sheet-footer">{footer}</View> : null}
            </BottomInsetPaidContext.Provider>
          </SheetExpandedContext.Provider>
        </Animated.View>
      </View>
    </Modal>
  );
}

export type SheetRowProps = {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  /** The current value, shown on the right. Absent reads as "nothing set yet". */
  value?: string | null;
  onPress?: () => void;
  /** Renders the row present but inert, and says why to a screen reader. */
  disabledReason?: string;
  /** Marks the row as open, so the chevron points down and state is announced. */
  expanded?: boolean;
  /**
   * The owner's log-sheet rows (BI3): a rule under the row between the gutters, the glyph in
   * ink and the value at reading size. Opt-in, so every other sheet keeps its rows.
   */
  divided?: boolean;
  /**
   * The spoken name, when the drawn label is a short form of it (P17: "Watched with" says
   * "Who I watched with"). It must contain the drawn words, so voice control still finds it.
   */
  accessibilityLabel?: string;
};

/**
 * One compact row inside a sheet: icon, label, current value, chevron.
 *
 * A row rather than a form field, which is the density decision borrowed from Beli's
 * "Add to my list of ▾". A multiline `Field` is 48pt of input plus a label plus a
 * hint before the user has typed anything, and three of those cannot coexist with a
 * bucket prompt in a sheet anyone would call small. A row states its value in one
 * line and spends space only when opened.
 *
 * `disabledReason` exists because a row for something not built yet is worth keeping
 * — it shows where the feature will live — but only if it says so out loud rather
 * than looking broken (design-system.md §8, on disabled buttons).
 */
export function SheetRow({
  icon,
  label,
  value,
  onPress,
  disabledReason,
  expanded,
  divided = false,
  accessibilityLabel,
}: SheetRowProps) {
  const theme = useTheme();
  const styles = useStyles();
  const disabled = Boolean(disabledReason) || !onPress;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled, expanded }}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={disabledReason ?? value ?? undefined}
      accessibilityValue={value ? { text: value } : undefined}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.row, divided && styles.rowDivided, pressed && styles.pressed]}
    >
      <Ionicons
        name={icon}
        size={theme.layout.icon.sm}
        color={disabled ? theme.text.tertiary : divided ? theme.text.primary : theme.text.secondary}
      />
      <Text
        variant={divided ? 'body' : 'callout'}
        tone={disabled ? 'tertiary' : 'primary'}
        style={styles.rowLabel}
      >
        {label}
      </Text>
      <Text
        variant={divided ? 'callout' : 'footnote'}
        tone={divided && !disabledReason ? 'secondary' : 'tertiary'}
        numberOfLines={1}
        style={styles.rowValue}
      >
        {disabledReason ?? value ?? ''}
      </Text>
      {disabled ? null : (
        <Ionicons
          name={expanded ? 'chevron-down' : 'chevron-forward'}
          size={theme.layout.icon.sm}
          color={theme.text.tertiary}
        />
      )}
    </Pressable>
  );
}

export type SheetHeaderProps = {
  title: string;
  /** One quiet line under the title: whose list, how many, what it is for. */
  subtitle?: string | null;
  /** Something that belongs beside the title rather than under it. */
  accessory?: ReactNode;
  /** Controls that belong to the header: a Movies / TV toggle, a search field. */
  children?: ReactNode;
  /** Caps the title's growth at large text sizes; a sheet title has no room to wrap into. */
  maxFontSizeMultiplier?: number;
};

/**
 * **One header for every list sheet** (founder spec §4, 2026-11-13).
 *
 * Profile Collection, Following / Followers, bingd Awards and Group Recommendations each
 * set their own title in their own size — `title2` serif in two, `headline` sans in the
 * other two — with their own padding. This is the one treatment: the serif `title2` the
 * two dense sheets already used, the gutter, and the header's own controls under it in
 * the same column, so a toggle or a search field sits *near the heading* and outside the
 * scroll region beneath it.
 */
export function SheetHeader({
  title,
  subtitle,
  accessory,
  children,
  maxFontSizeMultiplier = 1.5,
}: SheetHeaderProps) {
  const styles = useStyles();
  return (
    <View testID="sheet-header" style={styles.header}>
      <View style={styles.headerTitleRow}>
        <Text
          variant="title2"
          accessibilityRole="header"
          maxFontSizeMultiplier={maxFontSizeMultiplier}
          style={styles.headerTitle}
        >
          {title}
        </Text>
        {accessory}
      </View>
      {subtitle ? (
        <Text variant="footnote" tone="secondary">
          {subtitle}
        </Text>
      ) : null}
      {children}
    </View>
  );
}

const useStyles = createThemedStyles((theme) => ({
  root: { flex: 1, justifyContent: 'flex-end' },
  header: {
    paddingHorizontal: theme.layout.gutter,
    paddingTop: theme.space[2],
    paddingBottom: theme.space[3],
    gap: theme.space[2],
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.space[3],
  },
  headerTitle: { flexShrink: 1 },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    // The overlay and sheet roles (§65.3): the same values as before on Paper.
    backgroundColor: theme.role.overlay,
  },
  sheet: {
    backgroundColor: theme.role.sheet,
    borderTopLeftRadius: theme.radius.sheet,
    borderTopRightRadius: theme.radius.sheet,
    maxHeight: '90%',
    ...theme.elevation.e2,
  },
  // `flexShrink: 1` is what lets the content give way to the footer when the list is taller
  // than the sheet. `minHeight: 0` is belt and braces: Yoga applies no automatic minimum
  // size today, but a flex item that may shrink should say it may shrink to nothing.
  content: { flexShrink: 1, minHeight: 0 },
  contentDense: { flex: 1, minHeight: 0 },
  page: { flex: 1, height: '100%', maxHeight: '100%', borderTopLeftRadius: 0, borderTopRightRadius: 0 },
  handle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: theme.radius.full,
    backgroundColor: theme.border.strong,
    marginTop: theme.space[2],
    marginBottom: theme.space[1],
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.space[3],
    minHeight: theme.layout.minTapTarget,
    paddingHorizontal: theme.layout.gutter,
  },
  rowDivided: {
    minHeight: 48,
    marginHorizontal: theme.layout.gutter,
    paddingHorizontal: 0,
    borderBottomWidth: StyleSheet.hairlineWidth * 2,
    borderBottomColor: theme.border.hairline,
  },
  rowLabel: { flexShrink: 0 },
  rowValue: { flex: 1, textAlign: 'right' },
  pressed: { opacity: 0.6 },
}));
