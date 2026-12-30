/**
 * The mutation check — `npm run test:race:mutants`. Deliberately not part of
 * `test:race`, and deliberately not a `.test.mjs`.
 *
 * A race suite that passes proves the database behaves; it does not prove the suite
 * would notice if the database stopped behaving. So each defect this run found is
 * reintroduced into a disposable database — as a wrong version of the function, which
 * is why these bodies do not need to track the real ones — and the corresponding
 * assertion is required to go red.
 *
 * The mutants:
 *
 *   1. `add_comment` with `_lock_pair` deleted. The blocker must stop waiting, and a
 *      notification must survive the block. (Hardening blocker B.)
 *   2. `add_comment` with the visibility check moved after the lock. The refusal must
 *      become timeable — a `57014` where the honest version answers `P0002` at once.
 *      (Review 25's MAJOR.)
 *   3. `_maybe_activate_invite` with the `activated_at is null` guard dropped from its
 *      UPDATE. Activation must become repeatable — a second `activated: true`, a second
 *      inbox row, and an Invite Instigator count that grows with every ranking. This is
 *      the mutant whose damage stays *plausible in the schema*: `activated_at` still
 *      holds a real timestamp, and only the counts are wrong.
 *   4. `accept_invite` with `on conflict do nothing` weakened to an upsert. Attribution
 *      must become movable — a second token takes the credit — which is the defect the
 *      whole redemption design is shaped around.
 *   5. `accept_invite` with the row lock dropped from its token read — the version
 *      independent review 26 rejected. The revocation must stop waiting, so a link its
 *      owner has just withdrawn still pays out to them.
 *   6. `set_bucket` with `_lock_media` deleted — M3, exactly as the register describes
 *      it. The bucketer must stop waiting, and `user_media.bucket` must end up
 *      disagreeing with `rankings.bucket`: invariant I3, from one account on two
 *      devices doing two ordinary things.
 *   7. `rank_answer` with its operation claim deleted. A replay must become a second
 *      genuine answer — a second comparison recorded, and a session narrowed twice for
 *      one judgement. This is the mutant that would otherwise pass a naive test: the
 *      *rows* still look plausible afterwards, and only the count of them is wrong.
 *   8. `_release_recommendations` with its state guard dropped. A dismissal stops being
 *      final.
 *   9. `add_comment` locking the activity's actor and **not** the person being replied
 *      to — which is what `20260826000600`'s first draft did once it had the actor's
 *      lock back. Mutants 1 and 2 both pass against it, because both are about the
 *      first pair. The reply target's blocker must stop waiting, and the reply notice
 *      must survive the block.
 *  10. `add_comment` taking both pair locks in *semantic* order — the activity's actor
 *      first, then the person replied to — instead of ascending uuid order. This is the
 *      mutant that looks most obviously correct: two locks, both taken, both re-checked.
 *      What it loses is the global ordering, and with it the guarantee that a reply and
 *      a companion save wanting the same two pairs cannot hold what the other wants.
 *  11. `add_comment` reading the parent once, before the locks, and never re-resolving it
 *      from a `for share` pin. Not a block race at all — `delete_comment` takes no pair
 *      lock — which is exactly why every other mutant in this file passes against it.
 *      The damage is not the insert: `_comments_are_one_deep` runs BEFORE INSERT, re-reads
 *      the parent, and already answers P0002 for a row that is gone. It is *who gets
 *      told* — a retraction inside the window must still be announced to its own author,
 *      with a `reply_to` naming a comment that no longer exists.
 *  12. `_maybe_award_unlocks` with the `on conflict … do nothing` and the `row_count`
 *      gate replaced by a plain check-then-insert — announcing whenever the metric
 *      clears the threshold and no *committed* row was seen. Two detectors crossing
 *      together both pass the check, so the loser's unguarded insert dies on the
 *      ledger's primary key: a 23505 surfaces from a path the honest version answers
 *      with silence, which is the observable — the announcement no longer hangs off
 *      an insert that reported a row.
 *  14. `_leave_series_watchlist` with its advisory lock deleted (20260906000100).
 *      Two devices completing the final two released seasons each read the other's
 *      season as unmet under READ COMMITTED, neither removes the series, and the
 *      entry is stranded forever — the lost-crossing shape of mutant 12's family,
 *      pointed at a delete. The damage is *plausible in the schema*: every row is
 *      legal, and only the watchlist entry's continued existence is wrong.
 *  15. `_post_follow_activity` with its per-actor advisory lock deleted, keeping the pair
 *      lock and the `for update` (20260912000100). This is the version that shipped first
 *      and that the race suite rejected on its first run, and it is the mutant that looks
 *      most like the honest one: `for update` reads as a lock and locks nothing when the
 *      select returns no rows. The pair lock does not close it either — two *different*
 *      invitees redeeming one inviter's link hold two different pair keys — so both insert
 *      a story about the same actor and the founder's §A13 frequency cap becomes one row
 *      per caller.
 *  16. `_release_recommendations` without its mutual-pair guard (20261121000300) — exactly
 *      the 20260826000400 body. A Request held from a sender who has since unfollowed must
 *      land in Sent to You again when the recipient follows back: FU1113-E's D1. The honest
 *      function is run first as a control and must leave it pending.
 *  17. `mark_recommendations_seen` without its `seen_at is null` guards (20261121000100). A
 *      second mark must move `seen_at` and count the rows again — the "first time wins"
 *      that `races/recommendation-seen.mjs` S1 asserts.
 *  18. `recommendations_to_me_page` ordering by opened only (20261121000400) — the old
 *      function's order with a read_rank bolted on. A seen row newer than the unread ones
 *      must jump back above them, which `recommendation-unread-first.test.mjs` (a) rejects:
 *      it is the order that strands unread rows past the 200 cap. The honest function is run
 *      first as a control.
 *  19. `rank_group_note` with its `ranking_story:<actor>` lock deleted (20261130000200), the
 *      live body otherwise. Two first rankings noted from two devices at once (RGW1 in
 *      `races/ranking-grouping-window.mjs`) must stop serialising: the second no longer waits
 *      for the first's mark, so both stay single cards in one half hour, which the founder's
 *      rule forbids. The honest function is run first as a control and must leave one group.
 *      (Since 20261130000900 the line removed is `_lock_activity_session(v_me)`.)
 *  20. The two session writers back on their own family's key only (20261130000900): the
 *      ranking note on `ranking_story`, the save on `watchlist_story`, which is how they
 *      locked before sessions. A first ranking noted uncommitted on one device and a save on
 *      another (RS1 in `races/activity-sessions.mjs`) must stop serialising: the save sees
 *      no window and anchors a second one on itself, so one half hour holds two windows.
 *      Since 20261130001000 the kinds keep separate posts and share the window's anchor,
 *      which is what the keys guard: the honest functions are run first as a control and
 *      must leave one anchor, the mutants two.
 *  21. `_post_watchlist_activity` reading its window (`_window_anchor`) instead of claiming
 *      it (`_claim_window_start`), which is how 20261130001000 first shipped. `now()` is a
 *      transaction's start, so a save that began before another device's but took the keys
 *      after it (WG5 in `races/watchlist-grouping.mjs`) finds no window holding its time and
 *      starts a second post in one half hour. The honest function is run first as a control
 *      and must leave one post.
 *  22. `dismiss_received_recommendation` without its `dismissed_at is null` guard
 *      (20261130001200). A second dismissal must report a row dismissed again and move
 *      `dismissed_at` — the "first time wins" that `races/recommendation-dismiss.mjs` D1
 *      asserts. The honest function is run first as a control.
 *  23. `dismiss_received_recommendation` without its operation claim (20261130001200). Dismiss,
 *      Undo, then the dismissal's lost reply replayed with the same id: the mutant removes
 *      the recommendation again, which `races/recommendation-dismiss.mjs` D2 and
 *      `recommendation-dismiss.test.mjs` reject. The honest function is run first as a
 *      control and must leave it restored.
 *
 * Mutants 1, 2, 9, 10 and 11 all replace the *five*-argument `add_comment`. `20260826000600`
 * drops the four-argument form deliberately, and a mutant declared against the old
 * signature would create a second candidate rather than a wrong version of the real one
 * — leaving every call ambiguous and every result meaningless.
 */
import { createRaceDb, fixtures, startCluster, stopCluster } from './harness.mjs';

const NO_LOCK = `
create or replace function add_comment(p_operation_id uuid, p_feed_event_id uuid, p_body text, p_has_spoilers boolean default false, p_parent_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_actor uuid; v_body text := btrim(coalesce(p_body,'')); v_id uuid; v_root uuid := null; v_reply_to uuid := null;
begin
  perform assert_can_write();
  if not _claim_operation(p_operation_id,'add_comment') then return jsonb_build_object('status','already_applied'); end if;
  perform _assert_operation_rate('add_comment','comments.max_per_day',100);
  perform _assert_comment_length(v_body);
  select e.actor_id into v_actor from feed_events e where e.id = p_feed_event_id and can_view_profile(auth.uid(), e.actor_id);
  if v_actor is null then raise exception 'no such activity' using errcode='P0002'; end if;
  if p_parent_id is not null then
    v_root := _comment_root(p_parent_id, p_feed_event_id);
    if v_root is null then raise exception 'no such comment' using errcode='P0002'; end if;
    select c.author_id into v_reply_to from comments c where c.id = p_parent_id and c.deleted_at is null;
  end if;
  insert into comments (feed_event_id, author_id, body, has_spoilers, parent_id) values (p_feed_event_id, auth.uid(), v_body, coalesce(p_has_spoilers,false), v_root) returning id into v_id;
  if v_actor <> auth.uid() then
    insert into notifications (recipient_id, type, actor_id, subject_type, subject_id, payload)
    values (v_actor,'comment',auth.uid(),'feed_event',p_feed_event_id, jsonb_build_object('comment_id', v_id));
  end if;
  if v_reply_to is not null and v_reply_to <> auth.uid() and v_reply_to <> v_actor then
    insert into notifications (recipient_id, type, actor_id, subject_type, subject_id, payload)
    values (v_reply_to,'comment',auth.uid(),'feed_event',p_feed_event_id, jsonb_build_object('comment_id', v_id, 'reply_to', p_parent_id));
  end if;
  return jsonb_build_object('status','ok','comment_id',v_id,'parent_id',v_root);
end; $$;`;

const SPLIT_LOOKUP = `
create or replace function add_comment(p_operation_id uuid, p_feed_event_id uuid, p_body text, p_has_spoilers boolean default false, p_parent_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_actor uuid; v_body text := btrim(coalesce(p_body,'')); v_id uuid;
begin
  perform assert_can_write();
  if not _claim_operation(p_operation_id,'add_comment') then return jsonb_build_object('status','already_applied'); end if;
  perform _assert_operation_rate('add_comment','comments.max_per_day',100);
  perform _assert_comment_length(v_body);
  select e.actor_id into v_actor from feed_events e where e.id = p_feed_event_id;
  if v_actor is null then raise exception 'no such activity' using errcode='P0002'; end if;
  if v_actor <> auth.uid() then perform _lock_pair(auth.uid(), v_actor); end if;
  if not can_view_profile(auth.uid(), v_actor) then raise exception 'no such activity' using errcode='P0002'; end if;
  insert into comments (feed_event_id, author_id, body, has_spoilers) values (p_feed_event_id, auth.uid(), v_body, coalesce(p_has_spoilers,false)) returning id into v_id;
  if v_actor <> auth.uid() then
    insert into notifications (recipient_id, type, actor_id, subject_type, subject_id, payload)
    values (v_actor,'comment',auth.uid(),'feed_event',p_feed_event_id, jsonb_build_object('comment_id', v_id));
  end if;
  return jsonb_build_object('status','ok','comment_id',v_id);
end; $$;`;

