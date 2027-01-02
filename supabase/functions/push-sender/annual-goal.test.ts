import assert from 'node:assert/strict';
import { messagesFor, partitionByDeadline } from './batch.ts';
import type { PushJob } from './copy.ts';

Deno.test('annual invitation requires a matching device, is time limited and leaves other pushes alone', () => {
  const job: PushJob = {
    type: 'goal_reminder_2027', notification_id: 'year', attempt: 1,
    actor_username: null, actor_name: null, media_item_id: null, media_kind: null,
    media_title: null, series_title: null, feed_event_id: null,
    tokens: [{ platform: 'android', token: 'abc' }, { platform: 'ios', token: 'old' }],
  };
  const normal = { ...job, type: 'goal_completed', notification_id: 'prior' };
  assert.deepEqual(messagesFor([job, normal]), messagesFor([normal]));
  assert.deepEqual(messagesFor([job], [{ notification_id: 'other', token: 'abc' }]), []);
  const entries = messagesFor([job], [{ notification_id: 'year', token: 'abc' }]);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].token, 'abc');
  assert.equal(entries[0].message.title, 'Happy New Year!');
  assert.equal(entries[0].message.body, 'Set your 2027 movie or TV season goal.');
  assert.equal(entries[0].message.data.kind, 'goal_reminder_2027');
  assert.equal(partitionByDeadline(entries, Date.parse('2027-01-08T06:00:00Z')).due.length, 0);
});
