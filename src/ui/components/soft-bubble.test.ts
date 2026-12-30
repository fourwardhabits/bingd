import { contrastRatio } from '../tokens/contrast';
import { themeNamed } from '../tokens/theme';

import { softBubble, softBubbleColor } from './soft-bubble';

/** An `rgba()` laid over a solid hex, as the screen composites it. */
const over = (rgba: string, hex: string) => {
  const m = rgba.match(/rgba\((\d+), (\d+), (\d+), ([\d.]+)\)/);
  if (!m) return rgba;
  const [r, g, b, a] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
  const base = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const mix = [r, g, b].map((c, i) => Math.round(c * a + base[i]! * (1 - a)));
  return `#${mix.map((c) => c.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
};

describe('the soft bubble comments and reviews share', () => {
  it.each(['light', 'dark'] as const)(
    'keeps every text tone at 4.5:1 or more in %s, on the page and on a sheet',
    (name) => {
      const theme = themeNamed(name);
      for (const ground of [theme.surface.base, theme.role.sheet]) {
        const bubble = over(softBubbleColor(theme), ground);
        for (const tone of ['primary', 'secondary', 'tertiary'] as const) {
          expect({
            name,
            ground,
            tone,
            ratio: contrastRatio(theme.text[tone], bubble) >= 4.5,
          }).toEqual({
            name,
            ground,
            tone,
            ratio: true,
          });
        }
        // And it is visible: not the ground it sits on.
        expect(bubble).not.toBe(ground.toUpperCase());
      }
    },
  );

  it('never wears Parchment in Light (review surfaces do not, F1)', () => {
    const light = themeNamed('light');
    expect(softBubbleColor(light)).not.toBe(light.surface.sunken);
  });

  it('is soft, not a card: no border, no shadow', () => {
    const style = softBubble(themeNamed('dark')) as Record<string, unknown>;
    expect(style.borderWidth).toBeUndefined();
    expect(style.shadowOpacity).toBeUndefined();
    expect(style.elevation).toBeUndefined();
  });
});