/**
 * Mutant 9. The actor's pair locked and re-checked exactly as `20260819000400` left it,
 * and the reply target's pair not locked at all. Everything mutants 1 and 2 assert still
 * holds here — which is the point: the first pair was never the part that was missing
 * once the rebuild was noticed.
 */
const ACTOR_ONLY_LOCK = `
create or replace function add_comment(p_operation_id uuid, p_feed_event_id uuid, p_body text, p_has_spoilers boolean default false, p_parent_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_actor uuid; v_body text := btrim(coalesce(p_body,'')); v_id uuid; v_root uuid := null; v_reply_author uuid := null; v_reply_to uuid := null; v_deleted_at timestamptz;
begin
  perform assert_can_write();
  if not _claim_operation(p_operation_id,'add_comment') then return jsonb_build_object('status','already_applied'); end if;
  perform _assert_operation_rate('add_comment','comments.max_per_day',100);
  perform _assert_comment_length(v_body);
  select e.actor_id into v_actor from feed_events e where e.id = p_feed_event_id and can_view_profile(auth.uid(), e.actor_id);
  if v_actor is null then raise exception 'no such activity' using errcode='P0002'; end if;
  if p_parent_id is not null then
    v_root := _comment_root(p_parent_id, p_feed_event_id);
    if v_root is null then raise exception 'no such comment' using errcode='P0002'; end if;
    select c.author_id, c.deleted_at into v_reply_author, v_deleted_at from comments c where c.id = p_parent_id;
    if v_reply_author is null or not can_view_profile(auth.uid(), v_reply_author) then raise exception 'no such comment' using errcode='P0002'; end if;
    if v_deleted_at is null then v_reply_to := v_reply_author; end if;
  end if;
  if v_actor <> auth.uid() then perform _lock_pair(auth.uid(), v_actor); end if;
  if not can_view_profile(auth.uid(), v_actor) then raise exception 'no such activity' using errcode='P0002'; end if;
  insert into comments (feed_event_id, author_id, body, has_spoilers, parent_id) values (p_feed_event_id, auth.uid(), v_body, coalesce(p_has_spoilers,false), v_root) returning id into v_id;
  if v_actor <> auth.uid() then
    insert into notifications (recipient_id, type, actor_id, subject_type, subject_id, payload)
    values (v_actor,'comment',auth.uid(),'feed_event',p_feed_event_id, jsonb_build_object('comment_id', v_id));
  end if;
  if v_reply_to is not null and v_reply_to <> auth.uid() and v_reply_to <> v_actor then
    insert into notifications (recipient_id, type, actor_id, subject_type, subject_id, payload)
    values (v_reply_to,'comment',auth.uid(),'feed_event',p_feed_event_id, jsonb_build_object('comment_id', v_id, 'reply_to', p_parent_id));
  end if;
  return jsonb_build_object('status','ok','comment_id',v_id,'parent_id',v_root);
end; $$;`;

/**
 * Mutant 10. Both locks, both re-checks, and the order taken from the semantics rather
 * than from the uuids. This is the version that passes every N1 assertion in the suite
 * and still breaks the schema's one global lock order.
 */
const SEMANTIC_ORDER = `
create or replace function add_comment(p_operation_id uuid, p_feed_event_id uuid, p_body text, p_has_spoilers boolean default false, p_parent_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_actor uuid; v_body text := btrim(coalesce(p_body,'')); v_id uuid; v_root uuid := null; v_reply_author uuid := null; v_reply_to uuid := null; v_deleted_at timestamptz;
begin
  perform assert_can_write();
  if not _claim_operation(p_operation_id,'add_comment') then return jsonb_build_object('status','already_applied'); end if;
  perform _assert_operation_rate('add_comment','comments.max_per_day',100);
  perform _assert_comment_length(v_body);
  select e.actor_id into v_actor from feed_events e where e.id = p_feed_event_id and can_view_profile(auth.uid(), e.actor_id);
  if v_actor is null then raise exception 'no such activity' using errcode='P0002'; end if;
  if p_parent_id is not null then
    v_root := _comment_root(p_parent_id, p_feed_event_id);
    if v_root is null then raise exception 'no such comment' using errcode='P0002'; end if;
    select c.author_id, c.deleted_at into v_reply_author, v_deleted_at from comments c where c.id = p_parent_id;
    if v_reply_author is null or not can_view_profile(auth.uid(), v_reply_author) then raise exception 'no such comment' using errcode='P0002'; end if;
    if v_deleted_at is null then v_reply_to := v_reply_author; end if;
  end if;
  if v_actor <> auth.uid() then perform _lock_pair(auth.uid(), v_actor); end if;
  if v_reply_author is not null and v_reply_author <> auth.uid() and v_reply_author <> v_actor then perform _lock_pair(auth.uid(), v_reply_author); end if;
  if not can_view_profile(auth.uid(), v_actor) then raise exception 'no such activity' using errcode='P0002'; end if;
  if v_reply_author is not null and not can_view_profile(auth.uid(), v_reply_author) then raise exception 'no such comment' using errcode='P0002'; end if;
  insert into comments (feed_event_id, author_id, body, has_spoilers, parent_id) values (p_feed_event_id, auth.uid(), v_body, coalesce(p_has_spoilers,false), v_root) returning id into v_id;
  if v_actor <> auth.uid() then
    insert into notifications (recipient_id, type, actor_id, subject_type, subject_id, payload)
    values (v_actor,'comment',auth.uid(),'feed_event',p_feed_event_id, jsonb_build_object('comment_id', v_id));
  end if;
  if v_reply_to is not null and v_reply_to <> auth.uid() and v_reply_to <> v_actor then
    insert into notifications (recipient_id, type, actor_id, subject_type, subject_id, payload)
    values (v_reply_to,'comment',auth.uid(),'feed_event',p_feed_event_id, jsonb_build_object('comment_id', v_id, 'reply_to', p_parent_id));
  end if;
  return jsonb_build_object('status','ok','comment_id',v_id,'parent_id',v_root);
end; $$;`;
/**
 * Mutant 11. Everything the honest function does, minus the parent pin and the
 * re-resolution that hangs off it. The pair locks are all present and correct, which is
 * the point: this defect is not a block race, so the block-race mutants cannot see it.
 */
const UNPINNED_PARENT = `
create or replace function add_comment(p_operation_id uuid, p_feed_event_id uuid, p_body text, p_has_spoilers boolean default false, p_parent_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_actor uuid; v_body text := btrim(coalesce(p_body,'')); v_id uuid; v_root uuid := null; v_reply_author uuid := null; v_reply_to uuid := null; v_deleted_at timestamptz; v_counterpart uuid;
begin
  perform assert_can_write();
  if not _claim_operation(p_operation_id,'add_comment') then return jsonb_build_object('status','already_applied'); end if;
  perform _assert_operation_rate('add_comment','comments.max_per_day',100);
  perform _assert_comment_length(v_body);
  select e.actor_id into v_actor from feed_events e where e.id = p_feed_event_id and can_view_profile(auth.uid(), e.actor_id);
  if v_actor is null then raise exception 'no such activity' using errcode='P0002'; end if;
  if p_parent_id is not null then
    v_root := _comment_root(p_parent_id, p_feed_event_id);
    if v_root is null then raise exception 'no such comment' using errcode='P0002'; end if;
    select c.author_id, c.deleted_at into v_reply_author, v_deleted_at from comments c where c.id = p_parent_id;
    if v_reply_author is null or not can_view_profile(auth.uid(), v_reply_author) then raise exception 'no such comment' using errcode='P0002'; end if;
    if v_deleted_at is null then v_reply_to := v_reply_author; end if;
  end if;
  for v_counterpart in select c.u from (select v_actor as u union select v_reply_author) as c where c.u is not null and c.u <> auth.uid() order by c.u loop
    perform _lock_pair(auth.uid(), v_counterpart);
  end loop;
  if not can_view_profile(auth.uid(), v_actor) then raise exception 'no such activity' using errcode='P0002'; end if;
  if v_reply_author is not null and not can_view_profile(auth.uid(), v_reply_author) then raise exception 'no such comment' using errcode='P0002'; end if;
  insert into comments (feed_event_id, author_id, body, has_spoilers, parent_id) values (p_feed_event_id, auth.uid(), v_body, coalesce(p_has_spoilers,false), v_root) returning id into v_id;
  if v_actor <> auth.uid() then
    insert into notifications (recipient_id, type, actor_id, subject_type, subject_id, payload)
    values (v_actor,'comment',auth.uid(),'feed_event',p_feed_event_id, jsonb_build_object('comment_id', v_id));
  end if;
  if v_reply_to is not null and v_reply_to <> auth.uid() and v_reply_to <> v_actor then
    insert into notifications (recipient_id, type, actor_id, subject_type, subject_id, payload)
    values (v_reply_to,'comment',auth.uid(),'feed_event',p_feed_event_id, jsonb_build_object('comment_id', v_id, 'reply_to', p_parent_id));
  end if;
  return jsonb_build_object('status','ok','comment_id',v_id,'parent_id',v_root);
end; $$;`;


/**
 * Mutant 3. The guard is what makes the transition happen once; without it every ranking
 * past the bar re-activates.
 */
const REPEATABLE_ACTIVATION = `
create or replace function _maybe_activate_invite(p_user uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_needed integer; v_inviter uuid;
begin
  select ia.inviter_id into v_inviter from invite_attributions ia
   where ia.invitee_id = p_user and ia.accepted_at is not null;
  if not found then return false; end if;
  select coalesce((select (value)::integer from app_config where key = 'invite.activation_rankings'), 5) into v_needed;
  if (select count(*) from rankings r where r.user_id = p_user) < v_needed then return false; end if;
  update invite_attributions set activated_at = now() where invitee_id = p_user;
  if not found then return false; end if;
  if v_inviter is null then return true; end if;
  perform _lock_pair(p_user, v_inviter);
  if blocked_between(p_user, v_inviter) then return true; end if;
  insert into notifications (recipient_id, type, actor_id, subject_type, subject_id)
  values (v_inviter, 'invite_activated', p_user, 'profile', p_user);
  return true;
end; $$;`;

/**
 * Mutant 5. The token read without its row lock — the version independent review 26
 * rejected. A revocation commits inside the window and the attribution lands against a
 * link its owner had already withdrawn.
 */
