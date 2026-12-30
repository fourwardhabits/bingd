-- Keep all earned tiers, posts, notifications and pins. A subsequent removal
-- must use the rules under which each individual tier was originally earned.
alter table public.award_unlocks add column goal_version smallint not null default 2;
alter table public.award_unlocks alter column goal_version set default 3;
alter table public.award_tiers add column prior_threshold integer;
do $goals$
declare changed integer;
begin
 update public.award_tiers t
 set prior_threshold = t.threshold, threshold = g.goals[t.tier_index]
 from (values
  ('movie-muncher',array[5, 50, 300],array[5, 100, 500]),
  ('season-snacker',array[5, 25, 100],array[5, 50, 125]),
  ('two-screen-life',array[5, 12, 60],array[10, 50, 100]),
  ('one-done',array[5, 10, 20],array[5, 10, 20]),
  ('season-ticket',array[5, 10, 25],array[5, 15, 40]),
  ('play-it-again',array[5, 25, 100],array[5, 30, 100]),
  ('double-feature',array[5, 15, 60],array[5, 40, 150]),
  ('quick-flick',array[5, 10, 25],array[10, 40, 100]),
  ('settle-in',array[5, 10, 25],array[5, 20, 60]),
  ('directors-chair',array[5, 10, 20],array[5, 10, 20]),
  ('genre-gremlin',array[5, 12, 18],array[10, 15, 15]),
  ('boom-club',array[5, 25, 100],array[10, 75, 200]),
  ('quest-guest',array[5, 25, 100],array[10, 75, 200]),
  ('toon-bloom',array[5, 25, 100],array[10, 75, 200]),
  ('lol-mode',array[5, 25, 100],array[10, 75, 200]),
  ('crime-spree',array[5, 25, 100],array[10, 75, 200]),
  ('truth-worm',array[5, 25, 100],array[10, 75, 200]),
  ('softie-hours',array[5, 25, 100],array[10, 75, 200]),
  ('family-pack',array[5, 25, 100],array[10, 75, 200]),
  ('spellbound',array[5, 25, 100],array[10, 75, 200]),
  ('past-master',array[5, 25, 100],array[10, 75, 200]),
  ('scream-snack',array[5, 25, 100],array[10, 75, 200]),
  ('sound-check',array[5, 25, 100],array[10, 75, 200]),
  ('clue-crew',array[5, 25, 100],array[10, 75, 200]),
  ('space-brain',array[5, 25, 100],array[10, 75, 200]),
  ('nerve-center',array[5, 25, 100],array[10, 75, 200]),
  ('front-lines',array[5, 25, 100],array[10, 75, 200]),
  ('high-noon',array[5, 25, 100],array[10, 75, 200]),
  ('opening-year',array[5, 25, 100],array[10, 75, 250]),
  ('time-hopper',array[5, 25, 125],array[10, 75, 250]),
  ('silver-screen',array[5, 10, 40],array[5, 25, 75]),
  ('disco-days',array[5, 10, 40],array[10, 75, 200]),
  ('tape-deck',array[5, 12, 50],array[10, 75, 200]),
  ('dial-up-days',array[5, 15, 75],array[10, 75, 200]),
  ('decade-dipper',array[5, 8, 10],array[5, 10, 10]),
  ('yearbook',array[5, 25, 65],array[15, 40, 100]),
  ('passport-mode',array[5, 10, 20],array[5, 15, 30]),
  ('local-expert',array[5, 7, 10],array[5, 10, 15]),
  ('world-tv',array[5, 15, 50],array[5, 30, 100]),
  ('queue-dragon',array[5, 25, 100],array[10, 100, 500]),
  ('rating-rascal',array[5, 60, 350],array[5, 100, 500]),
  ('critics-corner',array[5, 25, 100],array[5, 50, 150]),
  ('comment-gremlin',array[5, 30, 200],array[5, 75, 300]),
  ('clap-club',array[5, 50, 300],array[5, 100, 500]),
  ('heart-magnet',array[5, 40, 250],array[5, 75, 300]),
  ('invite-instigator',array[5, 10, 25],array[5, 10, 25]),
  ('mutual-mania',array[5, 12, 50],array[5, 25, 75]),
  ('hype-courier',array[5, 20, 100],array[5, 30, 100]),
  ('good-call',array[5, 12, 50],array[5, 20, 50]),
  ('perfect-pitch',array[5, 12, 50],array[5, 20, 50]),
  ('reels-1940',array[5, 7, 18],array[10, 75, 200]),
  ('reels-1950',array[5, 10, 30],array[10, 75, 200]),
  ('reels-1960',array[5, 10, 40],array[10, 75, 200]),
  ('reels-2000',array[5, 25, 100],array[10, 75, 200]),
  ('reels-2010',array[8, 40, 175],array[10, 75, 200]),
  ('reels-2020',array[10, 50, 200],array[10, 75, 200]),
  ('before-sound',array[5, 7, 10],array[5, 10, 20]),
  ('prewar-reels',array[5, 8, 12],array[10, 75, 200]),
  ('deep-year',array[5, 15, 50],array[10, 40, 100]),
  ('decade-depth',array[5, 7, 9],array[5, 5, 10]),
  ('rom-com',array[5, 15, 50],array[5, 40, 100]),
  ('action-comedy',array[5, 15, 50],array[5, 40, 100]),
  ('space-scare',array[5, 15, 50],array[5, 40, 100]),
  ('funny-frights',array[5, 15, 50],array[5, 40, 100]),
  ('noir-files',array[5, 15, 50],array[5, 40, 100]),
  ('future-fights',array[5, 15, 50],array[5, 40, 100]),
  ('adventure-magic',array[5, 15, 50],array[5, 40, 100]),
  ('history-lessons',array[5, 15, 50],array[5, 40, 100]),
  ('animated-comedy',array[5, 15, 50],array[5, 40, 100]),
  ('hard-boiled',array[5, 15, 50],array[5, 40, 100]),
  ('original-ja',array[5, 15, 50],array[5, 30, 100]),
  ('original-ko',array[5, 15, 50],array[5, 30, 100]),
  ('original-es',array[5, 15, 50],array[5, 30, 100]),
  ('original-fr',array[5, 15, 50],array[5, 30, 100]),
  ('original-it',array[5, 15, 50],array[5, 30, 100]),
  ('original-de',array[5, 15, 50],array[5, 30, 100]),
  ('original-hi',array[5, 15, 50],array[5, 30, 100]),
  ('original-zh',array[5, 15, 50],array[5, 30, 100]),
  ('original-pt',array[5, 15, 50],array[5, 30, 100]),
  ('original-sv',array[5, 15, 50],array[5, 30, 100]),
  ('tv-detective',array[5, 25, 100],array[10, 75, 200]),
  ('tv-mystery',array[5, 25, 100],array[10, 75, 200]),
  ('tv-comedy',array[5, 25, 100],array[10, 75, 200]),
  ('tv-action',array[5, 25, 100],array[10, 75, 200]),
  ('tv-fantasy',array[5, 25, 100],array[10, 75, 200]),
  ('tv-drama',array[5, 25, 100],array[10, 75, 200]),
  ('tv-throwback',array[5, 12, 45],array[5, 20, 50]),
  ('pilot-season',array[5, 25, 100],array[10, 75, 150]),
  ('long-haul',array[5, 10, 20],array[5, 10, 25]),
  ('series-variety',array[5, 25, 100],array[10, 75, 200]),
  ('long-features',array[5, 10, 25],array[10, 40, 100]),
  ('period-action',array[5, 15, 50],array[5, 40, 100]),
  ('feature-length',array[5, 10, 25],array[10, 40, 100]),
  ('foreign-film',array[5, 25, 125],array[10, 60, 200]),
  ('animation-japan',array[5, 15, 50],array[5, 40, 100]),
  ('thrills-abroad',array[5, 15, 50],array[5, 40, 100]),
  ('romantic-drama',array[5, 15, 50],array[5, 40, 100]),
  ('pre-2000-horror',array[5, 15, 50],array[5, 40, 100]),
  ('classic-sci-fi',array[5, 15, 50],array[5, 40, 100]),
  ('triple-genre',array[5, 25, 100],array[10, 50, 150])
 ) g(k,previous,goals)
 where t.award_key=g.k and t.threshold=g.previous[t.tier_index];
 get diagnostics changed = row_count;
 if changed <> 300 or (select count(*) from public.award_tiers) <> 300 then
   raise exception 'Unexpected baseline for award goals';
 end if;
