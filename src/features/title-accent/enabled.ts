import { HONEY } from '@/ui/tokens/wine';

/**
 * **The accent's own off switch** (§65.4.6, §65.5: independent of the layout and of the
 * appearance preference).
 *
 * On with the new layout unless `EXPO_PUBLIC_BINGD_TITLE_ACCENT=0`. Off, the title page
 * draws exactly what it draws with no accent: the theme's action colour, no wash, and no
 * sampling, cache read or cache write. The minimal layout never has it.
 */
export function titleAccentEnabled(): boolean {
  return HONEY && process.env.EXPO_PUBLIC_BINGD_TITLE_ACCENT !== '0';
}