const UNLOCKED_TOKEN = `
create or replace function accept_invite(p_operation_id uuid, p_token text, p_accepting_user uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_self uuid := auth.uid(); v_token_id uuid; v_inviter uuid; v_env text;
begin
  perform assert_can_write();
  if not _claim_operation(p_operation_id,'accept_invite') then return jsonb_build_object('status','already_applied'); end if;
  perform _assert_operation_rate('accept_invite','invite.max_redeem_attempts_per_day',10);
  select coalesce((select value #>> '{}' from app_config where key = 'env.name'), 'nonprod') into v_env;
  select t.id, t.owner_id into v_token_id, v_inviter from invite_tokens t
   where t.token = p_token and t.revoked_at is null and t.env = v_env;
  if v_token_id is null then return jsonb_build_object('status','refused','reason','invalid'); end if;
  if v_inviter = v_self then return jsonb_build_object('status','refused','reason','self'); end if;
  perform _lock_pair(v_self, v_inviter);
  if blocked_between(v_self, v_inviter) then return jsonb_build_object('status','refused','reason','blocked'); end if;
  insert into invite_attributions (invitee_id, inviter_id, token_id, accepted_at)
  values (v_self, v_inviter, v_token_id, now())
  on conflict (invitee_id) do nothing;
  return jsonb_build_object('status','ok','inviter_id',v_inviter);
end; $$;`;

/** Mutant 4. An upsert instead of a no-op conflict: a second token moves the credit. */
const MOVABLE_ATTRIBUTION = `
create or replace function accept_invite(p_operation_id uuid, p_token text, p_accepting_user uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_self uuid := auth.uid(); v_token_id uuid; v_inviter uuid; v_env text;
begin
  perform assert_can_write();
  if not _claim_operation(p_operation_id,'accept_invite') then return jsonb_build_object('status','already_applied'); end if;
  perform _assert_operation_rate('accept_invite','invite.max_redeem_attempts_per_day',10);
  select coalesce((select value #>> '{}' from app_config where key = 'env.name'), 'nonprod') into v_env;
  select t.id, t.owner_id into v_token_id, v_inviter from invite_tokens t
   where t.token = p_token and t.revoked_at is null and t.env = v_env;
  if v_token_id is null then return jsonb_build_object('status','refused','reason','invalid'); end if;
  if v_inviter = v_self then return jsonb_build_object('status','refused','reason','self'); end if;
  perform _lock_pair(v_self, v_inviter);
  if blocked_between(v_self, v_inviter) then return jsonb_build_object('status','refused','reason','blocked'); end if;
  insert into invite_attributions (invitee_id, inviter_id, token_id, accepted_at)
  values (v_self, v_inviter, v_token_id, now())
  on conflict (invitee_id) do update set inviter_id = excluded.inviter_id, token_id = excluded.token_id;
  return jsonb_build_object('status','ok','inviter_id',v_inviter);
end; $$;`;

/**
 * Mutant 6. `set_bucket` as it stood before `20260825000200`: the unranked check and
 * the upsert with nothing serialising them against a ranking on the same title.
 */
const UNLOCKED_BUCKET = `
create or replace function set_bucket(p_operation_id uuid, p_media_item_id uuid, p_bucket taste_bucket)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform assert_can_write();
  if not _claim_operation(p_operation_id,'set_bucket') then return jsonb_build_object('status','already_applied'); end if;
  if p_bucket is null then raise exception 'bucket is required' using errcode='22023'; end if;
  perform _assert_loggable(p_media_item_id);
  perform _assert_unranked(p_media_item_id);
  insert into user_media (user_id, media_item_id, bucket)
  values (auth.uid(), p_media_item_id, p_bucket)
  on conflict (user_id, media_item_id) do update set bucket = excluded.bucket;
  return jsonb_build_object('status','ok');
end; $$;`;

/**
 * Mutant 7. `rank_answer` with the claim dropped and everything else kept, including
 * the media lock — so this isolates idempotency from locking rather than removing both
 * and calling the result a finding.
 */
const UNCLAIMED_ANSWER = `
create or replace function rank_answer(p_session_id uuid, p_winner uuid, p_operation_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid(); v_item uuid; v_s record; v_pivot_item uuid;
  v_new_lo integer; v_new_hi integer; v_next integer;
begin
  perform assert_can_write();
  select rs.media_item_id into v_item from ranking_sessions rs
   where rs.id = p_session_id and rs.user_id = v_user;
  if v_item is null then raise exception 'no such ranking session' using errcode='P0002'; end if;
  perform _lock_media(v_user, v_item);
  select * into v_s from _rank_session_state(p_session_id, v_user);
  if v_s.lo >= v_s.hi then
    return _rank_finalize(v_user, v_s.media_item_id, v_s.category, v_s.bucket, v_s.band_lo + v_s.lo, v_s.session_id);
  end if;
  v_pivot_item := _rank_pivot_at(v_user, v_s.category, v_s.band_lo + v_s.pivot);
  if p_winner <> v_s.media_item_id and p_winner <> v_pivot_item then
    raise exception 'winner must be one of the two titles being compared' using errcode='22023';
  end if;
  if p_winner = v_s.media_item_id then
    v_new_lo := v_s.lo; v_new_hi := v_s.pivot;
    insert into comparisons (user_id, winner_id, loser_id) values (v_user, v_s.media_item_id, v_pivot_item);
  else
    v_new_lo := v_s.pivot + 1; v_new_hi := v_s.hi;
    insert into comparisons (user_id, winner_id, loser_id) values (v_user, v_pivot_item, v_s.media_item_id);
  end if;
  if v_new_lo >= v_new_hi then
    return _rank_finalize(v_user, v_s.media_item_id, v_s.category, v_s.bucket, v_s.band_lo + v_new_lo, v_s.session_id);
  end if;
  v_next := (v_new_lo + v_new_hi) / 2;
  update ranking_sessions set lo = v_new_lo, hi = v_new_hi, pivot = v_next,
    history = history || jsonb_build_object('lo', v_s.lo, 'hi', v_s.hi, 'pivot', v_s.pivot),
    updated_at = now() where id = v_s.session_id;
  return jsonb_build_object('done', false, 'session_id', v_s.session_id,
    'pivot', _rank_pivot_at(v_user, v_s.category, v_s.band_lo + v_next));
end; $$;`;

/**
 * Mutant 12. `_maybe_award_unlocks` without its conflict protection: the existence
 * probe at the top of the tier walk is the only guard left, the insert carries no
 * `on conflict`, and the announcement follows every insert instead of hanging off one
 * that reported a row. The signature is the current **three**-argument form —
 * `(p_user uuid, p_awards text[], p_media_item_id uuid default null)` — copied exactly,
 * for the reason the header records about stale signatures, and this is that reason
 * demonstrating itself: `20260902000100` added the third parameter and dropped the
 * two-argument arity, and a mutant still declaring the old shape does not replace the
 * real function, it *overloads* it. Every call then fails `42725` — function is not
 * unique — so the mutant proves nothing and the whole run dies on the first one.
 *
 * The parameter is carried but unused: this mutant is about the conflict protection,
 * and recording a `feed_event_causes` row would be a second difference
 * from the real function for the assertion to trip over.
 */
const UNGUARDED_UNLOCK = `
create or replace function _maybe_award_unlocks(
  p_user uuid, p_awards text[], p_media_item_id uuid default null
)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_award text; v_tier record; v_metric bigint; v_top record; v_top_val bigint; v_event_id uuid;
begin
  if p_user is null then return; end if;
  foreach v_award in array p_awards loop
    v_top := null;
    for v_tier in
      select t.award_key, t.tier_key, t.tier_label, t.display_name, t.threshold, t.social
        from award_tiers t where t.award_key = v_award order by t.tier_index
    loop
      if exists (
        select 1 from award_unlocks u
         where u.user_id = p_user and u.award_key = v_tier.award_key and u.tier_key = v_tier.tier_key
      ) then
        continue;
      end if;
      v_metric := _award_metric(p_user, v_award, v_tier.threshold);
      exit when v_metric < v_tier.threshold;
      insert into award_unlocks (user_id, award_key, tier_key, value_at_unlock)
      values (p_user, v_tier.award_key, v_tier.tier_key, v_metric);
      v_top := v_tier; v_top_val := v_metric;
    end loop;
    if v_top is not null then
      if v_top.social then
        insert into feed_events (actor_id, type, payload)
        values (p_user, 'award_earned', jsonb_build_object(
          'award', v_top.award_key, 'tier', v_top.tier_key,
          'award_name', v_top.display_name, 'tier_label', v_top.tier_label))
        returning id into v_event_id;
      end if;
      insert into notifications (recipient_id, type, payload)
      values (p_user, 'award_earned', jsonb_build_object(
        'award', v_top.award_key, 'tier', v_top.tier_key,
        'award_name', v_top.display_name, 'tier_label', v_top.tier_label));
      update award_unlocks set announced = true
       where user_id = p_user and award_key = v_top.award_key and tier_key = v_top.tier_key;
    end if;
  end loop;
end; $$;`;

await startCluster();
const results = [];
/** Invariants that must still hold under a mutant: reported apart, never counted as a catch. */
const controls = [];

// --- Mutant 1: the pair lock removed. The block must stop waiting, and a row must survive.
{
  const db = await createRaceDb();
  const fx = fixtures(db);
  await db.sql(NO_LOCK);
  const actor = await fx.createUser();
  const victim = await fx.createUser();
  const movie = await fx.createMovie('Mutant 1');
  const event = await fx.feedEvent(victim, movie);

  await db.armBarrier('notifications', 'm1');
  const ctl = await db.controller();
  await ctl.hold('m1');
  const t1 = await db.session('writer');
  const t2 = await db.session('blocker');
  await t1.actAs(actor); await t1.begin(); await t1.pauseAt('m1');
  const p = t1.start(`select add_comment($1,$2,$3) as r`, [crypto.randomUUID(), event, 'x']);
  await t1.awaitBlocked();
  await t2.actAs(victim); await t2.begin();
  const b = t2.start(`select block($1,$2) as r`, [crypto.randomUUID(), actor]);

  let blockedOnPair = true;
  try { await t2.awaitBlocked({ on: 'advisory', advisoryKey: await db.pairKey(actor, victim), timeoutMs: 1500 }); }
  catch { blockedOnPair = false; }

  await b; await t2.commit();
  await ctl.release('m1'); await p; await t1.commit();
  const rows = await db.rows(`select 1 from notifications where recipient_id=$1 and actor_id=$2`, [victim, actor]);

  results.push(['pair lock removed -> blocker no longer waits', blockedOnPair === false]);
  results.push(['pair lock removed -> notification survives the block', rows.length === 1]);
  await t1.end(); await t2.end(); await ctl.end(); await db.close();
}

// --- Mutant 2: the split lookup. The refusal must become timeable.
{
  const db = await createRaceDb();
  const fx = fixtures(db);
  await db.sql(SPLIT_LOOKUP);
  const attacker = await fx.createUser();
  const target = await fx.createUser();
  const movie = await fx.createMovie('Mutant 2');
  const event = await fx.feedEvent(target, movie);
  await db.sql(`insert into blocks (blocker_id, blocked_id) values ($1,$2)`, [target, attacker]);

  const holder = await db.session('holder');
  await holder.actAs(attacker); await holder.begin();
  await holder.q(`select unfollow($1,$2)`, [crypto.randomUUID(), target]);

  const probe = await db.session('probe');
  await probe.actAs(attacker);
  await probe.q(`set statement_timeout = '1500ms'`);
  const err = await probe.errorFrom(`select add_comment($1,$2,$3)`, [crypto.randomUUID(), event, 'p']);

  results.push(['split lookup -> the refusal waits (57014), i.e. the oracle is back', err?.code === '57014']);
  await holder.rollback(); await holder.end(); await probe.end(); await db.close();
}

