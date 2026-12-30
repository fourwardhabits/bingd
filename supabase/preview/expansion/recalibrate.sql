-- Private staging only, after expand.sql. No announcement, push or cohort reset.
begin;
set local search_path=public,pg_temp;
lock table award_tiers,award_tracks,award_unlocks in share row exclusive mode;
create temporary table calibration22 (k text, tier int, prior int, goal int check(goal>=5),primary key(k,tier)) on commit drop;
insert into calibration22 values
 ('movie-muncher',1,5,5),
 ('movie-muncher',2,50,50),
 ('movie-muncher',3,300,300),
 ('season-snacker',1,3,5),
 ('season-snacker',2,20,25),
 ('season-snacker',3,100,100),
 ('two-screen-life',1,3,5),
 ('two-screen-life',2,12,12),
 ('two-screen-life',3,60,60),
 ('one-done',1,3,5),
 ('one-done',2,5,10),
 ('one-done',3,8,20),
 ('season-ticket',1,3,5),
 ('season-ticket',2,8,10),
 ('season-ticket',3,25,25),
 ('play-it-again',1,3,5),
 ('play-it-again',2,15,25),
 ('play-it-again',3,75,100),
 ('double-feature',1,3,5),
 ('double-feature',2,15,15),
 ('double-feature',3,60,60),
 ('quick-flick',1,3,5),
 ('quick-flick',2,8,10),
 ('quick-flick',3,18,25),
 ('settle-in',1,3,5),
 ('settle-in',2,7,10),
 ('settle-in',3,15,25),
 ('directors-chair',1,3,5),
 ('directors-chair',2,7,10),
 ('directors-chair',3,15,20),
 ('genre-gremlin',1,5,5),
 ('genre-gremlin',2,12,12),
 ('genre-gremlin',3,18,18),
 ('boom-club',1,3,5),
 ('boom-club',2,15,25),
 ('boom-club',3,100,100),
 ('quest-guest',1,3,5),
 ('quest-guest',2,15,25),
 ('quest-guest',3,75,100),
 ('toon-bloom',1,3,5),
 ('toon-bloom',2,12,25),
 ('toon-bloom',3,60,100),
 ('lol-mode',1,3,5),
 ('lol-mode',2,20,25),
 ('lol-mode',3,120,100),
 ('crime-spree',1,3,5),
 ('crime-spree',2,15,25),
 ('crime-spree',3,75,100),
 ('truth-worm',1,3,5),
 ('truth-worm',2,10,25),
 ('truth-worm',3,50,100),
 ('softie-hours',1,5,5),
 ('softie-hours',2,25,25),
 ('softie-hours',3,150,100),
 ('family-pack',1,3,5),
 ('family-pack',2,12,25),
 ('family-pack',3,50,100),
 ('spellbound',1,3,5),
 ('spellbound',2,12,25),
 ('spellbound',3,60,100),
 ('past-master',1,3,5),
 ('past-master',2,10,25),
 ('past-master',3,40,100),
 ('scream-snack',1,3,5),
 ('scream-snack',2,15,25),
 ('scream-snack',3,75,100),
 ('sound-check',1,3,5),
 ('sound-check',2,10,25),
 ('sound-check',3,40,100),
 ('clue-crew',1,3,5),
 ('clue-crew',2,12,25),
 ('clue-crew',3,60,100),
 ('space-brain',1,3,5),
 ('space-brain',2,15,25),
 ('space-brain',3,75,100),
 ('nerve-center',1,5,5),
 ('nerve-center',2,20,25),
 ('nerve-center',3,100,100),
 ('front-lines',1,3,5),
 ('front-lines',2,10,25),
 ('front-lines',3,40,100),
 ('high-noon',1,3,5),
 ('high-noon',2,8,25),
 ('high-noon',3,25,100),
 ('opening-year',1,5,5),
 ('opening-year',2,25,25),
 ('opening-year',3,100,100),
 ('time-hopper',1,5,5),
 ('time-hopper',2,25,25),
 ('time-hopper',3,125,125),
 ('silver-screen',1,3,5),
 ('silver-screen',2,10,10),
 ('silver-screen',3,40,40),
 ('disco-days',1,3,5),
 ('disco-days',2,10,10),
 ('disco-days',3,40,40),
 ('tape-deck',1,3,5),
 ('tape-deck',2,12,12),
 ('tape-deck',3,50,50),
 ('dial-up-days',1,3,5),
 ('dial-up-days',2,15,15),
 ('dial-up-days',3,75,75),
 ('decade-dipper',1,3,5),
 ('decade-dipper',2,6,8),
 ('decade-dipper',3,10,10),
 ('yearbook',1,5,5),
 ('yearbook',2,25,25),
 ('yearbook',3,65,65),
 ('passport-mode',1,3,5),
 ('passport-mode',2,8,10),
 ('passport-mode',3,20,20),
 ('local-expert',1,3,5),
 ('local-expert',2,5,7),
 ('local-expert',3,10,10),
 ('world-tv',1,3,5),
 ('world-tv',2,6,15),
 ('world-tv',3,10,50),
 ('queue-dragon',1,5,5),
 ('queue-dragon',2,25,25),
 ('queue-dragon',3,100,100),
 ('rating-rascal',1,5,5),
 ('rating-rascal',2,60,60),
 ('rating-rascal',3,350,350),
 ('critics-corner',1,3,5),
 ('critics-corner',2,20,25),
 ('critics-corner',3,100,100),
 ('comment-gremlin',1,3,5),
 ('comment-gremlin',2,30,30),
 ('comment-gremlin',3,200,200),
 ('clap-club',1,5,5),
 ('clap-club',2,50,50),
 ('clap-club',3,300,300),
 ('heart-magnet',1,5,5),
 ('heart-magnet',2,40,40),
 ('heart-magnet',3,250,250),
 ('invite-instigator',1,3,5),
 ('invite-instigator',2,10,10),
 ('invite-instigator',3,30,25),
 ('mutual-mania',1,3,5),
 ('mutual-mania',2,12,12),
 ('mutual-mania',3,50,50),
 ('hype-courier',1,3,5),
 ('hype-courier',2,20,20),
 ('hype-courier',3,100,100),
 ('good-call',1,3,5),
 ('good-call',2,12,12),
 ('good-call',3,50,50),
 ('perfect-pitch',1,3,5),
 ('perfect-pitch',2,12,12),
 ('perfect-pitch',3,50,50),
 ('reels-1940',1,3,5),
 ('reels-1940',2,7,7),
 ('reels-1940',3,18,18),
 ('reels-1950',1,3,5),
 ('reels-1950',2,10,10),
 ('reels-1950',3,30,30),
 ('reels-1960',1,3,5),
 ('reels-1960',2,10,10),
 ('reels-1960',3,40,40),
 ('reels-2000',1,5,5),
 ('reels-2000',2,25,25),
 ('reels-2000',3,100,100),
 ('reels-2010',1,8,8),
 ('reels-2010',2,40,40),
 ('reels-2010',3,175,175),
 ('reels-2020',1,10,10),
 ('reels-2020',2,50,50),
 ('reels-2020',3,200,200),
 ('before-sound',1,3,5),
 ('before-sound',2,5,7),
 ('before-sound',3,9,10),
 ('prewar-reels',1,3,5),
 ('prewar-reels',2,6,8),
 ('prewar-reels',3,12,12),
 ('deep-year',1,5,5),
 ('deep-year',2,15,15),
 ('deep-year',3,50,50),
 ('decade-depth',1,3,5),
 ('decade-depth',2,5,7),
 ('decade-depth',3,9,9),
 ('rom-com',1,3,5),
 ('rom-com',2,12,15),
 ('rom-com',3,50,50),
 ('action-comedy',1,3,5),
 ('action-comedy',2,15,15),
 ('action-comedy',3,60,50),
 ('space-scare',1,3,5),
 ('space-scare',2,8,15),
 ('space-scare',3,25,50),
 ('funny-frights',1,3,5),
 ('funny-frights',2,8,15),
 ('funny-frights',3,20,50),
 ('noir-files',1,3,5),
 ('noir-files',2,10,15),
 ('noir-files',3,40,50),
 ('future-fights',1,3,5),
 ('future-fights',2,15,15),
 ('future-fights',3,65,50),
 ('adventure-magic',1,3,5),
 ('adventure-magic',2,12,15),
 ('adventure-magic',3,50,50),
 ('history-lessons',1,3,5),
 ('history-lessons',2,12,15),
 ('history-lessons',3,45,50),
 ('animated-comedy',1,3,5),
 ('animated-comedy',2,15,15),
 ('animated-comedy',3,60,50),
 ('hard-boiled',1,3,5),
 ('hard-boiled',2,15,15),
 ('hard-boiled',3,65,50),
 ('original-ja',1,3,5),
 ('original-ja',2,15,15),
 ('original-ja',3,65,50),
 ('original-ko',1,3,5),
 ('original-ko',2,12,15),
 ('original-ko',3,40,50),
 ('original-es',1,3,5),
 ('original-es',2,12,15),
 ('original-es',3,45,50),
 ('original-fr',1,3,5),
 ('original-fr',2,12,15),
 ('original-fr',3,50,50),
 ('original-it',1,3,5),
 ('original-it',2,8,15),
 ('original-it',3,25,50),
 ('original-de',1,3,5),
 ('original-de',2,8,15),
 ('original-de',3,25,50),
 ('original-hi',1,3,5),
 ('original-hi',2,8,15),
 ('original-hi',3,25,50),
 ('original-zh',1,3,5),
 ('original-zh',2,12,15),
 ('original-zh',3,45,50),
 ('original-pt',1,3,5),
 ('original-pt',2,8,15),
 ('original-pt',3,22,50),
 ('original-sv',1,3,5),
 ('original-sv',2,6,15),
 ('original-sv',3,15,50),
 ('tv-detective',1,3,5),
 ('tv-detective',2,12,25),
 ('tv-detective',3,35,100),
 ('tv-mystery',1,3,5),
 ('tv-mystery',2,10,25),
 ('tv-mystery',3,30,100),
 ('tv-comedy',1,3,5),
 ('tv-comedy',2,15,25),
 ('tv-comedy',3,45,100),
 ('tv-action',1,3,5),
 ('tv-action',2,10,25),
 ('tv-action',3,35,100),
 ('tv-fantasy',1,3,5),
 ('tv-fantasy',2,12,25),
 ('tv-fantasy',3,40,100),
 ('tv-drama',1,5,5),
 ('tv-drama',2,20,25),
 ('tv-drama',3,85,100),
 ('tv-throwback',1,3,5),
 ('tv-throwback',2,12,12),
 ('tv-throwback',3,45,45),
 ('pilot-season',1,5,5),
 ('pilot-season',2,25,25),
 ('pilot-season',3,100,100),
 ('long-haul',1,3,5),
 ('long-haul',2,6,10),
 ('long-haul',3,15,20),
 ('series-variety',1,5,5),
 ('series-variety',2,30,25),
 ('series-variety',3,150,100),
 ('long-features',1,3,5),
 ('long-features',2,10,10),
 ('long-features',3,35,25),
 ('period-action',1,3,5),
 ('period-action',2,8,15),
 ('period-action',3,20,50),
 ('feature-length',1,3,5),
 ('feature-length',2,10,10),
 ('feature-length',3,30,25),
 ('foreign-film',1,5,5),
 ('foreign-film',2,25,25),
 ('foreign-film',3,125,125),
 ('animation-japan',1,3,5),
 ('animation-japan',2,10,15),
 ('animation-japan',3,30,50),
 ('thrills-abroad',1,3,5),
 ('thrills-abroad',2,12,15),
 ('thrills-abroad',3,40,50),
 ('romantic-drama',1,3,5),
 ('romantic-drama',2,12,15),
 ('romantic-drama',3,50,50),
 ('pre-2000-horror',1,3,5),
 ('pre-2000-horror',2,8,15),
 ('pre-2000-horror',3,30,50),
 ('classic-sci-fi',1,3,5),
 ('classic-sci-fi',2,10,15),
 ('classic-sci-fi',3,35,50),
 ('triple-genre',1,5,5),
 ('triple-genre',2,25,25),
 ('triple-genre',3,100,100);
