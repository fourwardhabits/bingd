import { Ionicons } from '@expo/vector-icons';
import { Pressable, View } from 'react-native';

import { FeedScore } from '../components/FeedScore';
import { Text } from '../components/Text';
import { createThemedStyles, ThemeContext, themeNamed, useTheme } from '../tokens';

import type { AppearancePreference } from './preference';

// Archived §65 control. Only the detached component tests import this UI.
export const APPEARANCE_OPTIONS: { value: AppearancePreference; label: string; detail?: string }[] = [
  { value: 'system', label: 'Use device setting', detail: 'Light or Dark, as your phone is set' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

export const appearanceLabel = (value: AppearancePreference) =>
  value === 'system' ? 'Device setting' : value === 'light' ? 'Light' : 'Dark';

export function AppearanceSamples({
  selected,
  onSelect,
}: {
  /** The current choice; the matching preview is outlined. `'system'` outlines neither. */
  selected?: AppearancePreference | null;
  /** Tapping a preview chooses its mode. Without it the previews are pictures only. */
  onSelect?: (scheme: 'light' | 'dark') => void;
}) {
  const styles = useStyles();
  return (
    <View style={styles.samples}>
      {(['light', 'dark'] as const).map((scheme) => {
        const label = scheme === 'light' ? 'Light' : 'Dark';
        const isSelected = selected === scheme;
        return (
          <Pressable
            key={scheme}
            testID={`appearance-sample-${scheme}`}
            disabled={!onSelect}
            accessibilityRole="button"
            accessibilityLabel={`${label} preview`}
            accessibilityHint={`Chooses ${label}`}
            accessibilityState={{ selected: isSelected, disabled: !onSelect }}
            onPress={() => onSelect?.(scheme)}
            // The ring is the outer page's action colour, drawn outside the sample's own
            // palette, so it reads on whichever page the choice is shown on.
            style={({ pressed }) => [
              styles.sampleTarget,
              isSelected && styles.sampleSelected,
              pressed && styles.pressed,
            ]}
          >
            <ThemeContext.Provider value={themeNamed(scheme)}>
              <SampleCard label={label} />
            </ThemeContext.Provider>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * A feed card in miniature: a title with its large score beside it, the artwork clear
 * beneath, a review line, the row. §68 B: the Feed's own score, Ink on Light and Cream on
 * Dark, the same `FeedScore` the Feed draws, so the sample cannot drift from it.
 */
function SampleCard({ label }: { label: string }) {
  const theme = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.card} testID={`appearance-sample-card-${theme.scheme}`}>
      <View style={styles.sampleHead}>
        <Text variant="headline" numberOfLines={1} style={styles.sampleTitle}>
          Paris, Texas
        </Text>
        <FeedScore score={8.7} testID={`appearance-sample-score-${theme.scheme}`} />
      </View>
      <View style={styles.art} />
      <View style={styles.cardBody}>
        <Text variant="caption" tone="secondary" numberOfLines={2}>
          A slow, generous film about finding your way back.
        </Text>
        <View style={styles.actions}>
          {(['heart-outline', 'chatbubble-outline', 'bookmark-outline', 'paper-plane-outline'] as const).map(
            (icon) => (
              <Ionicons key={icon} name={icon} size={16} color={theme.text.secondary} />
            ),
          )}
        </View>
      </View>
      <Text variant="caption" tone="tertiary" style={styles.sampleLabel}>
        {label}
      </Text>
    </View>
  );
}

export function AppearanceOptions({
  value,
  onChange,
}: {
  value: AppearancePreference;
  onChange: (next: AppearancePreference) => void;
}) {
  const theme = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.group} accessibilityRole="radiogroup" accessibilityLabel="Appearance">
      {APPEARANCE_OPTIONS.map((option, index) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            testID={`appearance-${option.value}`}
            accessibilityRole="radio"
            accessibilityState={{ selected, checked: selected }}
            accessibilityLabel={option.label}
            accessibilityHint={option.detail}
            onPress={() => onChange(option.value)}
            style={({ pressed }) => [
              styles.option,
              index < APPEARANCE_OPTIONS.length - 1 && styles.divider,
              pressed && styles.pressed,
            ]}
          >
            <View style={styles.optionText}>
              <Text variant="body">{option.label}</Text>
              {option.detail ? (
                <Text variant="caption" tone="secondary">
                  {option.detail}
                </Text>
              ) : null}
            </View>
            <Ionicons
              name={selected ? 'radio-button-on' : 'radio-button-off'}
              size={theme.layout.icon.md}
              color={selected ? theme.semantic.action : theme.text.tertiary}
            />
          </Pressable>
        );
      })}
    </View>
  );
}

const useStyles = createThemedStyles((theme) => ({
  samples: { flexDirection: 'row', gap: theme.space[3] },
  sampleTarget: {
    flex: 1,
    borderRadius: theme.radius.card + 3,
    borderWidth: 2,
    borderColor: 'transparent',
    padding: 1,
  },
  sampleSelected: { borderColor: theme.semantic.action },
  card: {
    borderRadius: theme.radius.card,
    backgroundColor: theme.surface.base,
    borderWidth: 1,
    borderColor: theme.border.hairline,
    overflow: 'hidden',
  },
  // §68: title and large score above, artwork below with nothing on it.
  sampleHead: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    columnGap: theme.space[2],
    paddingHorizontal: theme.space[2],
    paddingTop: theme.space[2],
  },
  sampleTitle: { flex: 1, minWidth: 0, paddingTop: theme.space[1] },
  art: {
    height: 72,
    marginHorizontal: theme.space[2],
    borderRadius: theme.radius.control,
    backgroundColor: theme.role.titleFallback,
  },
  cardBody: { padding: theme.space[2], gap: theme.space[1] },
  actions: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: theme.space[1] },
  sampleLabel: { textAlign: 'center', paddingBottom: theme.space[2] },
  group: {
    borderRadius: theme.radius.card,
    backgroundColor: theme.surface.raised,
    borderWidth: 1,
    borderColor: theme.border.hairline,
  },
  option: {
    minHeight: theme.layout.minTapTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.space[3],
    paddingHorizontal: theme.space[4],
    paddingVertical: theme.space[3],
  },
  divider: { borderBottomWidth: 1, borderBottomColor: theme.border.hairline },
  optionText: { flex: 1, gap: 2 },
  pressed: { opacity: 0.7 },
}));
