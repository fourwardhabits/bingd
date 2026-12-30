import { chooseFeature, rememberFeature } from './featured-rotation';

const picks = [
  'Margin Call',
  'Hustlers',
  ...Array.from({ length: 18 }, (_, i) => String(i)),
].map((id) => ({ id }));

it('gives the strongest title eight turns off even if it wins every draw', () => {
  let history: string[] = [];
  const leads: string[] = [];
  for (let i = 0; i < 100; i++) {
    const id = picks[chooseFeature(picks, history, 20)]!.id;
    expect(leads.slice(-8)).not.toContain(id);
    leads.push(id);
    history = rememberFeature(history, id);
  }
  expect(leads.slice(0, 2)).toEqual(['Margin Call', 'Hustlers']);
  expect(leads[9]).toBe('Margin Call');
  expect(history).toHaveLength(8);
});
it('cycles a narrow filter by recency, holds through paging and respects removals', () => {
  const recent = ['Margin Call', 'Hustlers'];
  expect(chooseFeature(picks.slice(0, 2), recent, 2)).toBe(1);
  expect(chooseFeature(picks, recent, 2)).toBe(1);
  expect(chooseFeature(picks.slice(2), recent, 20)).toBe(0);
  expect(chooseFeature([], recent, 20)).toBe(-1);
  expect(rememberFeature(recent, 'Hustlers')).toEqual(['Hustlers', 'Margin Call']);
});
