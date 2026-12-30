import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';

import { track } from '@/lib/analytics';
import { Button, Sheet, Text } from '@/ui/components';
import { theme, createThemedStyles } from '@/ui/tokens';

import { FIRST_FIVE_CARD_SIZE, FirstFiveCard } from './FirstFiveCard';
import { firstFiveMessage, firstFiveSpokenSummary, type FirstFiveRow } from './first-five';
import { captureCard, discardCapture, presentCard, shareCardText } from './share-card';

export type FirstFiveShareSheetProps = {
  rows: readonly FirstFiveRow[];
  username: string;
  onClose: () => void;
};

/** The heading, the actions and the sheet's own padding, kept clear of the card. */
const SHEET_CHROME = 188;
/** `Sheet` caps itself at 90% of the screen. */
const SHEET_MAX_SHARE = 0.9;
/**
 * How long this sheet holds still for the text share sheet.
 *
 * Only the moment of presenting matters: once the system sheet is up, it covers this one.
 * A timer and not the promise, because `Share.share` does not always settle on iOS.
 * Cancelling a follow-up dialog such as Print leaves it open for ever, and a guard tied to
 * it would trap the reader here. The image path resolves in that case, so it needs no timer.
 */
const TEXT_PRESENTATION_HOLD_MS = 1500;

/**
 * Shows the card before anything leaves the phone, then hands it to the system sheet.
 *
 * The preview is the card itself, scaled to fit, rather than a second copy with the real
 * one hidden off screen: a view the reader can see is the one view certain to be laid out
 * and painted when it is captured, and what they approve is exactly what gets sent.
 *
 * The reader's choice of where it goes belongs to the OS. Nothing here is posted and
 * nothing names a platform. Dismissing the system sheet closes this one too, because the
 * OS does not say whether anything was sent, and asking again would be nagging.
 *
 * **The actions sit outside the scroll body** (design-system.md §5, layout invariants). At
 * a large text size the heading and the failure line grow while the card does not, and the
 * sheet is capped, so the body scrolls and Share stays reachable.
 *
 * **Leaving cancels, until the system sheet has been asked for.** Capture takes a moment and
 * the reader may change their mind during it. `open` is what stops a finished capture from
 * opening a share sheet they already said no to, and what stops a late answer from closing a
 * sheet that has since been reopened. Once `presenting` is set the system sheet cannot be
 * called back, and it is being presented from this one, so this one stays until it is done.
 */
export function FirstFiveShareSheet({ rows, username, onClose }: FirstFiveShareSheetProps) {
  const styles = useStyles();
  const card = useRef<View>(null);
  const open = useRef(true);
  const presenting = useRef(false);
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const [busy, setBusy] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(
    () => () => {
      open.current = false;
    },
    [],
  );

  const close = () => {
    if (!open.current || presenting.current) return;
    open.current = false;
    onClose();
  };

  const available = {
    width: screenWidth - theme.layout.gutter * 2,
    height: screenHeight * SHEET_MAX_SHARE - SHEET_CHROME,
  };
  const scale = Math.min(
    1,
    available.width / FIRST_FIVE_CARD_SIZE.width,
    available.height / FIRST_FIVE_CARD_SIZE.height,
  );

  const shareImage = async () => {
    setBusy(true);
    try {
      const uri = await captureCard(card);
      if (!open.current) {
        discardCapture(uri);
        return;
      }
      presenting.current = true;
      try {
        await presentCard(uri, 'Share your First Five');
      } finally {
        presenting.current = false;
      }
      track({ name: 'first_five_shared', props: { kind: 'image' } });
      close();
    } catch {
      if (!open.current) return;
      track({ name: 'first_five_share_failed' });
      setImageFailed(true);
      setBusy(false);
    }
  };

  const shareText = async () => {
    setBusy(true);
    presenting.current = true;
    const hold = setTimeout(() => {
      presenting.current = false;
      if (open.current) setBusy(false);
    }, TEXT_PRESENTATION_HOLD_MS);
    const release = () => {
      clearTimeout(hold);
      presenting.current = false;
    };

    try {
      await shareCardText(firstFiveMessage(rows));
      release();
      track({ name: 'first_five_shared', props: { kind: 'text' } });
      close();
    } catch {
      release();
      if (open.current) setBusy(false);
    }
  };

  return (
    <Sheet visible onClose={close} label="Share your First Five">
      <View style={styles.sheet}>
        <ScrollView
          testID="first-five-share-body"
          style={styles.body}
          contentContainerStyle={styles.content}
        >
          <Text variant="title2">Share your First Five</Text>

          <View
            accessible
            accessibilityRole="image"
            accessibilityLabel={firstFiveSpokenSummary(rows)}
            style={[
              styles.preview,
              {
                width: FIRST_FIVE_CARD_SIZE.width * scale,
                height: FIRST_FIVE_CARD_SIZE.height * scale,
              },
            ]}
          >
            <View style={[styles.previewCard, { transform: [{ scale }] }]}>
              <FirstFiveCard ref={card} rows={rows} username={username} />
            </View>
          </View>

          {imageFailed ? (
            <Text variant="footnote" tone="secondary" testID="first-five-share-failed">
              We could not make the image. You can still share your list as text.
            </Text>
          ) : null}
        </ScrollView>

        <View style={styles.actions} testID="first-five-share-actions">
          <View style={styles.action}>
            <Button label="Not now" kind="secondary" fit onPress={close} />
          </View>
          <View style={styles.action}>
            <Button
              label={imageFailed ? 'Share as text' : 'Share'}
              fit
              disabled={busy}
              disabledReason="Preparing your card."
              onPress={() => void (imageFailed ? shareText() : shareImage())}
            />
          </View>
        </View>
      </View>
    </Sheet>
  );
}

const useStyles = createThemedStyles((theme) => ({
  sheet: { flexShrink: 1 },
  body: { flexGrow: 0, flexShrink: 1 },
  content: {
    paddingHorizontal: theme.layout.gutter,
    paddingTop: theme.space[2],
    gap: theme.space[3],
  },
  preview: {
    alignSelf: 'center',
    borderRadius: theme.radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border.hairline,
    overflow: 'hidden',
  },
  previewCard: {
    width: FIRST_FIVE_CARD_SIZE.width,
    height: FIRST_FIVE_CARD_SIZE.height,
    transformOrigin: 'top left',
  },
  actions: {
    flexDirection: 'row',
    gap: theme.space[2],
    paddingHorizontal: theme.layout.gutter,
    paddingTop: theme.space[3],
  },
  action: { flex: 1 },
}));