// --- Mutant 3: activation repeats. One person is counted as several.
{
  const db = await createRaceDb();
  const fx = fixtures(db);
  const inviter = await fx.createUser();
  const invitee = await fx.createUser();

  const minter = await db.session('minter');
  await minter.actAs(inviter);
  const token = (await minter.one(`select create_invite_link($1) as r`, [crypto.randomUUID()])).r.token;
  await minter.end();

  const s = await db.session('invitee');
  await s.actAs(invitee);
  await s.q(`select accept_invite($1, $2, auth.uid())`, [crypto.randomUUID(), token]);

  const rankOne = async (n) => {
    const film = (
      await db.rows(
        `insert into media_items (kind, tmdb_id, title, provenance)
         values ('movie', $1, $2, 'manual') returning id`,
        [-n, `Mutant 3 number ${n}`],
      )
    )[0].id;
    await db.sql(`insert into user_media (user_id, media_item_id, bucket) values ($1,$2,'loved')`, [
      invitee,
      film,
    ]);
    let step = (await s.one(`select rank_start($1,'loved') as r`, [film])).r;
    for (let g = 0; !step.done && g < 20; g += 1) {
      step = (await s.one(`select rank_answer($1,$2) as r`, [step.session_id, film])).r;
    }
    return step;
  };

  // Nine honestly, then the mutant, so the tenth and the eleventh both activate.
  for (let i = 0; i < 9; i += 1) await rankOne(700000 + i);
  await db.sql(REPEATABLE_ACTIVATION);
  const tenth = await rankOne(700010);
  const eleventh = await rankOne(700011);

  const notices = await db.rows(
    `select 1 from notifications where recipient_id=$1 and type='invite_activated'`,
    [inviter],
  );

  results.push([
    'activation guard dropped -> a later ranking reports activated again',
    tenth.activated === true && eleventh.activated === true,
  ]);
  results.push(['activation guard dropped -> the inviter is told twice', notices.length > 1]);
  await s.end();
  await db.close();
}

// --- Mutant 4: attribution moves. A second token steals the credit.
{
  const db = await createRaceDb();
  const fx = fixtures(db);
  const first = await fx.createUser();
  const second = await fx.createUser();
  const invitee = await fx.createUser();

  const tokens = [];
  for (const owner of [first, second]) {
    const m = await db.session('minter');
    await m.actAs(owner);
    tokens.push((await m.one(`select create_invite_link($1) as r`, [crypto.randomUUID()])).r.token);
    await m.end();
  }

  await db.sql(MOVABLE_ATTRIBUTION);
  const s = await db.session('invitee');
  await s.actAs(invitee);
  await s.q(`select accept_invite($1, $2, auth.uid())`, [crypto.randomUUID(), tokens[0]]);
  await s.q(`select accept_invite($1, $2, auth.uid())`, [crypto.randomUUID(), tokens[1]]);

  const rows = await db.rows(`select inviter_id from invite_attributions where invitee_id=$1`, [
    invitee,
  ]);

  results.push([
    'conflict-do-nothing weakened to an upsert -> a second token steals the credit',
    rows[0]?.inviter_id === second,
  ]);
  await s.end();
  await db.close();
}

// --- Mutant 5: the token read without its row lock. A revoked link still pays out.
{
  const db = await createRaceDb();
  const fx = fixtures(db);
  const inviter = await fx.createUser();
  const invitee = await fx.createUser();

  const minter = await db.session('minter');
  await minter.actAs(inviter);
  const token = (await minter.one(`select create_invite_link($1) as r`, [crypto.randomUUID()])).r
    .token;
  await minter.end();

  await db.sql(UNLOCKED_TOKEN);

  // Same shape as mutant 1: the writer is stopped mid-body and the other transaction
  // must be found *waiting*. With the row lock removed there is nothing to wait on, so
  // the revocation commits straight through the window the redemption is sitting in.
  await db.armBarrier('invite_attributions', 'm5');
  const ctl = await db.controller();
  await ctl.hold('m5');

  const t1 = await db.session('redeemer');
  const t2 = await db.session('revoker');
  await t1.actAs(invitee);
  await t2.actAs(inviter);

  await t1.begin();
  await t1.pauseAt('m5');
  const p = t1.start(`select accept_invite($1, $2, auth.uid()) as r`, [crypto.randomUUID(), token]);
  await t1.awaitBlocked();

  await t2.begin();
  const r = t2.start(`select revoke_invite_link($1) as r`, [crypto.randomUUID()]);

  let waitedOnTheToken = true;
  try {
    await t2.awaitBlocked({ on: 'transactionid', timeoutMs: 1500 });
  } catch {
    waitedOnTheToken = false;
  }

  await r;
  await t2.commit();
  await ctl.release('m5');
  await p;
  await t1.commit();

  results.push([
    'token read without its row lock -> a revocation commits through the redemption',
    waitedOnTheToken === false,
  ]);

  await t1.end();
  await t2.end();
  await ctl.end();
  await db.close();
}

// --- Mutant 6: M3 itself. set_bucket with no media lock.
{
  const db = await createRaceDb();
  const fx = fixtures(db);
  await db.sql(UNLOCKED_BUCKET);
  const user = await fx.createUser();
  const film = await fx.createMovie('Mutant 6');

  await db.armBarrier('rankings', 'm6');
  const ctl = await db.controller();
  await ctl.hold('m6');

  const ranker = await db.session('ranker');
  const bucketer = await db.session('bucketer');
  await ranker.actAs(user);
  await bucketer.actAs(user);

  await ranker.begin();
  await ranker.pauseAt('m6');
  const ranking = ranker.start(`select rank_start($1, 'loved') as r`, [film]);
  await ranker.awaitBlocked();

  await bucketer.begin();
  const bucketing = bucketer.start(`select set_bucket($1, $2, 'fine') as r`, [
    crypto.randomUUID(),
    film,
  ]);

  // With the lock, this is where the bucketer waits. Without it, `_assert_unranked`
  // passes — the ranking is not committed yet — and it walks straight into the upsert.
  let blockedOnMedia = true;
  try {
    await bucketer.awaitBlocked({
      on: 'advisory',
      advisoryKey: await db.mediaKey(user, film),
      timeoutMs: 1500,
    });
  } catch {
    blockedOnMedia = false;
  }

  await ctl.release('m6');
  await ranking;
  await ranker.commit();
  await bucketing;
  await bucketer.commit();

  const rows = await db.rows(
    `select r.bucket as ranked, um.bucket as logged
       from rankings r join user_media um
         on um.user_id = r.user_id and um.media_item_id = r.media_item_id
      where r.user_id = $1 and r.media_item_id = $2`,
    [user, film],
  );

  // The damage, in the schema's own words. `assert_ranking_valid` has checked I3 since
  // the first ranking migration and had no writer maintaining it until now.
  let i3Broken = false;
  try {
    await db.sql(`select assert_ranking_valid($1, 'movies'::ranking_category)`, [user]);
  } catch {
    i3Broken = true;
  }

  results.push(['media lock removed -> set_bucket no longer waits for a ranking', blockedOnMedia === false]);
  results.push([
    'media lock removed -> user_media.bucket disagrees with rankings.bucket (I3)',
    i3Broken && rows[0]?.ranked !== rows[0]?.logged,
  ]);

  await ranker.end();
  await bucketer.end();
  await ctl.end();
  await db.close();
}

// --- Mutant 7: rank_answer with no operation claim. A replay becomes a second answer.
{
  const db = await createRaceDb();
  const fx = fixtures(db);
  const user = await fx.createUser();
  const anchor = await fx.createMovie('Mutant 7 anchor');
  const film = await fx.createMovie('Mutant 7');

  const s = await db.session('client');
  await s.actAs(user);
  await s.q(`select rank_start($1, 'loved')`, [anchor]);

  const started = (await s.one(`select rank_start($1, 'loved') as r`, [film])).r;

  await db.sql(UNCLAIMED_ANSWER);

  const op = crypto.randomUUID();
  await s.q(`select rank_answer($1, $2, $3)`, [started.session_id, film, op]);
  const replayed = await s.errorFrom(`select rank_answer($1, $2, $3)`, [
    started.session_id,
    film,
    op,
  ]);

  const comparisons = await db.rows(`select 1 from comparisons where user_id = $1`, [user]);

  /**
   * Two shapes of damage, and either one is the mutant being caught.
   *
   * The band here is one title deep, so the first answer finalises and deletes the
   * session — and the unclaimed replay then finds nothing and raises P0002, where the
   * honest version answers with the placement the caller lost. That alone is the
   * defect: a reader retrying after a dropped reply is told their session has ended
   * over a title that is ranked.
   *
   * On a wider band the replay would not raise at all; it would record a second
   * comparison for one judgement. The count is checked too, so this stays a real
   * assertion if the fixture ever grows.
   */
  results.push([
    'rank_answer claim removed -> a replay is not answered with the first answer',
    Boolean(replayed) || comparisons.length > 1,
  ]);

  await s.end();
  await db.close();
}

// --- Mutant 8: _release_recommendations with its state guard dropped. A dismissal
//     stops being final.
//
//     This is the mutant whose damage is *invisible in the schema*: every row still
//     holds a legal state and the counts still look plausible. What has changed is that
//     a recommendation the reader threw away is back on their list, because they later
//     followed the person who sent it — which is the one thing Dismiss is for.
{
  const db = await createRaceDb();
  const fx = fixtures(db);
  const sender = await fx.createUser();
  const recipient = await fx.createUser();
  await db.sql(
    `insert into follows (follower_id, followee_id, state, approved_at)
     values ($1, $2, 'approved', now())`,
    [sender, recipient],
  );
  const dropped = await fx.createMovie('Mutant 8 dismissed');
  const kept = await fx.createMovie('Mutant 8 kept');

  const s = await db.session('sender');
  await s.actAs(sender);
  for (const film of [dropped, kept]) {
    await s.q(`select recommend_title($1, $2, $3)`, [crypto.randomUUID(), recipient, film]);
  }
  await s.end();

  const held = await db.rows(
    `select id from title_recommendations where recipient_id = $1 and media_item_id = $2`,
    [recipient, dropped],
  );

  const r = await db.session('recipient');
  await r.actAs(recipient);
  await r.q(`select dismiss_recommendation($1)`, [held[0].id]);

  await db.sql(`
    create or replace function _release_recommendations(p_sender uuid, p_recipient uuid)
    returns integer language plpgsql security definer set search_path = public as $fn$
    declare v_released integer;
    begin
      if p_sender is null or p_recipient is null or p_sender = p_recipient then return 0; end if;
      if blocked_between(p_sender, p_recipient) then return 0; end if;
      update title_recommendations set state = 'delivered'
       where sender_id = p_sender and recipient_id = p_recipient;
      get diagnostics v_released = row_count;
      return v_released;
    end; $fn$;`);

  await r.q(`select follow($1, $2)`, [crypto.randomUUID(), sender]);
  const { rows: list } = await r.q(`select media_item_id from recommendations_to_me(100)`);
  await r.end();

  results.push([
    'release guard dropped -> a dismissed recommendation comes back on a later follow',
    list.some((row) => row.media_item_id === dropped),
  ]);

  await db.close();
}