do $guard$ begin
 if (select count(*) from award_tiers)<>300 or
 (select count(*) from award_tiers t join calibration22 c on t.award_key=c.k and t.tier_index=c.tier and t.threshold=c.prior)<>300
 then raise exception 'Expected preview 21 thresholds'; end if;
end $guard$;
create temporary table counts22 on commit drop as select (select count(*) from feed_events) posts,(select count(*) from notifications) inbox;
update award_tiers t set threshold=c.goal from calibration22 c where c.k=t.award_key and c.tier=t.tier_index and t.threshold<>c.goal;
CREATE OR REPLACE FUNCTION public._award_metric(p_user uuid, p_award text, p_threshold integer)
 RETURNS bigint
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare
  v bigint;
begin
  case p_award
    when 'movie-muncher' then
      select count(*) into v
        from user_media um join media_items m on m.id = um.media_item_id
       where um.user_id = p_user and m.kind = 'movie';

    when 'season-snacker' then
      select count(*) into v
        from user_media um join media_items m on m.id = um.media_item_id
       where um.user_id = p_user and m.kind = 'season';

    when 'invite-instigator' then
      -- The predicate 20260827001100 declared canonical: attributed AND activated.
      select count(*) into v
        from invite_attributions ia
       where ia.inviter_id = p_user and ia.activated_at is not null;

    when 'queue-dragon' then
      select count(*) into v
        from watchlist w join media_items m on m.id = w.media_item_id
       where w.user_id = p_user and m.kind in ('movie', 'season');

    when 'rating-rascal' then
      select count(*) into v
        from rankings r join media_items m on m.id = r.media_item_id
       -- 20261114000200: a ranked show is a ranking, so it counts toward the rankings award.
       where r.user_id = p_user and m.kind in ('movie', 'season', 'series');

    when 'comment-gremlin' then
      -- Comments authored, and ONLY comments (founder split, 20260901000100).
      -- The public-note term that used to be added here is gone: a review is a
      -- different behaviour from a comment and no longer moves this track.
      -- Tombstones are still counted -- a retraction does not un-say that the
      -- person wrote. Owner truth: no viewer-relative comments_read filtering,
      -- for the reason 20260828000100's header gives.
      select count(*) into v from comments c where c.author_id = p_user;

    when 'hype-courier' then
      select count(*) into v
        from title_recommendations tr
       where tr.sender_id = p_user;

    when 'time-hopper' then
      -- Number(release_date.slice(0,4)) < 2000, with the same silence for a
      -- missing or malformed date the JS NaN gives.
      select count(*) into v
        from user_media um join media_items m on m.id = um.media_item_id
       where um.user_id = p_user
         and m.kind in ('movie', 'season')
         and m.release_date is not null
         and left(m.release_date::text, 4) ~ '^[0-9]{4}$'
         and left(m.release_date::text, 4)::integer < 2000;

    when 'genre-gremlin' then
      -- COUNT DISTINCT canonical genres present anywhere in the collection.
      select count(distinct ap.canonical) into v
        from user_media um
        join media_items m on m.id = um.media_item_id
        left join media_items par on par.id = m.parent_id
        cross join lateral unnest(
          _award_effective_genres(m.kind::text, m.genres, par.genres)
        ) as label
        join award_genre_patterns ap on lower(label) ~ ap.pattern
       where um.user_id = p_user
         and m.kind in ('movie', 'season');

    when 'two-screen-life' then
      select case when count(*) filter(where m.kind='movie')>=case p_threshold when 1 then 5 when 10 then 45 when 25 then 120 when 5 then 5 when 12 then 45 else 250 end
        then count(*) filter(where m.kind='season') else 0 end into v
      from user_media um join media_items m on m.id=um.media_item_id where um.user_id=p_user;
    when 'heart-magnet' then
      -- Reactions on the user's own feed events, excluding their own — the
      -- client's neq(user_id) written where the database can see it.
      select count(*) into v
        from reactions r
        join feed_events fe on fe.id = r.feed_event_id
       where fe.actor_id = p_user and r.user_id <> p_user
         -- 20261201000100: reactions on follow stories do not count.
         and fe.type <> 'follow_added';

    when 'mutual-mania' then
      -- Approved in both directions, with a profile that still exists. Existence,
      -- not can_i_view — the ledger has no viewer. Self is impossible
      -- (no_self_follow), stated anyway.
      select count(*) into v
        from follows a
        join follows b on b.follower_id = a.followee_id
                      and b.followee_id = a.follower_id
        join profiles p on p.id = a.followee_id
       where a.follower_id = p_user
         and a.followee_id <> p_user
         and a.state = 'approved'
         and b.state = 'approved';

    else
      v:=(_award_counts_v2(p_user)->>p_award)::bigint; if v is null then raise exception 'unknown award %', p_award using errcode='22023'; end if;
  end case;

  return coalesce(v, 0);
