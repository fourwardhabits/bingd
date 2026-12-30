import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/ui/components';
import { useReducedMotion } from '@/ui/motion';
import { createThemedStyles, MASTHEAD, useTheme } from '@/ui/tokens';

import type { TourOutcome, TourStep } from './tour-state';
import { TourPreview } from './TourPreview';

/**
 * Search and Find for a Group share one modal. Both previews are read-only.
 * A link or interruption closes the modal without recording completion.
 */
export type TourModalProps = {
  visible: boolean;
  initialStep?: TourStep;
  /** Each step change, so a tour that yields can resume at the same step. */
  onStep?: (step: TourStep) => void;
  onFinish: (outcome: TourOutcome) => void;
};

type StepCopy = { title: string; body: string };

export const TOUR_COPY: Record<TourStep, StepCopy> = {
  1: {
    title: 'Find your next watch',
    body: 'Go to Search to revisit a recent title, see what’s popular or browse a category like On Repeat.',
  },
  2: {
    title: 'Pick something together',
    body: 'In For You, tap Find for a Group. Choose friends to see picks for everyone.',
  },
};

const total = 2;

export function TourModal({
  visible,
  initialStep = 1,
  onStep,
  onFinish,
}: TourModalProps) {
  const theme = useTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const [step, setStep] = useState<TourStep>(initialStep);
  const finished = useRef(false);

  const go = (next: TourStep) => {
    setStep(next);
    onStep?.(next);
    AccessibilityInfo.announceForAccessibility?.(
      `Step ${next} of ${total}. ${TOUR_COPY[next].title}`,
    );
  };
  const finish = (outcome: TourOutcome) => {
    if (finished.current) return;
    finished.current = true;
    onFinish(outcome);
  };
  const back = () => (step > 1 ? go(1) : finish('skipped'));
  const last = step === total;

  // The first step announced on opening.
  useEffect(() => {
    if (!visible) return;
    AccessibilityInfo.announceForAccessibility?.(
      `Step ${step} of ${total}. ${TOUR_COPY[step].title}`,
    );
    // Opening only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType={reduced ? 'none' : 'fade'}
      statusBarTranslucent
      // Android Back: the previous step, or a deliberate Skip on the first.
      onRequestClose={back}
    >
      <View style={styles.root} testID="tour">
        <View
          style={styles.above}
          onStartShouldSetResponder={() => true}
          testID="tour-above"
        >
          <View style={[styles.aboveCap, { height: insets.top }]} testID="tour-above-cap" />
          <TourPreview step={step === 1 ? 'search' : 'group'} />
        </View>

        <View
          style={[styles.card, { paddingBottom: insets.bottom + theme.space[4] }]}
          accessibilityViewIsModal
          testID={`tour-step-${step}`}
        >
          <View style={styles.progressRow}>
            <View
              style={styles.progress}
              accessible
              accessibilityLabel={`Step ${step} of ${total}`}
              testID="tour-progress"
            >
              <Text variant="footnote" style={styles.count}>
                {`${step} / ${total}`}
              </Text>
              <View style={styles.dashes}>
                {Array.from({ length: total }, (_, index) => (
                  <View
                    key={index}
                    style={[styles.dash, index < step && styles.dashOn]}
                    testID={index < step ? 'tour-dash-on' : 'tour-dash'}
                  />
                ))}
              </View>
            </View>
            {last ? null : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Skip the tour"
                onPress={() => finish('skipped')}
                hitSlop={theme.space[2]}
                style={({ pressed }) => [styles.skip, pressed && styles.pressed]}
                testID="tour-skip"
              >
                <Text variant="callout" style={styles.skipLabel}>
                  Skip
                </Text>
              </Pressable>
            )}
          </View>

          {/* The copy scrolls at large text; the actions below never leave the screen. */}
          <ScrollView
            style={{ maxHeight: height * 0.42 }}
            contentContainerStyle={styles.body}
            testID="tour-body"
          >
            <Text variant="title1" accessibilityRole="header" testID="tour-title">
              {TOUR_COPY[step].title}
            </Text>
            <Text variant="body" tone="secondary">
              {TOUR_COPY[step].body}
            </Text>
          </ScrollView>

          <View style={styles.actions}>
            {step > 1 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Back"
                onPress={back}
                style={({ pressed }) => [
                  styles.action,
                  styles.backAction,
                  pressed && styles.pressed,
                ]}
                testID="tour-back"
              >
                <Ionicons
                  name="chevron-back"
                  size={theme.layout.icon.sm}
                  color={theme.semantic.action}
                />
                <Text variant="headline" style={styles.backLabel}>
                  Back
                </Text>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={last ? 'Done' : 'Next'}
              onPress={() => (last ? finish('done') : go(2))}
              style={({ pressed }) => [
                styles.action,
                styles.primary,
                pressed && styles.pressed,
              ]}
              testID={last ? 'tour-done' : 'tour-next'}
            >
              <Text variant="headline" style={styles.primaryLabel}>
                {last ? 'Done' : 'Next'}
              </Text>
              {last ? null : (
                <Ionicons
                  name="chevron-forward"
                  size={theme.layout.icon.sm}
                  color={theme.semantic.actionText}
                />
              )}
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const useStyles = createThemedStyles((theme) => ({
  root: { flex: 1, justifyContent: 'flex-end' },
  above: { flex: 1, overflow: 'hidden', backgroundColor: theme.surface.base },
  aboveCap: { backgroundColor: MASTHEAD },
  card: {
    backgroundColor: theme.surface.raised,
    borderTopLeftRadius: theme.radius.sheet,
    borderTopRightRadius: theme.radius.sheet,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border.hairline,
    paddingTop: theme.space[4],
    paddingHorizontal: theme.layout.gutter + theme.space[2],
    gap: theme.space[3],
  },
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: theme.layout.minTapTarget,
  },
  progress: { flexDirection: 'row', alignItems: 'center', gap: theme.space[3] },
  count: { color: theme.semantic.action, fontFamily: theme.typography.headline.fontFamily },
  dashes: { flexDirection: 'row', gap: theme.space[1] },
  dash: { width: 24, height: 4, borderRadius: 2, backgroundColor: theme.border.strong },
  dashOn: { backgroundColor: theme.semantic.action },
  skip: {
    minHeight: theme.layout.minTapTarget,
    justifyContent: 'center',
    paddingLeft: theme.space[3],
  },
  skipLabel: { color: theme.semantic.action, fontFamily: theme.typography.headline.fontFamily },
  body: { gap: theme.space[3], paddingBottom: theme.space[1] },
  actions: { flexDirection: 'row', gap: theme.space[3], flexWrap: 'wrap' },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.space[1],
    minHeight: theme.layout.minTapTarget + theme.space[3],
    paddingHorizontal: theme.space[4],
    borderRadius: theme.radius.card,
  },
  backAction: {
    flexGrow: 2,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: theme.border.strong,
  },
  backLabel: { color: theme.semantic.action },
  primary: { flexGrow: 3, backgroundColor: theme.semantic.action },
  primaryLabel: { color: theme.semantic.actionText },
  pressed: { opacity: 0.8 },
}));