// --- Mutant 9: the actor's pair locked, the reply target's not. The half of N1 that
//     `20260826000600` created and that mutants 1 and 2 cannot see.
{
  const db = await createRaceDb();
  const fx = fixtures(db);
  const owner = await fx.createUser();
  const author = await fx.createUser();
  const commenter = await fx.createUser();
  const movie = await fx.createMovie('Mutant 9');
  const event = await fx.feedEvent(owner, movie);

  // The root comment is written by the honest function, so the fixture is the shipped
  // behaviour and only the call under test is mutated.
  const rootWriter = await db.session('root-author');
  await rootWriter.actAs(author);
  const root = (
    await rootWriter.one(`select add_comment($1,$2,$3) as r`, [crypto.randomUUID(), event, 'root'])
  ).r.comment_id;
  await rootWriter.end();
  await db.sql(`delete from notifications where actor_id = $1`, [author]);

  await db.sql(ACTOR_ONLY_LOCK);

  await db.armBarrier('notifications', 'm9');
  const ctl = await db.controller();
  await ctl.hold('m9');
  const t1 = await db.session('replier');
  const t2 = await db.session('reply-target');
  await t1.actAs(commenter);
  await t1.begin();
  await t1.pauseAt('m9');
  const p = t1.start(`select add_comment($1,$2,$3,$4,$5) as r`, [
    crypto.randomUUID(),
    event,
    'reply',
    false,
    root,
  ]);
  await t1.awaitBlocked();

  await t2.actAs(author);
  await t2.begin();
  const b = t2.start(`select block($1,$2) as r`, [crypto.randomUUID(), commenter]);

  let blockedOnPair = true;
  try {
    await t2.awaitBlocked({
      on: 'advisory',
      advisoryKey: await db.pairKey(commenter, author),
      timeoutMs: 1500,
    });
  } catch {
    blockedOnPair = false;
  }

  await b;
  await t2.commit();
  await ctl.release('m9');
  await p;
  await t1.commit();

  const rows = await db.rows(
    `select 1 from notifications where recipient_id=$1 and actor_id=$2`,
    [author, commenter],
  );

  results.push([
    'reply-target pair lock removed -> the blocker no longer waits',
    blockedOnPair === false,
  ]);
  results.push([
    'reply-target pair lock removed -> the reply notice survives the block',
    rows.length === 1,
  ]);

  await t1.end();
  await t2.end();
  await ctl.end();
  await db.close();
}

// --- Mutant 10: both pairs locked, in semantic order. The one global lock order is
//     lost, and with it the deadlock freedom `races/lock-pair.mjs` asserts.
//
//     Detected by observation rather than by waiting for 40P01. With the honest
//     function the companion save is found waiting on the *lower* uuid's key, because
//     the reply took that one first; with the mutant it is waiting on the higher one,
//     and the correlated `awaitBlocked` times out. That is deterministic, where racing
//     the two to an actual deadlock depends on which waiter the postmaster wakes.
{
  const db = await createRaceDb();
  const fx = fixtures(db);
  const caller = await fx.createUser();
  const [lo, hi] = [await fx.createUser(), await fx.createUser()].sort();

  await fx.mutualFollow(caller, lo);
  await fx.mutualFollow(caller, hi);

  const movie = await fx.createMovie('Mutant 10');
  const event = await fx.feedEvent(hi, movie);
  const rootWriter = await db.session('root-author');
  await rootWriter.actAs(lo);
  const root = (
    await rootWriter.one(`select add_comment($1,$2,$3) as r`, [crypto.randomUUID(), event, 'root'])
  ).r.comment_id;
  await rootWriter.end();

  const tagged = await fx.createMovie('Mutant 10 watched');
  await fx.logWatch(caller, tagged);

  await db.sql(SEMANTIC_ORDER);

  const ctl = await db.controller();
  await ctl.holdPair(caller, hi);
  const t1 = await db.session('replying');
  const t2 = await db.session('saving-companions');
  await t1.actAs(caller);
  await t2.actAs(caller);

  const replying = t1
    .start(`select add_comment($1,$2,$3,$4,$5) as r`, [
      crypto.randomUUID(),
      event,
      'reply',
      false,
      root,
    ])
    .then((r) => r.rows[0].r, (e) => e);
  await t1.awaitBlocked({ on: 'advisory', advisoryKey: await db.pairKey(caller, hi) });

  const saving = t2
    .start(`select set_watch_tags($1,$2,$3) as r`, [crypto.randomUUID(), tagged, [hi, lo]])
    .then((r) => r.rows[0].r, (e) => e);

  let tookTheLowerFirst = true;
  try {
    await t2.awaitBlocked({
      on: 'advisory',
      advisoryKey: await db.pairKey(caller, lo),
      timeoutMs: 1500,
    });
  } catch {
    tookTheLowerFirst = false;
  }

  await ctl.releasePair(caller, hi);
  const [r1, r2] = await Promise.all([replying, saving]);

  results.push([
    'semantic lock order -> the reply no longer takes the lower uuid first',
    tookTheLowerFirst === false,
  ]);
  // Not required for the mutant to count as caught — which waiter PostgreSQL wakes
  // decides whether the cycle closes — but reported when it does, because a 40P01 here
  // is the damage itself rather than a proxy for it.
  if (r1?.code === '40P01' || r2?.code === '40P01') {
    console.log('         (and PostgreSQL reported the deadlock outright)');
  }

  await t1.end();
  await t2.end();
  await ctl.end();
  await db.close();
}

// --- Mutant 11: the parent read once, before the locks, and never re-resolved from a
//     pin. Not a block race at all — `delete_comment` takes no pair lock — which is why
//     every other mutant here passes against it.
//
//     Constructed on the *reply* rather than the root, deliberately. A root removed in
//     the window is already refused by `_comments_are_one_deep`, which runs BEFORE INSERT
//     and re-reads the parent, so a mutant built on that case would be "detected" by a
//     trigger written nine days earlier and would say nothing about this pin. Deleting a
//     reply removes the row outright and leaves its root standing, and that is the shape
//     that reaches past the trigger: the new reply is filed under a root the reader never
//     chose, and its author — who has just deleted the remark — is told they were
//     answered on it.
{
  const db = await createRaceDb();
  const fx = fixtures(db);
  const owner = await fx.createUser();
  const author = await fx.createUser();
  const commenter = await fx.createUser();
  const event = await fx.feedEvent(owner, await fx.createMovie('Mutant 11'));

  const rootWriter = await db.session('root-author');
  await rootWriter.actAs(author);
  const root = (
    await rootWriter.one(`select add_comment($1,$2,$3) as r`, [crypto.randomUUID(), event, 'root'])
  ).r.comment_id;
  const inner = (
    await rootWriter.one(`select add_comment($1,$2,$3,$4,$5) as r`, [
      crypto.randomUUID(),
      event,
      'and one more thought',
      false,
      root,
    ])
  ).r.comment_id;
  await rootWriter.end();
  await db.sql(`delete from notifications where actor_id = $1`, [author]);

  await db.sql(UNPINNED_PARENT);

  const ctl = await db.controller();
  await ctl.holdPair(commenter, author);
  const t1 = await db.session('replier');
  const t2 = await db.session('retracting');

  await t1.actAs(commenter);
  await t1.begin();
  const pending = t1
    .start(`select add_comment($1,$2,$3,$4,$5) as r`, [
      crypto.randomUUID(),
      event,
      'reply',
      false,
      inner,
    ])
    .then((r) => r.rows[0].r, (e) => e);
  await t1.awaitBlocked({ on: 'advisory', advisoryKey: await db.pairKey(commenter, author) });

  await t2.actAs(author);
  await t2.q(`select delete_comment($1,$2)`, [crypto.randomUUID(), inner]);

  await ctl.releasePair(commenter, author);
  const result = await pending;
  // Committed, not rolled back: the damage is a row that reaches the table, and an
  // observer connection cannot see an open transaction's writes.
  await t1.commit().catch(() => t1.rollback());

  const announced = await db.rows(
    `select 1 from notifications n
      where n.recipient_id = $1 and n.actor_id = $2
        and not exists (select 1 from comments c where c.id::text = n.payload ->> 'reply_to')`,
    [author, commenter],
  );

  results.push([
    'parent not re-resolved under the locks -> a retraction inside the window is still announced to its author',
    result?.status === 'ok' && announced.length === 1,
  ]);

  await t1.end();
  await t2.end();
  await ctl.end();
  await db.close();
}

// --- Mutant 12: the conflict protection dropped from _maybe_award_unlocks. The race
//     `races/award-unlock.mjs` A1 answers with silence now hands the loser a 23505.
{
  const db = await createRaceDb();
  const fx = fixtures(db);
  const earner = await fx.createUser();

  // Five mutuals with the trigger not watching: the metric is past bronze and the
  // tier is not on the ledger — the state two devices race from.
  await db.sql(`alter table follows disable trigger award_on_follow`);
  for (let i = 0; i < 5; i += 1) await fx.mutualFollow(earner, await fx.createUser());
  await db.sql(`alter table follows enable trigger award_on_follow`);

  await db.sql(UNGUARDED_UNLOCK);

  // The same window as the honest race: the first detector is paused holding its
  // uncommitted ledger row, the second runs underneath it and blocks on the primary
  // key. With `on conflict do nothing` the loser inserts nothing and stays quiet;
  // without it, the commit turns the loser's wait into a unique violation.
  await db.armBarrier('award_unlocks', 'm12', { timing: 'after' });
  const ctl = await db.controller();
  await ctl.hold('m12');

  const t1 = await db.session('winner');
  const t2 = await db.session('loser');

  await t1.begin();
  await t1.pauseAt('m12');
  const p1 = t1.start(`select _maybe_award_unlocks($1, array['mutual-mania'])`, [earner]);
  await t1.awaitBlocked();

  await t2.begin();
  const p2 = t2
    .start(`select _maybe_award_unlocks($1, array['mutual-mania'])`, [earner])
    .then(() => null, (e) => e);
  await t2.awaitBlocked({ on: 'transactionid' });

  await ctl.release('m12');
  await p1;
  await t1.commit();
  const loserError = await p2;
  await t2.rollback().catch(() => {});

  const posts = await db.rows(
    `select 1 from feed_events where actor_id = $1 and type = 'award_earned'`,
    [earner],
  );

  results.push([
    'award conflict gate dropped -> the losing detector dies on the ledger PK (23505)',
    loserError?.code === '23505',
  ]);
  results.push([
    'award conflict gate dropped -> the winner alone still announced (control)',
    posts.length === 1,
  ]);

  await db.disarmBarrier('award_unlocks');
  await t1.end();
  await t2.end();
  await ctl.end();
  await db.close();
}