end $goals$;

-- Reuse the materialized collection for depth and both sides of cross-format awards.
-- A multi-season series contributes only once to any single genre or decade.
CREATE OR REPLACE FUNCTION public._award_counts_v2(p_user uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
with w as materialized (
 select m.id,coalesce(m.parent_id,m.id) item,m.kind, m.runtime_minutes mins, p.tmdb_id show_id,m.season_number,
 extract(year from m.release_date::date)::int yr,lower(coalesce(nullif(trim(m.original_language),''),nullif(trim(p.original_language),''))) lang,
 _award_effective_genres(m.kind::text,m.genres,p.genres) g, u.watched_on, u.note_visibility='public' and trim(u.note)<>'' review
 from user_media u join media_items m on m.id=u.media_item_id left join media_items p on p.id=m.parent_id
 where u.user_id=p_user and m.kind in ('movie','season')
), by_genre as (
 select ap.canonical,count(distinct item) n from w
 cross join lateral unnest(w.g) label join award_genre_patterns ap on lower(label) ~ ap.pattern
 group by ap.canonical
), by_decade as (
 select yr/10 decade,count(distinct item) n,count(distinct item) filter(where kind='movie') movies
 from w where yr is not null group by yr/10
), dates as (
 select media_item_id id,watched_on dt from watch_events where user_id=p_user and watched_on is not null
 union select id,watched_on from w where watched_on is not null
), films as (select * from w where kind='movie'), shows as (select * from w where kind='season' and season_number>0)
select jsonb_build_object(
 'movie-muncher',(select count(*) from films),'season-snacker',count(*) filter(where kind='season'),
 'one-done',(select count(distinct show_id) from shows where show_id in (87108,87739,4613,16997,157065,79525,90972,106541,212553,156484,226529,230777,219652,138624,92749,88396,86382,17627,70215,211180)),
 'season-ticket',(select count(*) from (select item from shows group by item having count(*)>=3) z),
 'play-it-again',(select count(*) from (select media_item_id from watch_events where user_id=p_user group by media_item_id having count(*)>=2) z),
 'double-feature',(select count(*) from (select dt from dates join films using(id) group by dt having count(distinct id)>=2) z),
 'quick-flick',(select count(*) from films where mins between 60 and 89),
 'settle-in',(select count(*) from films where mins>=180),
 'directors-chair',coalesce((select count(distinct f.id) from films f join media_cache mc on mc.media_item_id=f.id and mc.facet='credits'
 cross join lateral jsonb_array_elements(case when jsonb_typeof(mc.payload->'crew')='array' then mc.payload->'crew' else '[]'::jsonb end) person
 where person->>'job'='Director' and nullif(person->>'id','') is not null group by person->>'id' order by 1 desc limit 1),0),
 'opening-year',(select count(distinct id) from dates join films using(id) where extract(year from dt)=yr),
 'silver-screen',(select count(*) from films where yr<1960),
 'disco-days',(select count(*) from films where yr between 1970 and 1979),
 'tape-deck',(select count(*) from films where yr between 1980 and 1989),
 'dial-up-days',(select count(*) from films where yr between 1990 and 1999),
 'decade-dipper',count(distinct yr/10),'yearbook',count(distinct yr),
 'passport-mode',count(distinct lang) filter(where lang~'^[a-z]{2}$' and lang not in('xx','zz')),
 'local-expert',(select count(*) from (select lang from films where lang~'^[a-z]{2}$' and lang not in('xx','zz') group by lang having count(*)>=5) z),
 'world-tv',(select count(distinct item) from shows where lang~'^[a-z]{2}$' and lang not in('xx','zz','en')),
 'critics-corner',(select count(*) from (select media_item_id from watch_events where user_id=p_user and note_visibility='public' and trim(note)<>'' union select id from w where review) z),
 'clap-club',(select count(distinct r.feed_event_id) from reactions r join feed_events e on e.id=r.feed_event_id where r.user_id=p_user and e.actor_id<>p_user and e.type<>'follow_added' and can_view_profile(p_user,e.actor_id)),
 'good-call',(select count(distinct media_item_id) from title_recommendations where recipient_id=p_user and sender_id<>p_user and fulfilled_at>=recommended_at),
 'perfect-pitch',(select count(distinct media_item_id) from title_recommendations where sender_id=p_user and recipient_id<>p_user and fulfilled_at>=recommended_at),
 'boom-club',count(distinct item) filter(where _award_matches_genre(g,array['Action'])),
 'quest-guest',count(distinct item) filter(where _award_matches_genre(g,array['Adventure'])),
 'toon-bloom',count(distinct item) filter(where _award_matches_genre(g,array['Animation'])),
 'lol-mode',count(distinct item) filter(where _award_matches_genre(g,array['Comedy'])),
 'crime-spree',count(distinct item) filter(where _award_matches_genre(g,array['Crime'])),
 'truth-worm',count(distinct item) filter(where _award_matches_genre(g,array['Documentary'])),
 'softie-hours',count(distinct item) filter(where _award_matches_genre(g,array['Drama','Romance'])),
 'family-pack',count(distinct item) filter(where _award_matches_genre(g,array['Family'])),
 'spellbound',count(distinct item) filter(where _award_matches_genre(g,array['Fantasy'])),
 'past-master',count(distinct item) filter(where _award_matches_genre(g,array['History'])),
 'scream-snack',count(distinct item) filter(where _award_matches_genre(g,array['Horror'])),
 'sound-check',count(distinct item) filter(where _award_matches_genre(g,array['Music'])),
 'clue-crew',count(distinct item) filter(where _award_matches_genre(g,array['Mystery'])),
 'space-brain',count(distinct item) filter(where _award_matches_genre(g,array['Science Fiction'])),
 'nerve-center',count(distinct item) filter(where _award_matches_genre(g,array['Thriller'])),
 'front-lines',count(distinct item) filter(where _award_matches_genre(g,array['War'])),
 'high-noon',count(distinct item) filter(where _award_matches_genre(g,array['Western']))) || jsonb_build_object(
 'reels-1940', count(*) filter(where kind='movie' and yr between 1940 and 1949),
 'reels-1950', count(*) filter(where kind='movie' and yr between 1950 and 1959),
 'reels-1960', count(*) filter(where kind='movie' and yr between 1960 and 1969),
 'reels-2000', count(*) filter(where kind='movie' and yr between 2000 and 2009),
 'reels-2010', count(*) filter(where kind='movie' and yr between 2010 and 2019),
 'reels-2020', count(*) filter(where kind='movie' and yr between 2020 and 2029),
 'before-sound', count(*) filter(where kind='movie' and yr<1930),
 'prewar-reels', count(*) filter(where kind='movie' and yr between 1930 and 1939),
 'deep-year', (select coalesce(max(n),0) from (select count(*) n from films where yr is not null group by yr) y),
 'decade-depth', (select count(*) from (select yr/10 from films where yr is not null group by yr/10 having count(*)>=5) y),
 'rom-com', count(*) filter(where kind='movie' and g @> array['Romance','Comedy']::text[]),
 'action-comedy', count(*) filter(where kind='movie' and g @> array['Action','Comedy']::text[]),
 'space-scare', count(*) filter(where kind='movie' and g @> array['Science Fiction','Horror']::text[]),
 'funny-frights', count(*) filter(where kind='movie' and g @> array['Comedy','Horror']::text[]),
 'noir-files', count(*) filter(where kind='movie' and g @> array['Crime','Mystery']::text[]),
 'future-fights', count(*) filter(where kind='movie' and g @> array['Science Fiction','Action']::text[]),
 'adventure-magic', count(*) filter(where kind='movie' and g @> array['Adventure','Fantasy']::text[]),
 'history-lessons', count(*) filter(where kind='movie' and g @> array['History','Drama']::text[]),
 'animated-comedy', count(*) filter(where kind='movie' and g @> array['Animation','Comedy']::text[]),
 'hard-boiled', count(*) filter(where kind='movie' and g @> array['Crime','Thriller']::text[]),
 'original-ja', count(distinct item) filter(where (kind='movie' or season_number>0) and lang='ja'),
 'original-ko', count(distinct item) filter(where (kind='movie' or season_number>0) and lang='ko'),
 'original-es', count(distinct item) filter(where (kind='movie' or season_number>0) and lang='es'),
 'original-fr', count(distinct item) filter(where (kind='movie' or season_number>0) and lang='fr'),
 'original-it', count(distinct item) filter(where (kind='movie' or season_number>0) and lang='it'),
 'original-de', count(distinct item) filter(where (kind='movie' or season_number>0) and lang='de'),
 'original-hi', count(distinct item) filter(where (kind='movie' or season_number>0) and lang='hi'),
 'original-zh', count(distinct item) filter(where (kind='movie' or season_number>0) and lang='zh'),
 'original-pt', count(distinct item) filter(where (kind='movie' or season_number>0) and lang='pt'),
 'original-sv', count(distinct item) filter(where (kind='movie' or season_number>0) and lang='sv'),
 'tv-detective', count(distinct item) filter(where kind='season' and season_number>0 and 'Crime'=any(g)),
 'tv-mystery', count(distinct item) filter(where kind='season' and season_number>0 and 'Mystery'=any(g)),
 'tv-comedy', count(distinct item) filter(where kind='season' and season_number>0 and 'Comedy'=any(g)),
 'tv-action', count(distinct item) filter(where kind='season' and season_number>0 and 'Action & Adventure'=any(g)),
 'tv-fantasy', count(distinct item) filter(where kind='season' and season_number>0 and 'Sci-Fi & Fantasy'=any(g)),
 'tv-drama', count(distinct item) filter(where kind='season' and season_number>0 and 'Drama'=any(g)),
 'tv-throwback', count(distinct item) filter(where kind='season' and season_number>0 and yr<2010),
 'pilot-season', count(distinct item) filter(where kind='season' and season_number>0 and season_number=1),
 'long-haul', (select count(*) from (select item from shows group by item having count(distinct season_number)>=5) z),
 'series-variety', count(distinct item) filter(where kind='season' and season_number>0 and true),
 'long-features', count(*) filter(where kind='movie' and mins between 150 and 179),
 'period-action', count(*) filter(where kind='movie' and g @> array['Action','History']::text[]),
 'feature-length', count(*) filter(where kind='movie' and mins between 90 and 99),
 'foreign-film', count(*) filter(where kind='movie' and lang~'^[a-z]{2}$' and lang not in ('en','xx','zz')),
 'animation-japan', count(*) filter(where kind='movie' and lang='ja' and 'Animation'=any(g)),
 'thrills-abroad', count(*) filter(where kind='movie' and lang~'^[a-z]{2}$' and lang not in ('en','xx','zz') and 'Thriller'=any(g)),
 'romantic-drama', count(*) filter(where kind='movie' and g @> array['Drama','Romance']::text[]),
 'pre-2000-horror', count(*) filter(where kind='movie' and yr<2000 and 'Horror'=any(g)),
 'classic-sci-fi', count(*) filter(where kind='movie' and yr<2000 and 'Science Fiction'=any(g)),
 'triple-genre', count(*) filter(where kind='movie' and cardinality(g)>=4)) ||
 jsonb_build_object(
  'genre-gremlin:1',(select count(*) from by_genre),
  'genre-gremlin:2',(select count(*) from by_genre where n>=5),
  'genre-gremlin:3',(select count(*) from by_genre where n>=10),
  'decade-dipper:1',(select count(*) from by_decade),
  'decade-dipper:2',(select count(*) from by_decade),
  'decade-dipper:3',(select count(*) from by_decade where n>=5),
  'decade-depth:1',(select count(*) from by_decade where movies>=5),
  'decade-depth:2',(select count(*) from by_decade where movies>=10),
  'decade-depth:3',(select count(*) from by_decade where movies>=10)
 ) from w
$function$;

create function public._award_value_v3(p_user uuid,k text,i int,goal int,b jsonb)
returns bigint language sql stable set search_path = public,pg_temp as $$
 select case when k='two-screen-life' then
  case when (b->>'movie-muncher')::int >= (array[10,100,300])[i]
   then (b->>'season-snacker')::bigint else 0 end
  else coalesce((b->>(k||':'||i))::bigint,(b->>k)::bigint,_award_metric(p_user,k,goal)) end;
$$;
revoke all on function public._award_value_v3(uuid,text,int,int,jsonb) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION public._maybe_award_unlocks(p_user uuid, p_awards text[], p_media_item_id uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  counts_v2 jsonb;
  v_award    text;
  v_tier     record;
  v_metric   bigint;
  v_count    integer;
  v_top      record;
  v_top_val  bigint;
  v_event_id uuid;
  -- Which derived post this is within one causal action. See the migration
  -- header: 2 is the first award, and a second award in the same breath is 3.
  v_step     smallint := 2;
begin
  -- A deleted inviter, a null actor: nothing to record and nobody to tell.
  if p_user is null then
    return;
  end if;

  if 'movie-muncher'=any(p_awards) then
    p_awards:=p_awards||array['one-done','season-ticket','play-it-again','double-feature','quick-flick','settle-in','directors-chair','quest-guest','crime-spree','family-pack','spellbound','past-master','sound-check','clue-crew','nerve-center','front-lines','high-noon','opening-year','silver-screen','disco-days','tape-deck','dial-up-days','decade-dipper','yearbook','local-expert','world-tv','critics-corner'];
    -- Aggregate once per evaluation and skip all unreachable new tracks.
    counts_v2 := _award_counts_v2(p_user);
    p_awards := p_awards || array(
     select distinct t.award_key from award_tiers t
     where t.award_key=any(array['reels-1940','reels-1950','reels-1960','reels-2000','reels-2010','reels-2020','before-sound','prewar-reels','deep-year','decade-depth','rom-com','action-comedy','space-scare','funny-frights','noir-files','future-fights','adventure-magic','history-lessons','animated-comedy','hard-boiled','original-ja','original-ko','original-es','original-fr','original-it','original-de','original-hi','original-zh','original-pt','original-sv','tv-detective','tv-mystery','tv-comedy','tv-action','tv-fantasy','tv-drama','tv-throwback','pilot-season','long-haul','series-variety','long-features','period-action','feature-length','foreign-film','animation-japan','thrills-abroad','romantic-drama','pre-2000-horror','classic-sci-fi','triple-genre'])
      and (counts_v2->>t.award_key)::int>=t.threshold
      and not exists(select 1 from award_unlocks u where u.user_id=p_user
         and u.award_key=t.award_key and u.tier_key=t.tier_key)
     order by t.award_key);
  end if;
  foreach v_award in array p_awards loop
    v_top := null;

    for v_tier in
      select t.award_key, t.tier_key, t.tier_index, t.tier_label, t.display_name, t.threshold, t.social
        from award_tiers t
       where t.award_key = v_award
       order by t.tier_index
    loop
      -- One index probe answers the common path — the tier is already on the
      -- ledger — before any counting happens (_maybe_activate_invite's shape).
      if exists (
        select 1 from award_unlocks u
         where u.user_id = p_user
           and u.award_key = v_tier.award_key
           and u.tier_key = v_tier.tier_key
      ) then
        continue;
      end if;

      counts_v2:=coalesce(counts_v2,_award_counts_v2(p_user));
      v_metric:=_award_value_v3(p_user,v_award,v_tier.tier_index,v_tier.threshold,counts_v2);

      -- Requirements increase in count or depth at each step, so a
      -- tier that fails settles every tier above it.
      exit when v_metric < v_tier.threshold;

      insert into award_unlocks (user_id, award_key, tier_key, value_at_unlock)
      values (p_user, v_tier.award_key, v_tier.tier_key, v_metric)
      on conflict (user_id, award_key, tier_key) do nothing;

      get diagnostics v_count = row_count;
      if v_count = 1 then
        -- Ours to announce — but only the HIGHEST tier this call crossed. Two
        -- tiers crossed in one sync (rare: a whole tier span between actions)
        -- would otherwise post twice in one breath.
        v_top := v_tier;
        v_top_val := v_metric;
      end if;
    end loop;

    if v_top is not null then
      -- Future viewing milestones follow the usual Feed audience. Leave
      -- recommendations, private interactions and historic grants alone.
      if v_top.social or v_top.award_key not in
        ('hype-courier','clap-club','good-call','perfect-pitch','critics-corner') then
        insert into feed_events (actor_id, type, causal_step, payload)
        values (
          p_user, 'award_earned', v_step,
          jsonb_build_object(
            'award',      v_top.award_key,
            'tier',       v_top.tier_key,
            'award_name', v_top.display_name,
            'goal_version', 3, 'tier_label', v_top.tier_label
          )
        )
        on conflict (actor_id, ((payload ->> 'award')), ((payload ->> 'tier')))
          where type = 'award_earned'
          do nothing
        returning id into v_event_id;

        -- The cause, when the caller named one (20260902000100). `v_event_id` is null
        -- when the conflict gate above swallowed the insert -- another device announced
        -- the same tier first -- and the insert is skipped rather than guarded, because
        -- that event already has its own cause row from whoever won.
        if v_event_id is not null and p_media_item_id is not null then
          insert into feed_event_causes (feed_event_id, user_id, media_item_id)
          values (v_event_id, p_user, p_media_item_id);
        end if;
      end if;

      -- The congratulations, to the earner, actorless — nobody did this to them.
      -- The awards preference (default on as of this migration) gates it in the
      -- BEFORE trigger; push eligibility rides the ordinary pipeline.
      insert into notifications (recipient_id, type, payload)
      values (
        p_user, 'award_earned',
        jsonb_build_object(
          'award',      v_top.award_key,
          'tier',       v_top.tier_key,
          'award_name', v_top.display_name,
          'goal_version', 3, 'tier_label', v_top.tier_label
        )
      )
      on conflict (recipient_id, ((payload ->> 'award')), ((payload ->> 'tier')))
        where type = 'award_earned'
        do nothing;

      update award_unlocks
         set announced = true
       where user_id = p_user
         and award_key = v_top.award_key
         and tier_key = v_top.tier_key;

      -- Incremented per announced track, so two awards crossed by one action have
      -- a fixed order rather than whichever one a reader's page happens to return
      -- first. The order is p_awards' own, which is a literal array at every one
      -- of the nine call sites.
      v_step := v_step + 1;
    end if;
  end loop;
end;
$function$;
CREATE OR REPLACE FUNCTION public._award_revoke_unsupported(p_user uuid, p_awards text[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_tier record;
  snapshot_counts jsonb;
begin
  -- A cascade from a deleted account: the profile is already gone by the time a
  -- deferred trigger runs, and there is nobody to take a badge from.
  if p_user is null or not exists (select 1 from profiles where id = p_user) then
    return;
  end if;

  if 'movie-muncher'=any(p_awards) then
    p_awards:=p_awards||array['reels-1940','reels-1950','reels-1960','reels-2000','reels-2010','reels-2020','before-sound','prewar-reels','deep-year','decade-depth','rom-com','action-comedy','space-scare','funny-frights','noir-files','future-fights','adventure-magic','history-lessons','animated-comedy','hard-boiled','original-ja','original-ko','original-es','original-fr','original-it','original-de','original-hi','original-zh','original-pt','original-sv','tv-detective','tv-mystery','tv-comedy','tv-action','tv-fantasy','tv-drama','tv-throwback','pilot-season','long-haul','series-variety','long-features','period-action','feature-length','foreign-film','animation-japan','thrills-abroad','romantic-drama','pre-2000-horror','classic-sci-fi','triple-genre'];
  end if;
  -- The cheap exit, and it is the common one. A reader who has never earned a
  -- collection-derived tier answers this with one index probe on
  -- `award_unlocks_user` and computes no metric at all -- which is what makes a
  -- per-row deferred trigger affordable on a bulk delete.
  if not exists (
    select 1
      from award_unlocks u
      join award_tracks t on t.award_key = u.award_key
     where u.user_id = p_user
       and u.award_key = any (p_awards)
       and t.metric_kind = 'collection'
  ) then
    return;
  end if;

  perform _award_lock(p_user);

  -- Highest tier first, so the log of what happened reads downward and so a
  -- reader watching the feed sees the top tier go before the one under it. Each
  -- tier is measured against ITS OWN threshold rather than against the lowest,
  -- because Two-Screen Life's metric is capped per tier -- a single count would
  -- be the wrong number for two of its three rows.
  for v_tier in
    select u.award_key, u.tier_key, u.goal_version, t.tier_index,
      -- Historic gold was earned at 17 genres. An unrelated edit must not erase
      -- that win or its discussion. New wins use the depth rule.
      case when u.goal_version=3 then t.threshold
           when u.award_key='genre-gremlin' and t.tier_index=3 and u.value_at_unlock=17
           then 17 else t.prior_threshold end as threshold
      from award_unlocks u
      join award_tiers t on t.award_key = u.award_key and t.tier_key = u.tier_key
      join award_tracks k on k.award_key = u.award_key
     where u.user_id = p_user
       and u.award_key = any (p_awards)
       and k.metric_kind = 'collection'
     order by u.award_key, t.tier_index desc
  loop
    -- Read after the lock, inside a volatile function: a fresh snapshot per
    -- statement, so a transaction this one waited for is visible. See the header.
    snapshot_counts:=coalesce(snapshot_counts,_award_counts_v2(p_user));
    if v_tier.goal_version=3 then
      continue when _award_value_v3(p_user,v_tier.award_key,v_tier.tier_index,v_tier.threshold,snapshot_counts) >= v_tier.threshold;
    else
      continue when coalesce((snapshot_counts->>v_tier.award_key)::bigint,
        _award_metric(p_user, v_tier.award_key, v_tier.threshold)) >= v_tier.threshold;
    end if;

    -- The social post, where one was ever made. A tier that was backfilled by
    -- 20260828000100's rollout, or skipped past inside one crossing, carries
    -- `announced = false` and has no post; this deletes nothing for it.
    -- `feed_event_causes`, `reactions` and `comments` cascade from the event.
    delete from feed_events fe
     where fe.type = 'award_earned'
       and fe.actor_id = p_user
       and fe.payload ->> 'award' = v_tier.award_key
       and fe.payload ->> 'tier' = v_tier.tier_key;

    -- The congratulations, and with it -- through `push_outbox`'s cascade -- any
    -- queued push that has not been claimed. One already delivered to a phone is
    -- the operating system's and cannot be recalled.
    delete from notifications n
     where n.type = 'award_earned'
       and n.recipient_id = p_user
       and n.payload ->> 'award' = v_tier.award_key
       and n.payload ->> 'tier' = v_tier.tier_key;

    delete from award_unlocks u
     where u.user_id = p_user
       and u.award_key = v_tier.award_key
       and u.tier_key = v_tier.tier_key;
  end loop;
end;
$function$;

-- Expose one progress value per award, measured against the next unearned level.
create or replace function public._award_progress_v2(p_user uuid) returns jsonb
language sql stable set search_path=public,pg_temp as $$
 with base as materialized (select _award_counts_v2(p_user) b),
 next_goal as (
  select award_key,least(3,max(tier_index)+1) i from award_unlocks join award_tiers using(award_key,tier_key)
  where user_id=p_user group by award_key
 )
 select jsonb_object_agg(k,case when k='two-screen-life' then (b->>'season-snacker')::bigint
  else coalesce((b->>(k||':'||coalesce(i,1)))::bigint,(b->>k)::bigint,_award_metric(p_user,k,1)) end)
 from base cross join (select award_key k from award_tracks) a left join next_goal on award_key=k
$$;

CREATE OR REPLACE FUNCTION public.award_book_v2(p_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare me uuid:=auth.uid(); chosen text[]; levels jsonb;
begin
 if me is null or not coalesce(can_view_profile(me,p_user),false) then raise exception 'Unavailable' using errcode='42501'; end if;
 select pins into chosen from profile_award_pins where user_id=p_user;
 select coalesce(jsonb_object_agg(award_key,tier),'{}'::jsonb) into levels from
  (select award_key,max(tier_index) tier from award_unlocks join award_tiers using(award_key,tier_key)
   where user_id=p_user and (me=p_user or social or award_key=any(chosen)) group by award_key) z;
 return jsonb_build_object('earned',levels,'goalVersion',3,
 'legacy',coalesce((select jsonb_object_agg(award_key,legacy_tier) from
   (select award_key,max(tier_index) legacy_tier from award_unlocks join award_tiers using(award_key,tier_key)
    where user_id=p_user and goal_version=2 and levels?award_key and (me=p_user or social or award_key=any(chosen))
    group by award_key) legacy_levels),'{}'::jsonb),
 'counts',case when me=p_user then _award_progress_v2(me) else '{}'::jsonb end,
 'pins',array(select key from unnest(chosen) key where levels?key));
end $function$;
