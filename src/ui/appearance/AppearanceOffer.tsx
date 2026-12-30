import { useState } from 'react';

import { Button } from '../components/Button';
import { Sheet } from '../components/Sheet';
import { SheetActions, SheetScrollBody } from '../components/SheetScroll';
import { Text } from '../components/Text';
import { HONEY } from '../tokens/wine';

import { AppearanceOptions, AppearanceSamples } from './AppearanceChoice';
import { setAppearance, useAppearanceState, type AppearancePreference } from './preference';

// Archived §65 control. Only the detached component tests import this UI.
export function AppearanceOffer() {
  const { hydrated, offered } = useAppearanceState();
  const [choice, setChoice] = useState<AppearancePreference>('system');
  const visible = HONEY && hydrated && !offered;
  if (!visible) return null;

  return (
    <Sheet
      visible
      label="Choose how bingd looks"
      onClose={() => void setAppearance('system')}
      footer={
        <SheetActions testID="appearance-actions">
          <Button
            label="Continue"
            testID="appearance-continue"
            onPress={() => void setAppearance(choice)}
          />
          <Button
            label="Skip"
            kind="tertiary"
            testID="appearance-skip"
            accessibilityHint="Uses your device setting"
            onPress={() => void setAppearance('system')}
          />
        </SheetActions>
      }
    >
      {/* Scrolls, heading included, with the page gutter: C17. */}
      <SheetScrollBody testID="appearance-body">
        <Text variant="title2" accessibilityRole="header">
          Light or Dark?
        </Text>
        <Text variant="body" tone="secondary">
          The same bingd either way. You can change this any time in Settings → Appearance.
        </Text>
        <AppearanceSamples selected={choice} onSelect={setChoice} />
        <AppearanceOptions value={choice} onChange={setChoice} />
      </SheetScrollBody>
    </Sheet>
  );
}