// --- Mutant 13: the once-ever guard dropped from `_apply_comment_mentions`
//     (20260830000100). The claim step is what makes a mention notification
//     at-most-once per (comment, person) for good: `update ... where notified_at is
//     null returning` takes a row lock and yields only the pairs *this* transaction
//     stamped, and the notification insert is fed from that set.
//
//     Delete the `notified_at is null` predicate and the statement returns the pair
//     every time — so the second of two concurrent saves of the same edit files a
//     second notification, which is exactly the founder's "editing must not repeatedly
//     notify the same person" failing under the one condition the single-connection
//     suite cannot construct. `races/comment-mention.mjs` M1 is the assertion that
//     catches it.
{
  const db = await createRaceDb();
  const fx = fixtures(db);

  const actor = await fx.createUser();
  const author = await fx.createUser();
  const named = await fx.createUser();
  await fx.follow(author, named);
  // The handle `createUser` derives from the id. Since `20260908000100` the body is what
  // decides who a comment names, so this mutant's bodies have to spell it — a placeholder
  // `@x` names nobody, and the mutant would then be reported uncaught for the wrong
  // reason.
  const handle = `u${named.slice(0, 8)}`;

  const film = await fx.createMovie('Mutant Thirteen');
  const event = await fx.feedEvent(actor, film, 'title_ranked');

  const setup = await db.session('setup');
  await setup.actAs(author);
  const posted = (
    await setup.one(
      `select add_comment(gen_random_uuid(), $1, 'placeholder', false, null, '{}'::uuid[]) as r`,
      [event],
    )
  ).r;
  await setup.end();

  await db.sql(`
create or replace function _apply_comment_mentions(
  p_comment_id uuid, p_feed_event_id uuid, p_mention_ids uuid[], p_is_reply boolean
) returns void language plpgsql security definer set search_path = public as $$
declare
  v_wanted uuid[];
begin
  select coalesce(array_agg(distinct w.uid), '{}') into v_wanted
    from unnest(coalesce(p_mention_ids, '{}'::uuid[])) as w(uid) where w.uid is not null;

  insert into comment_mentions (comment_id, mentioned_id, active)
  select p_comment_id, w.uid, true from unnest(v_wanted) as w(uid)
  on conflict (comment_id, mentioned_id) do update set active = true;

  update comment_mentions set active = false
   where comment_id = p_comment_id and mentioned_id <> all (v_wanted) and active;

  -- THE MUTATION: the ledger is stamped unconditionally, so every save "newly"
  -- notifies everybody the comment names.
  with claimed as (
    update comment_mentions m set notified_at = now()
     where m.comment_id = p_comment_id and m.mentioned_id = any (v_wanted)
    returning m.mentioned_id
  )
  insert into notifications (recipient_id, type, actor_id, subject_type, subject_id, payload)
  select c.mentioned_id, 'mention', auth.uid(), 'feed_event', p_feed_event_id,
         jsonb_build_object('comment_id', p_comment_id, 'reply', coalesce(p_is_reply, false))
    from claimed c;
end;
$$;
  `);

  // The same window `races/comment-mention.mjs` M1 constructs: the first save holds its
  // uncommitted stamp, the second blocks on the comment row, and what it does once it
  // gets there is the whole question.
  const t1 = await db.session('phone');
  const t2 = await db.session('tablet');
  await t1.actAs(author);
  await t2.actAs(author);

  await t1.begin();
  await t1.one(
    `select edit_comment(gen_random_uuid(), $1, $3, false, $2::uuid[]) as r`,
    [posted.comment_id, [named], `@${handle} hello`],
  );

  await t2.begin();
  const p2 = t2.start(
    `select edit_comment(gen_random_uuid(), $1, $3, false, $2::uuid[]) as r`,
    [posted.comment_id, [named], `@${handle} hello`],
  );
  await t2.awaitBlocked();

  await t1.commit();
  await p2;
  await t2.commit();

  const filed = await db.rows(
    `select 1 from notifications where recipient_id = $1 and type = 'mention'`,
    [named],
  );

  results.push([
    'mention once-ever guard dropped -> a concurrent duplicate save files a second mention',
    filed.length === 2,
  ]);

  await t1.end();
  await t2.end();
  await db.close();
}

// --- Mutant 14: `_leave_series_watchlist` with its advisory lock deleted. The
//     stranded-entry defect the lock exists for, reproduced deterministically: the
//     first completion is held open, the second runs to completion underneath it
//     (nothing to wait on any more), and each transaction's count finds the other's
//     season unmet — so neither removes the series and the entry outlives the show.
//     `races/series-watchlist.mjs` SW1 is the assertion that catches it live.
//
//     **The second assertion changed meaning under `20261003000100`, and the reason is
//     worth more than the assertion was.** T1 attaches this same function to
//     `watch_events` too, and the event for a newly seen row is written by a
//     `deferrable initially deferred` constraint trigger — so it fires at COMMIT. The
//     later committer therefore re-runs the count at a moment when the other
//     transaction's season IS committed and visible, and sweeps the series off the
//     watchlist even with the advisory lock gone. The entry is no longer stranded in this
//     interleaving, so that is what is asserted now: a return to stranded would mean the
//     event-side trigger had been dropped, not that the lock was back.
//
//     The waiting assertion above is untouched, and is what still witnesses the lock.
{
  const db = await createRaceDb();
  const fx = fixtures(db);

  await db.sql(`
create or replace function _leave_series_watchlist()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_series uuid; v_released integer; v_unmet integer;
begin
  select mi.parent_id into v_series from public.media_items mi
   where mi.id = new.media_item_id and mi.kind = 'season';
  if v_series is null then return null; end if;
  if not exists (
    select 1 from public.watchlist w
     where w.user_id = new.user_id and w.media_item_id = v_series
  ) then return null; end if;
  -- THE MUTATION: no pg_advisory_xact_lock, so the count below runs against a
  -- snapshot that cannot include a sibling transaction's uncommitted season.
  select count(*),
         count(*) filter (
           where not exists (select 1 from public.rankings r
                              where r.user_id = new.user_id and r.media_item_id = s.id)
             and not exists (select 1 from public.user_media um
                              where um.user_id = new.user_id and um.media_item_id = s.id
                                and (um.bucket is not null or um.watched_on is not null
                                     or um.progress = 'completed'))
         )
    into v_released, v_unmet
    from public.media_items s
   where s.parent_id = v_series and s.kind = 'season' and s.season_number > 0
     and s.release_date is not null and s.release_date <= current_date;
  if v_released = 0 or v_unmet > 0 then return null; end if;
  delete from public.watchlist
   where user_id = new.user_id and media_item_id = v_series;
  return null;
end; $$;`);

  const who = await fx.createUser();
  const show = await fx.createSeries();
  const s1 = await fx.createSeason(show, 1);
  const s2 = await fx.createSeason(show, 2);
  await db.sql(`insert into watchlist (user_id, media_item_id) values ($1, $2)`, [who, show]);

  const bucketSql = `insert into user_media (user_id, media_item_id, bucket)
                     values ($1, $2, 'loved')`;

  const t1 = await db.session('phone');
  const t2 = await db.session('tablet');

  // t1 completes Season 1 and stays open; with the lock gone it holds nothing that
  // could make t2 wait.
  await t1.begin();
  await t1.one(`${bucketSql} returning user_id`, [who, s1]);

  await t2.begin();
  const p2 = t2.start(bucketSql, [who, s2]);

  const [keyRow] = await db.rows(
    `select hashtextextended('series-watchlist:' || $1::text || ':' || $2::text, 0)::text as k`,
    [who, show],
  );
  let blockedOnSeries = true;
  try {
    await t2.awaitBlocked({ on: 'advisory', advisoryKey: keyRow.k, timeoutMs: 1500 });
  } catch {
    blockedOnSeries = false;
  }

  await p2;
  await t2.commit();
  await t1.commit();

  const stranded = await db.rows(
    `select 1 from watchlist where user_id = $1 and media_item_id = $2`,
    [who, show],
  );

  // THE detection. `races/series-watchlist.mjs` SW1 asserts the real function makes the
  // second completion wait on exactly this advisory key; with the lock deleted it no longer
  // waits, so SW1 goes red. That is the release gate catching the mutant for real — through
  // the lock's own observable effect, not through a symptom T1 has since made unreachable.
  results.push([
    'series lock removed -> the second completion no longer waits on the series key',
    blockedOnSeries === false,
  ]);
  // A CONTROL, not a detection, and reported as one. Under 20261003000100 the commit-time
  // event trigger sweeps the series at the later commit, so the entry is not stranded even
  // without the lock (see the note above). Counting that as "DETECTED" would claim a catch
  // this mutant cannot produce; failing the run if it ever reads stranded keeps the note
  // honest, because then the event-side sweep has gone.
  controls.push([
    'series lock removed -> the event-side trigger still clears the series at the later commit',
    stranded.length === 0,
  ]);

  await t1.end();
  await t2.end();
  await db.close();
}


