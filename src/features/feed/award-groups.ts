// Use only stories the server returned. Keep each award's own reaction and thread.
export function awardGroups<
  T extends { id: string; actorId: string; award: unknown; awardMoment?: string },
>(events: readonly T[]) {
  const rows = new Map<string, T[]>();
  const moments = new Map<string, T[]>();
  for (const event of events) {
    if (!event.award || !event.awardMoment) continue;
    const key = event.actorId + '/' + event.awardMoment;
    const group = moments.get(key);
    if (group) {
      group.push(event);
      rows.set(event.id, []);
    } else {
      const lead = [event];
      rows.set(event.id, lead);
      moments.set(key, lead);
    }
  }
  return rows;
}
