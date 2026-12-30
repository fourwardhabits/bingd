import { brand, editorial } from './color';

it('retains the approved maroon, review ink, buckets, tour and metal artwork', () => {
  expect(brand.maroon).toBe('#773744');
  expect(editorial).toEqual({
    ink: '#572839',
    tourPaper: '#FAF8F1',
    coverLabel: '#fff',
    seasonPaper: '#FFFFFF',
    seasonInk: '#78394A',
    fineFill: '#EEDFC5',
    fineInk: '#39272C',
    dislikedFill: '#46313B',
    dislikedInk: '#FFF8EE',
    comedy: [
      ['#AAA39C', '#F2F0ED', '#D9D4CF'],
      ['#743E27', '#FFE0BC', '#DC9565'],
      ['#425666', '#EFF7FF', '#AABFCE'],
      ['#74401F', '#FFF1AF', '#F7BD3A'],
    ],
  });
});