// --- Mutant 15: `_post_follow_activity` with its per-actor advisory lock deleted, keeping
//     the pair lock and the `for update` — which is exactly what the first version of
//     `20260912000100` shipped, and exactly what `races/follow-activity.mjs` F1 caught on
//     its first run.
//
//     The point of this mutant is that the honest-looking version is the wrong one.
//     `select ... limit 1 for update` reads as a lock, and it locks nothing when it returns
//     no rows: two transactions that both find no open story both find nothing to lock. The
//     pair lock does not help either, because the two callers here are two *different*
//     invitees redeeming one inviter's link, so they hold two different pair keys.
//
//     The damage stays plausible in the schema — two well-formed stories, one member each,
//     both about the same actor — and what breaks is the founder's §A13 frequency cap: one
//     row per actor per hour becomes one row per caller.
{
  const db = await createRaceDb();
  const fx = fixtures(db);

  await db.sql(`
create or replace function _post_follow_activity(p_actor uuid, p_target uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_window interval; v_event uuid;
begin
  if p_actor is null or p_target is null or p_actor = p_target then return; end if;
  -- THE MUTATION: the pair lock stays and \`follow_story:<actor>\` is gone, so two callers
  -- holding two different pair keys are serialised by nothing at all.
  perform _lock_pair(p_actor, p_target);
  select make_interval(mins => coalesce(
           (select (value)::integer from app_config where key = 'feed.follow_aggregation_minutes'), 60))
    into v_window;
  if exists (
    select 1 from feed_events e join feed_follow_targets ft on ft.event_id = e.id
     where e.type = 'follow_added' and e.actor_id = p_target
       and ft.followed_id = p_actor and e.causal_at > now() - v_window
  ) then return; end if;
  select e.id into v_event from feed_events e
   where e.type = 'follow_added' and e.actor_id = p_actor and e.causal_at > now() - v_window
   order by e.causal_at desc limit 1 for update;
  if v_event is null then
    insert into feed_events (actor_id, type, payload, causal_at, causal_step)
    values (p_actor, 'follow_added', '{}'::jsonb, now(), 0) returning id into v_event;
  end if;
  insert into feed_follow_targets (event_id, followed_id) values (v_event, p_target)
  on conflict (event_id, followed_id) do nothing;
end; $$;
  `);

  const inviter = await fx.createUser();
  const abi = await fx.createUser();
  const ravi = await fx.createUser();

  const mint = await db.session('mint');
  await mint.actAs(inviter);
  const token = (
    await mint.one(`select create_invite_link(gen_random_uuid()) as r`)
  ).r.token;
  await mint.end();

  // The window, opened deterministically rather than by firing both and hoping.
  //
  // The first version of this mutant fired the two redemptions together and asserted two
  // stories, and it reported MISSED on a busy machine — because when the two do *not*
  // overlap, the mutant behaves correctly: the second caller finds the first's committed
  // story and appends to it. The defect is only reachable inside the window, so the window
  // has to be held open. That is the same lesson `races/*.mjs` records: a race asserted by
  // racing is a race asserted sometimes.
  //
  // The barrier stops the first caller with its story inserted and uncommitted. The honest
  // function makes the second wait on `follow_story:<inviter>`; the mutant holds no such
  // key, so it walks straight past and inserts a second story of its own.
  await db.armBarrier('feed_follow_targets', 'mutant-story');
  const ctl = await db.controller();
  await ctl.hold('mutant-story');

  const t1 = await db.session('abi');
  const t2 = await db.session('ravi');
  await t1.actAs(abi);
  await t2.actAs(ravi);

  const [keyRow] = await db.rows(
    `select hashtextextended('follow_story:' || $1::text, 0)::text as k`,
    [inviter],
  );

  await t1.begin();
  await t1.pauseAt('mutant-story');
  const p1 = t1.start(`select accept_invite(gen_random_uuid(), $1, auth.uid()) as r`, [token]);
  await t1.awaitBlocked();

  await t2.begin();
  const p2 = t2.start(`select accept_invite(gen_random_uuid(), $1, auth.uid()) as r`, [token]);

  let waitedOnActor = true;
  try {
    await t2.awaitBlocked({ on: 'advisory', advisoryKey: keyRow.k, timeoutMs: 1500 });
  } catch {
    waitedOnActor = false;
  }

  await ctl.release('mutant-story');
  const r1 = await p1;
  await t1.commit();
  const r2 = await p2;
  await t2.commit();

  const stories = await db.rows(
    `select count(*)::int as n from feed_events where actor_id = $1 and type = 'follow_added'`,
    [inviter],
  );

  results.push([
    'follow-story actor lock removed -> the second appender no longer waits on the actor',
    waitedOnActor === false,
  ]);
  results.push([
    'follow-story actor lock removed -> one link accepted twice at once leaves two stories',
    r1.rows[0].r.status === 'ok' && r2.rows[0].r.status === 'ok' && stories[0].n === 2,
  ]);

  await t1.end();
  await t2.end();
  await ctl.end();
  await db.close();
}

// --- Mutant 16: _release_recommendations without the mutual-pair guard (20261121000300).
//     The sender unfollows a pair with a held Request; the recipient follows back. Honest:
//     still pending. Mutant: delivered into Sent to You with no sender -> recipient edge.
{
  const db = await createRaceDb();
  const fx = fixtures(db);

  const scenario = async (label) => {
    const sender = await fx.createUser();
    const recipient = await fx.createUser();
    await fx.follow(sender, recipient);
    const film = await fx.createMovie(`Mutant 16 ${label}`);
    const s = await db.session('sender');
    await s.actAs(sender);
    await s.q(`select recommend_title($1, $2, $3)`, [crypto.randomUUID(), recipient, film]);
    await s.q(`select unfollow($1, $2)`, [crypto.randomUUID(), recipient]);
    await s.end();
    const r = await db.session('recipient');
    await r.actAs(recipient);
    await r.q(`select follow($1, $2)`, [crypto.randomUUID(), sender]);
    const { rows: list } = await r.q(`select id from recommendations_to_me(100)`);
    await r.end();
    return list.length;
  };

  controls.push([
    'release mutual guard present -> a Request from a sender who unfollowed stays held',
    (await scenario('honest')) === 0,
  ]);

  await db.sql(`
    create or replace function _release_recommendations(p_sender uuid, p_recipient uuid)
    returns integer language plpgsql security definer set search_path = public as $fn$
    declare v_released integer;
    begin
      if p_sender is null or p_recipient is null or p_sender = p_recipient then return 0; end if;
      if blocked_between(p_sender, p_recipient) then return 0; end if;
      update title_recommendations set state = 'delivered'
       where sender_id = p_sender and recipient_id = p_recipient and state = 'pending';
      get diagnostics v_released = row_count;
      return v_released;
    end; $fn$;`);

  results.push([
    'release mutual guard dropped -> a Request from a sender who unfollowed lands in Sent to You',
    (await scenario('mutant')) === 1,
  ]);

  await db.close();
}

// --- Mutant 17: mark_recommendations_seen without its `seen_at is null` guards
//     (20261121000100). A second mark of the same rows must re-count them and move seen_at.
{
  const db = await createRaceDb();
  const fx = fixtures(db);
  const sender = await fx.createUser();
  const recipient = await fx.createUser();
  await fx.mutualFollow(sender, recipient);
  const film = await fx.createMovie('Mutant 17');

  const s = await db.session('sender');
  await s.actAs(sender);
  const sent = (
    await s.q(`select recommend_title($1, $2, $3) as r`, [crypto.randomUUID(), recipient, film])
  ).rows[0].r;
  await s.end();

  await db.sql(`
    create or replace function mark_recommendations_seen(p_operation_id uuid, p_ids uuid[])
    returns jsonb language plpgsql security definer set search_path = public as $fn$
    declare v_marked integer;
    begin
      perform assert_can_write();
      if not _claim_operation(p_operation_id, 'mark_recommendations_seen') then
        return jsonb_build_object('status', 'already_applied');
      end if;
      update title_recommendations set seen_at = clock_timestamp()
       where id = any(coalesce(p_ids, '{}'::uuid[])) and recipient_id = auth.uid() and state = 'delivered';
      get diagnostics v_marked = row_count;
      return jsonb_build_object('status', 'ok', 'marked', v_marked);
    end; $fn$;`);

  const r = await db.session('recipient');
  await r.actAs(recipient);
  await r.q(`select mark_recommendations_seen($1, $2::uuid[])`, [crypto.randomUUID(), [sent.id]]);
  const first = (await db.rows(`select seen_at from title_recommendations where id = $1`, [sent.id]))[0]
    .seen_at;
  const second = (
    await r.q(`select mark_recommendations_seen($1, $2::uuid[]) as r`, [crypto.randomUUID(), [sent.id]])
  ).rows[0].r;
  const after = (await db.rows(`select seen_at from title_recommendations where id = $1`, [sent.id]))[0]
    .seen_at;
  await r.end();

  results.push([
    'seen guard dropped -> a second mark counts the row again and moves seen_at',
    second.marked === 1 && +after !== +first,
  ]);

  await db.close();
}

// --- Mutant 18: recommendations_to_me_page ordering by opened only (20261121000400).
//     The scenario of recommendation-unread-first.test.mjs (a): unread at 1 and 3, seen at 4,
//     opened at 5. Honest: [unread@3, unread@1, seen, opened]. Mutant: the seen row first.
{
  const db = await createRaceDb();
  const fx = fixtures(db);

  const scenario = async (label) => {
    const sender = await fx.createUser();
    const recipient = await fx.createUser();
    await fx.mutualFollow(sender, recipient);
    const s = await db.session('sender');
    await s.actAs(sender);
    const ids = [];
    for (const minute of [1, 3, 4, 5]) {
      const film = await fx.createMovie(`Mutant 18 ${label} ${minute}`);
      const sent = (
        await s.q(`select recommend_title($1, $2, $3) as r`, [crypto.randomUUID(), recipient, film])
      ).rows[0].r;
      await db.sql(`update title_recommendations set recommended_at = $2 where id = $1`, [
        sent.id,
        new Date(Date.UTC(2026, 10, 1, 12, minute)).toISOString(),
      ]);
      ids.push(sent.id);
    }
    await s.end();
    const [unreadOld, unreadNew, seen, opened] = ids;
    const r = await db.session('recipient');
    await r.actAs(recipient);
    await r.q(`select mark_recommendations_seen($1, $2::uuid[])`, [crypto.randomUUID(), [seen]]);
    await r.q(`select mark_recommendation_opened($1)`, [opened]);
    const { rows } = await r.q(`select id, read_rank from recommendations_to_me_page(200)`);
    await r.end();
    return (
      JSON.stringify(rows.map((x) => x.id)) ===
        JSON.stringify([unreadNew, unreadOld, seen, opened]) &&
      JSON.stringify(rows.map((x) => x.read_rank)) === JSON.stringify([0, 0, 1, 2])
    );
  };

  controls.push([
    'page unread-first order present -> unread, seen, opened (test (a) holds)',
    (await scenario('honest')) === true,
  ]);

  await db.sql(`
    create or replace function recommendations_to_me_page(
      p_limit integer default 100, p_after_rank smallint default null,
      p_after_recommended_at timestamptz default null, p_after_id uuid default null)
    returns table (id uuid, sender_id uuid, sender_username text, sender_display_name text,
      sender_avatar_path text, media_item_id uuid, media_kind media_kind, media_title text,
      series_title text, poster_path text, release_date date, genres text[],
      original_language text, runtime_minutes integer, recommended_at timestamptz,
      opened_at timestamptz, message text, seen_at timestamptz, read_rank smallint)
    language sql stable security invoker set search_path = public as $fn$
      select r.id, r.sender_id, p.username::text, p.display_name, p.avatar_path, m.id, m.kind,
             m.title, parent.title, m.poster_path, m.release_date, m.genres, m.original_language,
             m.runtime_minutes, r.recommended_at, recommendation_opened_at(r.id), r.message,
             recommendation_seen_at(r.id),
             (case when recommendation_opened_at(r.id) is not null then 2
                   when recommendation_seen_at(r.id) is not null then 1 else 0 end)::smallint
        from title_recommendations r
        join profiles p on p.id = r.sender_id and p.status = 'active'
        join media_items m on m.id = r.media_item_id
        left join media_items parent on parent.id = m.parent_id
       where r.recipient_id = auth.uid()
       order by (recommendation_opened_at(r.id) is not null), r.recommended_at desc, r.id desc
       limit least(greatest(coalesce(p_limit, 100), 1), 200);
    $fn$;`);

  results.push([
    'page orders by opened only -> a seen row jumps above unread ones (test (a) goes red)',
    (await scenario('mutant')) === false,
  ]);

  await db.close();
}