end;
$function$;
-- A single silent reconciliation. Retain dates for still-qualified tiers.
-- No calls to the live announcement path, and no rewrite of past posts.
lock table public.profile_award_pins in share row exclusive mode;
create temporary table expected_tiers on commit drop as
with progress as materialized (
 select id,_award_progress_v2(id) m from profiles
)
select id as user_id,t.award_key,t.tier_key,(m->>t.award_key)::bigint as value_at_unlock
from progress cross join award_tiers t
where (m->>t.award_key)::bigint>=t.threshold
and (t.award_key<>'two-screen-life' or (m->>'movie-muncher')::int>=(array[5,45,250])[tier_index]);
delete from award_unlocks u where not exists
 (select 1 from expected_tiers e where (u.user_id,u.award_key,u.tier_key)=(e.user_id,e.award_key,e.tier_key));
insert into award_unlocks(user_id,award_key,tier_key,value_at_unlock,announced)
select user_id,award_key,tier_key,value_at_unlock,false from expected_tiers
on conflict (user_id,award_key,tier_key) do update set value_at_unlock=excluded.value_at_unlock;
update profile_award_pins p set pins=array(
 select key from unnest(p.pins) with ordinality a(key,ord)
 where exists(select 1 from award_unlocks u where u.user_id=p.user_id and u.award_key=a.key) order by ord
);

do $check$ begin
 if exists (select from counts22 where posts<>(select count(*) from feed_events) or inbox<>(select count(*) from notifications))
 or (select count(*) from award_unlocks)<>(select count(*) from expected_tiers)
 then raise exception 'Unexpected announcement or award count'; end if;
end $check$;
commit;
