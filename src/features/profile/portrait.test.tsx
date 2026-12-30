import { profilePortrait } from './ProfileIdentity';
it.each([[320,1,88],[390,1,100],[430,1,100],[390,1.6,88]])(
  'anchors the larger photo at %i wide and %f text scale',
  (width,scale,expected) => {
    const { size, marginTop } = profilePortrait(width,scale);
    expect(size).toBe(expected);
    expect(size / 2 + marginTop).toBe(36);
    expect(width - 32 - size - 6 - 12).toBeGreaterThanOrEqual(182);
  },
);