// --- Mutant 19: rank_group_note without its ranking_story:<actor> lock (20261130000200).
//     Built from the live body with only the lock line removed, so it tracks the real one.
{
  const db = await createRaceDb();
  const fx = fixtures(db);

  const scenario = async (label) => {
    const me = await fx.createUser();
    const titles = [];
    for (const n of [1, 2]) {
      const id = await fx.createMovie(`Mutant 19 ${label} ${n}`);
      await db.sql(`insert into user_media (user_id, media_item_id) values ($1, $2)`, [me, id]);
      await db.sql(
        `insert into rankings (user_id, media_item_id, category, bucket, position)
         values ($1, $2, 'movies', 'loved', $3)`,
        [me, id, n],
      );
      await db.sql(
        `insert into feed_events (actor_id, type, media_item_id, payload)
         values ($1, 'title_ranked', $2, '{"bucket":"loved","category":"movies"}')`,
        [me, id],
      );
      titles.push(id);
    }
    const key = (
      await db.rows(`select hashtextextended('ranking_story:' || $1::text, 0)::text as k`, [me])
    )[0].k;
    const t1 = await db.session('phone');
    const t2 = await db.session('tablet');
    try {
      await t1.actAs(me);
      await t2.actAs(me);
      await t1.begin();
      await t1.q(`select rank_group_note($1, $2)`, [crypto.randomUUID(), titles[0]]);
      const p2 = t2.start(`select rank_group_note($1, $2) as r`, [crypto.randomUUID(), titles[1]]);
      const blocked = t2.awaitBlocked({ on: 'advisory', advisoryKey: key, timeoutMs: 1500 });
      blocked.catch(() => {});
      await Promise.race([p2, blocked]).catch(() => {});
      await t1.commit();
      await p2;
      const [{ n }] = await db.rows(
        `select count(*)::int as n from feed_events where actor_id = $1 and type = 'ranking_batch'`,
        [me],
      );
      return n;
    } finally {
      await t1.rollback().catch(() => {});
      await t1.end().catch(() => {});
      await t2.end().catch(() => {});
    }
  };

  controls.push([
    'rank_group_note lock present -> two first rankings noted at once leave one group (RGW1 holds)',
    (await scenario('honest')) === 1,
  ]);

  const [{ def }] = await db.rows(
    `select pg_get_functiondef('rank_group_note(uuid, uuid)'::regprocedure) as def`,
  );
  // Since 20261130000900 the lock is the actor's two session keys, taken by one helper.
  const lockLine = /perform _lock_activity_session\(v_me\);/;
  if (!lockLine.test(def)) throw new Error('mutant 19: the lock line was not found in rank_group_note');
  await db.sql(def.replace(lockLine, '-- mutant 19: lock removed'));

  results.push([
    'rank_group_note lock dropped -> two first rankings in one half hour stay two cards',
    (await scenario('mutant')) === 0,
  ]);

  await db.close();
}

// --- Mutant 20: the session writers on their own family's key only (20261130000900).
{
  const db = await createRaceDb();
  const fx = fixtures(db);

  const scenario = async (label) => {
    const me = await fx.createUser();
    const film = await fx.createMovie(`Mutant 20 ${label} ranked`);
    const saved = await fx.createMovie(`Mutant 20 ${label} saved`);
    await db.sql(`insert into user_media (user_id, media_item_id) values ($1, $2)`, [me, film]);
    await db.sql(
      `insert into rankings (user_id, media_item_id, category, bucket, position)
       values ($1, $2, 'movies', 'loved', 1)`,
      [me, film],
    );
    await db.sql(
      `insert into feed_events (actor_id, type, media_item_id, payload)
       values ($1, 'title_ranked', $2, '{"bucket":"loved","category":"movies"}')`,
      [me, film],
    );
    const t1 = await db.session('phone');
    const t2 = await db.session('tablet');
    try {
      await t1.actAs(me);
      await t2.actAs(me);
      await t1.begin();
      await t1.q(`select rank_group_note($1, $2)`, [crypto.randomUUID(), film]);
      const p2 = t2.start(`select set_watchlist($1, $2, true) as r`, [crypto.randomUUID(), saved]);
      const blocked = t2.awaitBlocked({ timeoutMs: 1500 });
      blocked.catch(() => {});
      await Promise.race([p2, blocked]).catch(() => {});
      await t1.commit();
      await p2;
      const [{ n }] = await db.rows(
        `select count(distinct payload ->> 'started_at')::int as n from feed_events
          where actor_id = $1 and presented_in is null`,
        [me],
      );
      return n;
    } finally {
      await t1.rollback().catch(() => {});
      await t1.end().catch(() => {});
      await t2.end().catch(() => {});
    }
  };

  controls.push([
    'session keys present -> a ranking and a save at once share one window (RS1 holds)',
    (await scenario('honest')) === 1,
  ]);

  for (const [fn, sig, arg, family] of [
    ['rank_group_note', '(uuid, uuid)', 'v_me', 'ranking_story'],
    ['_post_watchlist_activity', '(uuid, uuid)', 'p_actor', 'watchlist_story'],
    // A save also acquires the shared key inside the December restore helper.
    // Model the split for the entire save path in this disposable database.
    ['_watchlist_restore_save', '(uuid, uuid)', 'p_actor', 'watchlist_story'],
  ]) {
    const [{ def }] = await db.rows(`select pg_get_functiondef($1::regprocedure) as def`, [
      `${fn}${sig}`,
    ]);
    const line = new RegExp(`perform _lock_activity_session\\(${arg}\\);`);
    if (!line.test(def)) throw new Error(`mutant 20: the session lock was not found in ${fn}`);
    await db.sql(
      def.replace(
        line,
        `perform pg_advisory_xact_lock(hashtextextended('${family}:' || ${arg}::text, 0)); -- mutant 20`,
      ),
    );
  }

  results.push([
    'session writers on their own family key -> a ranking and a save at once open two windows',
    (await scenario('mutant')) === 2,
  ]);

  await db.close();
}

// --- Mutant 21: a save that reads its window instead of claiming it (20261130001000).
{
  const db = await createRaceDb();
  const fx = fixtures(db);

  const scenario = async (label) => {
    const me = await fx.createUser();
    const a = await fx.createMovie(`Mutant 21 ${label} a`);
    const b = await fx.createMovie(`Mutant 21 ${label} b`);
    const early = await db.session('early');
    const late = await db.session('late');
    try {
      await early.actAs(me);
      await late.actAs(me);
      await early.begin();
      await early.q(`select pg_sleep(0.02)`);
      await late.q(`select set_watchlist($1, $2, true)`, [crypto.randomUUID(), a]);
      await early.q(`select set_watchlist($1, $2, true)`, [crypto.randomUUID(), b]);
      await early.commit();
      const [{ n }] = await db.rows(
        `select count(*)::int as n from feed_events
          where actor_id = $1 and type = 'watchlist_added' and presented_in is null`,
        [me],
      );
      return n;
    } finally {
      await early.rollback().catch(() => {});
      await early.end().catch(() => {});
      await late.end().catch(() => {});
    }
  };

  controls.push([
    'save claims its window -> a save that began first but locked second joins the post (WG5 holds)',
    (await scenario('honest')) === 1,
  ]);

  const [{ def }] = await db.rows(
    `select pg_get_functiondef('_post_watchlist_activity(uuid, uuid)'::regprocedure) as def`,
  );
  const claim = /v_anchor := _claim_window_start\(p_actor, now\(\), 'watchlist'\);/;
  if (!claim.test(def)) throw new Error('mutant 21: the claim was not found in _post_watchlist_activity');
  await db.sql(
    def.replace(claim, `v_anchor := _window_anchor(p_actor, now(), 'watchlist'); -- mutant 21`),
  );

  results.push([
    'save reads its window instead of claiming it -> a save that began first but locked second starts a second post',
    (await scenario('mutant')) === 2,
  ]);

  await db.close();
}

// --- Mutants 22 and 23: dismiss_received_recommendation without its guard, then without its
//     operation claim (20261130001200).
{
  const db = await createRaceDb();
  const fx = fixtures(db);

  const delivered = async (label) => {
    const sender = await fx.createUser();
    const recipient = await fx.createUser();
    await fx.mutualFollow(sender, recipient);
    const film = await fx.createMovie(`Mutant 22 ${label}`);
    const s = await db.session('sender');
    await s.actAs(sender);
    const sent = (
      await s.q(`select recommend_title($1, $2, $3) as r`, [crypto.randomUUID(), recipient, film])
    ).rows[0].r;
    await s.end();
    const r = await db.session('recipient');
    await r.actAs(recipient);
    return { id: sent.id, r };
  };
  const dismissedAt = async (id) =>
    (await db.rows(`select dismissed_at from title_recommendations where id = $1`, [id]))[0]
      .dismissed_at;
  const dismiss = async (r, id, op = crypto.randomUUID()) =>
    (await r.q(`select dismiss_received_recommendation($1, $2) as r`, [op, id])).rows[0].r;
  const restore = async (r, id) =>
    (
      await r.q(`select restore_received_recommendation($1, $2) as r`, [crypto.randomUUID(), id])
    ).rows[0].r;

  /** Twice in a row: does the second count the row again and move the time? */
  const twice = async (label) => {
    const { id, r } = await delivered(label);
    await dismiss(r, id);
    const first = await dismissedAt(id);
    await r.q(`select pg_sleep(0.01)`);
    const second = await dismiss(r, id);
    const after = await dismissedAt(id);
    await r.end();
    return second.dismissed === true && +after !== +first;
  };
  /** Dismiss, Undo, replay of the dismissal's id: is it removed again? */
  const replay = async (label) => {
    const { id, r } = await delivered(label);
    const op = crypto.randomUUID();
    await dismiss(r, id, op);
    await restore(r, id);
    await dismiss(r, id, op);
    const after = await dismissedAt(id);
    await r.end();
    return after !== null;
  };

  controls.push([
    'dismissal guard in place -> a second dismissal changes nothing (D1 holds)',
    !(await twice('honest-guard')),
  ]);
  controls.push([
    'dismissal claim in place -> a replay after Undo leaves it restored (D2 holds)',
    !(await replay('honest-claim')),
  ]);

  const [{ def }] = await db.rows(
    `select pg_get_functiondef('dismiss_received_recommendation(uuid, uuid)'::regprocedure) as def`,
  );
  const guard = /\n\s*and r\.dismissed_at is null;/;
  const claim =
    /if not _claim_operation\(p_operation_id, 'dismiss_received_recommendation'\) then\s*return jsonb_build_object\('status', 'already_applied'\);\s*end if;/;
  if (!guard.test(def)) throw new Error('mutant 22: the guard was not found');
  if (!claim.test(def)) throw new Error('mutant 23: the claim was not found');

  await db.sql(def.replace(guard, '; -- mutant 22'));
  results.push([
    'dismissal guard dropped -> a second dismissal counts the row again and moves dismissed_at',
    await twice('mutant-guard'),
  ]);

  await db.sql(def.replace(claim, '-- mutant 23'));
  results.push([
    'dismissal claim dropped -> a replay after Undo removes the recommendation again',
    await replay('mutant-claim'),
  ]);

  await db.close();
}

await stopCluster();
let ok = true;
for (const [name, passed] of results) {
  console.log(`${passed ? 'DETECTED ' : 'MISSED   '} ${name}`);
  if (!passed) ok = false;
}
for (const [name, held] of controls) {
  console.log(`${held ? 'CONTROL  ' : 'BROKEN   '} ${name}`);
  if (!held) ok = false;
}
console.log(`
${results.filter(([, d]) => d).length} / ${results.length} mutations detected, ${controls.filter(([, h]) => h).length} / ${controls.length} controls held`);
process.exit(ok ? 0 : 1);
