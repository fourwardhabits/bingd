import { border, brand, semantic, surface, text } from './color';

// Honey preview: compile-time opt-in, off unless EXPO_PUBLIC_BINGD_HONEY=1.
export const HONEY = process.env.EXPO_PUBLIC_BINGD_HONEY === '1';

const cream = (alpha: number) => `rgba(253, 239, 230, ${alpha})`;
const actionInk = '#2A1610';

// Overrides for Paper's themed groups only; brand, medal, bucket, inkAlpha and paperAlpha keep their originals.
// Same keys as each Paper group it replaces: none missing, none extra.
type Tokens<T> = { [K in keyof T]: string };
type Honey = {
  name: 'wine';
  surface: Tokens<typeof surface>;
  border: Tokens<typeof border>;
  text: Tokens<typeof text>;
  semantic: Tokens<typeof semantic>;
};
export const wine = {
  name: 'wine',
  surface: { base: '#491D27', raised: '#542B34', sunken: '#63343E' },
  border: { hairline: cream(0.16), strong: cream(0.32) },
  text: {
    primary: '#FDEFE6', // 12.5:1 base / 8.9:1 sunken
    secondary: '#E3C7C5', // 8.9:1 / 6.3:1
    tertiary: '#D4B1AE', // 7.2:1 / 5.1:1
    onFill: actionInk,
    inverse: actionInk, // on Honey fills, 11.5:1
  },
  semantic: {
    action: '#F5CD90',
    actionText: actionInk,
    score: '#FDEFE6',
    scoreInk: text.primary,
    scoreEmpty: '#7A4B55',
    actionSubtle: '#8A5C63',
    emphasis: brand.amber,
    progress: brand.sage,
    danger: '#FFA38F', // distinct from action, 5.2:1 sunken
    focusRing: '#F5CD90',
  },
} satisfies Honey;
