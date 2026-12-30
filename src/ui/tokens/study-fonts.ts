/**
 * **The study fonts as local assets** (§68), loaded at launch with the app's existing
 * `useFonts`, in the new layout only. Files and OFL notices are unmodified copies in
 * `assets/fonts/study`; `Block.ttf` is Lilita One Regular. Figtree 800 is not loaded: no
 * role uses it.
 */
export const STUDY_FONT_ASSETS = {
  PlayfairDisplay_700Bold: require('../../../assets/fonts/study/PlayfairDisplay_700Bold.ttf'),
  PlayfairDisplay_500Medium: require('../../../assets/fonts/study/PlayfairDisplay_500Medium.ttf'),
  PlayfairDisplay_400Regular: require('../../../assets/fonts/study/PlayfairDisplay_400Regular.ttf'),
  Figtree_500Medium: require('../../../assets/fonts/study/Figtree500.ttf'),
  Figtree_700Bold: require('../../../assets/fonts/study/Figtree700.ttf'),
  // The score face (P17): every number a score badge, the title's scores and the Feed draw.
  LilitaOne_400Regular: require('../../../assets/fonts/study/Block.ttf'),
} as const;
