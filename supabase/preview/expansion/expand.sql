-- Private preview. Requires the v2 award book and Preview 19 Season Ticket fix.
-- Apply separately from the mobile client. No code here sends a historical alert.
begin;
set local search_path = public, pg_temp;
lock table award_tiers,award_tracks,award_unlocks in share row exclusive mode;
do $check$
begin
 if (select count(*) from award_tracks) <> 50 or (select count(*) from award_tiers) <> 150
    or position('season-ticket'' then' in pg_get_functiondef('public._maybe_award_unlocks(uuid,text[],uuid)'::regprocedure))=0
    or exists (
       select 1 from (values
        ('movie-muncher','bronze',5),
        ('movie-muncher','silver',50),
        ('movie-muncher','gold',125),
        ('season-snacker','bronze',2),
        ('season-snacker','silver',12),
        ('season-snacker','gold',30),
        ('two-screen-life','tourist',1),
        ('two-screen-life','resident',10),
        ('two-screen-life','mayor',25),
        ('one-done','bronze',1),
        ('one-done','silver',4),
        ('one-done','gold',10),
        ('season-ticket','bronze',1),
        ('season-ticket','silver',3),
        ('season-ticket','gold',7),
        ('play-it-again','bronze',1),
        ('play-it-again','silver',5),
        ('play-it-again','gold',12),
        ('double-feature','bronze',1),
        ('double-feature','silver',5),
        ('double-feature','gold',12),
        ('quick-flick','bronze',2),
        ('quick-flick','silver',8),
        ('quick-flick','gold',20),
        ('settle-in','bronze',1),
        ('settle-in','silver',4),
        ('settle-in','gold',10),
        ('directors-chair','bronze',2),
        ('directors-chair','silver',4),
        ('directors-chair','gold',8),
        ('genre-gremlin','dabbler',4),
        ('genre-gremlin','mixer',12),
        ('genre-gremlin','chaos-collector',16),
        ('boom-club','spark',3),
        ('boom-club','blast',15),
        ('boom-club','detonation',40),
        ('quest-guest','bronze',2),
        ('quest-guest','silver',10),
        ('quest-guest','gold',25),
        ('toon-bloom','sketch',2),
        ('toon-bloom','ink-pop',8),
        ('toon-bloom','cartoon-chaos',20),
        ('lol-mode','giggle',3),
        ('lol-mode','cackle',15),
        ('lol-mode','wheeze',40),
        ('crime-spree','bronze',2),
        ('crime-spree','silver',8),
        ('crime-spree','gold',20),
        ('truth-worm','curious',1),
        ('truth-worm','investigator',5),
        ('truth-worm','deep-dive',12),
        ('softie-hours','sniffle',3),
        ('softie-hours','tearjerker',20),
        ('softie-hours','sob-lord',50),
        ('family-pack','bronze',2),
        ('family-pack','silver',8),
        ('family-pack','gold',20),
        ('spellbound','bronze',2),
        ('spellbound','silver',8),
        ('spellbound','gold',20),
        ('past-master','bronze',1),
        ('past-master','silver',4),
        ('past-master','gold',10),
        ('scream-snack','spooky-sip',2),
        ('scream-snack','slash-snack',10),
        ('scream-snack','nightmare-fuel',25),
        ('sound-check','bronze',1),
        ('sound-check','silver',4),
        ('sound-check','gold',10),
        ('clue-crew','bronze',2),
        ('clue-crew','silver',8),
        ('clue-crew','gold',20),
        ('space-brain','liftoff',2),
        ('space-brain','moonwalker',10),
        ('space-brain','galaxy-mind',25),
        ('nerve-center','bronze',3),
        ('nerve-center','silver',15),
        ('nerve-center','gold',40),
        ('front-lines','bronze',1),
        ('front-lines','silver',4),
        ('front-lines','gold',10),
        ('high-noon','bronze',1),
        ('high-noon','silver',3),
        ('high-noon','gold',8),
        ('opening-year','bronze',2),
        ('opening-year','silver',10),
        ('opening-year','gold',25),
        ('time-hopper','retro-snack',3),
        ('time-hopper','vhs-vibes',12),
        ('time-hopper','time-traveler',30),
        ('silver-screen','bronze',1),
        ('silver-screen','silver',3),
        ('silver-screen','gold',8),
        ('disco-days','bronze',1),
        ('disco-days','silver',4),
        ('disco-days','gold',10),
        ('tape-deck','bronze',1),
        ('tape-deck','silver',5),
        ('tape-deck','gold',12),
        ('dial-up-days','bronze',2),
        ('dial-up-days','silver',7),
        ('dial-up-days','gold',18),
        ('decade-dipper','bronze',2),
        ('decade-dipper','silver',5),
        ('decade-dipper','gold',8),
        ('yearbook','bronze',4),
        ('yearbook','silver',18),
        ('yearbook','gold',40),
        ('passport-mode','hitchhiker',2),
        ('passport-mode','jetsetter',6),
        ('passport-mode','globetrotter',12),
        ('local-expert','bronze',1),
        ('local-expert','silver',3),
        ('local-expert','gold',6),
        ('world-tv','bronze',1),
        ('world-tv','silver',3),
        ('world-tv','gold',8),
        ('queue-dragon','seedling',5),
        ('queue-dragon','hoarder',20),
        ('queue-dragon','queue-dragon',50),
        ('rating-rascal','scribbler',5),
        ('rating-rascal','score-goblin',60),
        ('rating-rascal','rank-beast',150),
        ('critics-corner','bronze',1),
        ('critics-corner','silver',12),
        ('critics-corner','gold',30),
        ('comment-gremlin','whisper',1),
        ('comment-gremlin','chatterbox',20),
        ('comment-gremlin','megaphone',50),
        ('clap-club','bronze',3),
        ('clap-club','silver',40),
        ('clap-club','gold',100),
        ('heart-magnet','warmup',2),
        ('heart-magnet','favorite',25),
        ('heart-magnet','scene-stealer',60),
        ('invite-instigator','bronze',1),
        ('invite-instigator','silver',3),
        ('invite-instigator','gold',8),
        ('mutual-mania','hello',1),
        ('mutual-mania','inner-circle',5),
        ('mutual-mania','main-character',12),
        ('hype-courier','nudge',1),
        ('hype-courier','messenger',12),
        ('hype-courier','hype-train',30),
        ('good-call','bronze',1),
        ('good-call','silver',5),
        ('good-call','gold',12),
        ('perfect-pitch','bronze',1),
        ('perfect-pitch','silver',5),
        ('perfect-pitch','gold',12)
       ) as prior(award_key,tier_key,expected) left join award_tiers t using(award_key,tier_key)
       where t.threshold is distinct from prior.expected
    ) then raise exception 'Expected Preview 20 award configuration'; end if;
end $check$;

update award_tiers as t set threshold=v.goal,display_name=t.tier_label from (values
 ('movie-muncher',1,5),
 ('movie-muncher',2,50),
 ('movie-muncher',3,300),
 ('season-snacker',1,3),
 ('season-snacker',2,20),
 ('season-snacker',3,100),
 ('two-screen-life',1,3),
 ('two-screen-life',2,12),
 ('two-screen-life',3,60),
 ('one-done',1,3),
 ('one-done',2,5),
 ('one-done',3,8),
 ('season-ticket',1,3),
 ('season-ticket',2,8),
 ('season-ticket',3,25),
 ('play-it-again',1,3),
 ('play-it-again',2,15),
 ('play-it-again',3,75),
 ('double-feature',1,3),
 ('double-feature',2,15),
 ('double-feature',3,60),
 ('quick-flick',1,3),
 ('quick-flick',2,8),
 ('quick-flick',3,18),
 ('settle-in',1,3),
 ('settle-in',2,7),
 ('settle-in',3,15),
 ('directors-chair',1,3),
 ('directors-chair',2,7),
 ('directors-chair',3,15),
 ('genre-gremlin',1,5),
 ('genre-gremlin',2,12),
 ('genre-gremlin',3,18),
 ('boom-club',1,3),
 ('boom-club',2,15),
 ('boom-club',3,100),
 ('quest-guest',1,3),
 ('quest-guest',2,15),
 ('quest-guest',3,75),
 ('toon-bloom',1,3),
 ('toon-bloom',2,12),
 ('toon-bloom',3,60),
 ('lol-mode',1,3),
 ('lol-mode',2,20),
 ('lol-mode',3,120),
 ('crime-spree',1,3),
 ('crime-spree',2,15),
 ('crime-spree',3,75),
 ('truth-worm',1,3),
 ('truth-worm',2,10),
 ('truth-worm',3,50),
 ('softie-hours',1,5),
 ('softie-hours',2,25),
 ('softie-hours',3,150),
 ('family-pack',1,3),
 ('family-pack',2,12),
 ('family-pack',3,50),
 ('spellbound',1,3),
 ('spellbound',2,12),
 ('spellbound',3,60),
 ('past-master',1,3),
 ('past-master',2,10),
 ('past-master',3,40),
 ('scream-snack',1,3),
 ('scream-snack',2,15),
 ('scream-snack',3,75),
 ('sound-check',1,3),
 ('sound-check',2,10),
 ('sound-check',3,40),
 ('clue-crew',1,3),
 ('clue-crew',2,12),
 ('clue-crew',3,60),
 ('space-brain',1,3),
 ('space-brain',2,15),
 ('space-brain',3,75),
 ('nerve-center',1,5),
 ('nerve-center',2,20),
 ('nerve-center',3,100),
 ('front-lines',1,3),
 ('front-lines',2,10),
 ('front-lines',3,40),
 ('high-noon',1,3),
 ('high-noon',2,8),
 ('high-noon',3,25),
 ('opening-year',1,5),
 ('opening-year',2,25),
 ('opening-year',3,100),
 ('time-hopper',1,5),
 ('time-hopper',2,25),
 ('time-hopper',3,125),
 ('silver-screen',1,3),
 ('silver-screen',2,10),
 ('silver-screen',3,40),
 ('disco-days',1,3),
 ('disco-days',2,10),
 ('disco-days',3,40),
 ('tape-deck',1,3),
 ('tape-deck',2,12),
 ('tape-deck',3,50),
 ('dial-up-days',1,3),
 ('dial-up-days',2,15),
 ('dial-up-days',3,75),
 ('decade-dipper',1,3),
 ('decade-dipper',2,6),
 ('decade-dipper',3,10),
 ('yearbook',1,5),
 ('yearbook',2,25),
 ('yearbook',3,65),
 ('passport-mode',1,3),
 ('passport-mode',2,8),
 ('passport-mode',3,20),
 ('local-expert',1,3),
 ('local-expert',2,5),
 ('local-expert',3,10),
 ('world-tv',1,3),
 ('world-tv',2,6),
 ('world-tv',3,10),
 ('queue-dragon',1,5),
 ('queue-dragon',2,25),
 ('queue-dragon',3,100),
 ('rating-rascal',1,5),
 ('rating-rascal',2,60),
 ('rating-rascal',3,350),
 ('critics-corner',1,3),
 ('critics-corner',2,20),
 ('critics-corner',3,100),
 ('comment-gremlin',1,3),
 ('comment-gremlin',2,30),
 ('comment-gremlin',3,200),
 ('clap-club',1,5),
 ('clap-club',2,50),
 ('clap-club',3,300),
 ('heart-magnet',1,5),
 ('heart-magnet',2,40),
 ('heart-magnet',3,250),
 ('invite-instigator',1,3),
 ('invite-instigator',2,10),
 ('invite-instigator',3,30),
 ('mutual-mania',1,3),
 ('mutual-mania',2,12),
 ('mutual-mania',3,50),
 ('hype-courier',1,3),
 ('hype-courier',2,20),
 ('hype-courier',3,100),
 ('good-call',1,3),
 ('good-call',2,12),
 ('good-call',3,50),
 ('perfect-pitch',1,3),
 ('perfect-pitch',2,12),
 ('perfect-pitch',3,50)
) as v(k,idx,goal) where t.award_key=v.k and t.tier_index=v.idx;

insert into award_tracks(award_key,metric_kind)
select k,'collection' from unnest(array['reels-1940','reels-1950','reels-1960','reels-2000','reels-2010','reels-2020','before-sound','prewar-reels','deep-year','decade-depth','rom-com','action-comedy','space-scare','funny-frights','noir-files','future-fights','adventure-magic','history-lessons','animated-comedy','hard-boiled','original-ja','original-ko','original-es','original-fr','original-it','original-de','original-hi','original-zh','original-pt','original-sv','tv-detective','tv-mystery','tv-comedy','tv-action','tv-fantasy','tv-drama','tv-throwback','pilot-season','long-haul','series-variety','long-features','period-action','feature-length','foreign-film','animation-japan','thrills-abroad','romantic-drama','pre-2000-horror','classic-sci-fi','triple-genre']) k;
-- Personal until pinned. Do not disclose someone's viewing patterns by default.
insert into award_tiers(award_key,tier_index,tier_key,tier_label,display_name,threshold,social) values
 ('reels-1940',1,'bronze','Radio Days','Radio Days',3,false),
 ('reels-1940',2,'silver','Newsreel Regular','Newsreel Regular',7,false),
 ('reels-1940',3,'gold','Silver Nitrate','Silver Nitrate',18,false),
 ('reels-1950',1,'bronze','Drive-In Date','Drive-In Date',3,false),
 ('reels-1950',2,'silver','Double Scoop','Double Scoop',10,false),
 ('reels-1950',3,'gold','CinemaScope','CinemaScope',30,false),
 ('reels-1960',1,'bronze','Flower Power','Flower Power',3,false),
 ('reels-1960',2,'silver','Mod Squad','Mod Squad',10,false),
 ('reels-1960',3,'gold','Swinging Sixties','Swinging Sixties',40,false),
 ('reels-2000',1,'bronze','DVD Menu','DVD Menu',5,false),
 ('reels-2000',2,'silver','Bonus Features','Bonus Features',25,false),
 ('reels-2000',3,'gold','Box Set','Box Set',100,false),
 ('reels-2010',1,'bronze','Stream Starter','Stream Starter',8,false),
 ('reels-2010',2,'silver','Auto Play','Auto Play',40,false),
 ('reels-2010',3,'gold','Skip Intro','Skip Intro',175,false),
 ('reels-2020',1,'bronze','Now Playing','Now Playing',10,false),
 ('reels-2020',2,'silver','The New Wave','The New Wave',50,false),
 ('reels-2020',3,'gold','Time Capsule','Time Capsule',200,false),
 ('before-sound',1,'bronze','Cue Card','Cue Card',3,false),
 ('before-sound',2,'silver','Piano Pit','Piano Pit',5,false),
 ('before-sound',3,'gold','Silent Star','Silent Star',9,false),
 ('prewar-reels',1,'bronze','Extra Extra','Extra Extra',3,false),
 ('prewar-reels',2,'silver','Front Page','Front Page',6,false),
 ('prewar-reels',3,'gold','Stop the Presses','Stop the Presses',12,false),
 ('deep-year',1,'bronze','Class Photo','Class Photo',5,false),
 ('deep-year',2,'silver','Year in Review','Year in Review',15,false),
 ('deep-year',3,'gold','Vintage Reserve','Vintage Reserve',50,false),
 ('decade-depth',1,'bronze','Shelf Space','Shelf Space',3,false),
 ('decade-depth',2,'silver','Stacks on Stacks','Stacks on Stacks',5,false),
 ('decade-depth',3,'gold','Living Archive','Living Archive',9,false),
 ('rom-com',1,'bronze','Meet Cute','Meet Cute',3,false),
 ('rom-com',2,'silver','Grand Gesture','Grand Gesture',12,false),
 ('rom-com',3,'gold','Happily Ever After','Happily Ever After',50,false),
 ('action-comedy',1,'bronze','Punch Line','Punch Line',3,false),
 ('action-comedy',2,'silver','Stunt Double','Stunt Double',15,false),
 ('action-comedy',3,'gold','Laughing Danger','Laughing Danger',60,false),
 ('space-scare',1,'bronze','Strange Signal','Strange Signal',3,false),
 ('space-scare',2,'silver','Airlock','Airlock',8,false),
 ('space-scare',3,'gold','Last Survivor','Last Survivor',25,false),
 ('funny-frights',1,'bronze','Nervous Laugh','Nervous Laugh',3,false),
 ('funny-frights',2,'silver','Gallows Humor','Gallows Humor',8,false),
 ('funny-frights',3,'gold','Dead Funny','Dead Funny',20,false),
 ('noir-files',1,'bronze','Cold Trail','Cold Trail',3,false),
 ('noir-files',2,'silver','Case Closed','Case Closed',10,false),
 ('noir-files',3,'gold','Private Eye','Private Eye',40,false),
 ('future-fights',1,'bronze','Jet Pack','Jet Pack',3,false),
 ('future-fights',2,'silver','Laser Show','Laser Show',15,false),
 ('future-fights',3,'gold','Orbital Strike','Orbital Strike',65,false),
 ('adventure-magic',1,'bronze','Secret Door','Secret Door',3,false),
 ('adventure-magic',2,'silver','Enchanted Map','Enchanted Map',12,false),
 ('adventure-magic',3,'gold','Realm Keeper','Realm Keeper',50,false),
 ('history-lessons',1,'bronze','Footnote','Footnote',3,false),
 ('history-lessons',2,'silver','First Edition','First Edition',12,false),
 ('history-lessons',3,'gold','Time Witness','Time Witness',45,false),
 ('animated-comedy',1,'bronze','Sight Gag','Sight Gag',3,false),
 ('animated-comedy',2,'silver','Funny Pages','Funny Pages',15,false),
 ('animated-comedy',3,'gold','Toon Tycoon','Toon Tycoon',60,false),
 ('hard-boiled',1,'bronze','Inside Job','Inside Job',3,false),
 ('hard-boiled',2,'silver','Clean Getaway','Clean Getaway',15,false),
 ('hard-boiled',3,'gold','Criminal Record','Criminal Record',65,false),
 ('original-ja',1,'bronze','Local Train','Local Train',3,false),
 ('original-ja',2,'silver','Express Pass','Express Pass',15,false),
 ('original-ja',3,'gold','Last Stop Tokyo','Last Stop Tokyo',65,false),
 ('original-ko',1,'bronze','Seoul Lights','Seoul Lights',3,false),
 ('original-ko',2,'silver','Midnight in Seoul','Midnight in Seoul',12,false),
 ('original-ko',3,'gold','Han River Nights','Han River Nights',40,false),
 ('original-es',1,'bronze','Primera Fila','Primera Fila',3,false),
 ('original-es',2,'silver','Otra Toma','Otra Toma',12,false),
 ('original-es',3,'gold','Gran Estreno','Gran Estreno',45,false),
 ('original-fr',1,'bronze','Café Ticket','Café Ticket',3,false),
 ('original-fr',2,'silver','À la Carte','À la Carte',12,false),
 ('original-fr',3,'gold','Palme Collector','Palme Collector',50,false),
 ('original-it',1,'bronze','Piazza Seat','Piazza Seat',3,false),
 ('original-it',2,'silver','Roman Holiday','Roman Holiday',8,false),
 ('original-it',3,'gold','La Dolce Vita','La Dolce Vita',25,false),
 ('original-de',1,'bronze','Kino Kid','Kino Kid',3,false),
 ('original-de',2,'silver','Lichtspiel','Lichtspiel',8,false),
 ('original-de',3,'gold','Filmfest','Filmfest',25,false),
 ('original-hi',1,'bronze','Interval','Interval',3,false),
 ('original-hi',2,'silver','House Full','House Full',8,false),
 ('original-hi',3,'gold','First Day First Show','First Day First Show',25,false),
 ('original-zh',1,'bronze','Lantern Light','Lantern Light',3,false),
 ('original-zh',2,'silver','Festival Night','Festival Night',12,false),
 ('original-zh',3,'gold','Moonlit Marquee','Moonlit Marquee',45,false),
 ('original-pt',1,'bronze','Primeira Cena','Primeira Cena',3,false),
 ('original-pt',2,'silver','Tela Grande','Tela Grande',8,false),
 ('original-pt',3,'gold','Sessão Especial','Sessão Especial',22,false),
 ('original-sv',1,'bronze','First Snow','First Snow',3,false),
 ('original-sv',2,'silver','Northern Lights','Northern Lights',6,false),
 ('original-sv',3,'gold','Midnight Sun','Midnight Sun',15,false),
 ('tv-detective',1,'bronze','Police Scanner','Police Scanner',3,false),
 ('tv-detective',2,'silver','Night Shift','Night Shift',12,false),
 ('tv-detective',3,'gold','Chief Inspector','Chief Inspector',35,false),
 ('tv-mystery',1,'bronze','Locked Room','Locked Room',3,false),
 ('tv-mystery',2,'silver','Hidden Passage','Hidden Passage',10,false),
 ('tv-mystery',3,'gold','Skeleton Key','Skeleton Key',30,false),
 ('tv-comedy',1,'bronze','Cold Open','Cold Open',3,false),
 ('tv-comedy',2,'silver','Laugh Track','Laugh Track',15,false),
 ('tv-comedy',3,'gold','Syndicated','Syndicated',45,false),
 ('tv-action',1,'bronze','Fast Start','Fast Start',3,false),
 ('tv-action',2,'silver','Full Throttle','Full Throttle',10,false),
 ('tv-action',3,'gold','Edge of the Seat','Edge of the Seat',35,false),
 ('tv-fantasy',1,'bronze','Signal Found','Signal Found',3,false),
 ('tv-fantasy',2,'silver','Portal Pass','Portal Pass',12,false),
 ('tv-fantasy',3,'gold','Parallel Worlds','Parallel Worlds',40,false),
 ('tv-drama',1,'bronze','Plot Twist','Plot Twist',5,false),
 ('tv-drama',2,'silver','Cliffhanger','Cliffhanger',20,false),
 ('tv-drama',3,'gold','Showrunner','Showrunner',85,false),
 ('tv-throwback',1,'bronze','Rerun','Rerun',3,false),
 ('tv-throwback',2,'silver','Cable Box','Cable Box',12,false),
 ('tv-throwback',3,'gold','Channel Guide','Channel Guide',45,false),
 ('pilot-season',1,'bronze','Pilot Light','Pilot Light',5,false),
 ('pilot-season',2,'silver','Picked Up','Picked Up',25,false),
 ('pilot-season',3,'gold','Full Slate','Full Slate',100,false),
 ('long-haul',1,'bronze','Old Friends','Old Friends',3,false),
 ('long-haul',2,'silver','The Long Run','The Long Run',6,false),
 ('long-haul',3,'gold','Still Tuning In','Still Tuning In',15,false),
 ('series-variety',1,'bronze','Channel Surfing','Channel Surfing',5,false),
 ('series-variety',2,'silver','Prime Time','Prime Time',30,false),
 ('series-variety',3,'gold','Network Chief','Network Chief',150,false),
 ('long-features',1,'bronze','Extra Reel','Extra Reel',3,false),
 ('long-features',2,'silver','Stretch Break','Stretch Break',10,false),
 ('long-features',3,'gold','Intermission','Intermission',35,false),
 ('period-action',1,'bronze','Chain Mail','Chain Mail',3,false),
 ('period-action',2,'silver','Battle Cry','Battle Cry',8,false),
 ('period-action',3,'gold','Victory Parade','Victory Parade',20,false),
 ('feature-length',1,'bronze','In and Out','In and Out',3,false),
 ('feature-length',2,'silver','Tight Edit','Tight Edit',10,false),
 ('feature-length',3,'gold','Just in Time','Just in Time',30,false),
 ('foreign-film',1,'bronze','Departure Gate','Departure Gate',5,false),
 ('foreign-film',2,'silver','Frequent Flyer','Frequent Flyer',25,false),
 ('foreign-film',3,'gold','Around the World','Around the World',125,false),
 ('animation-japan',1,'bronze','Cel Collector','Cel Collector',3,false),
 ('animation-japan',2,'silver','Ink and Light','Ink and Light',10,false),
 ('animation-japan',3,'gold','Sakuga Star','Sakuga Star',30,false),
 ('thrills-abroad',1,'bronze','Lost in Transit','Lost in Transit',3,false),
 ('thrills-abroad',2,'silver','Border Crossing','Border Crossing',12,false),
 ('thrills-abroad',3,'gold','International Intrigue','International Intrigue',40,false),
 ('romantic-drama',1,'bronze','Love Letter','Love Letter',3,false),
 ('romantic-drama',2,'silver','Missed Connection','Missed Connection',12,false),
 ('romantic-drama',3,'gold','Hopeless Romantic','Hopeless Romantic',50,false),
 ('pre-2000-horror',1,'bronze','Night Light','Night Light',3,false),
 ('pre-2000-horror',2,'silver','VHS Frights','VHS Frights',8,false),
 ('pre-2000-horror',3,'gold','Creature Feature','Creature Feature',30,false),
 ('classic-sci-fi',1,'bronze','Retro Rocket','Retro Rocket',3,false),
 ('classic-sci-fi',2,'silver','Analog Future','Analog Future',10,false),
 ('classic-sci-fi',3,'gold','Yesterday’s Tomorrow','Yesterday’s Tomorrow',35,false),
 ('triple-genre',1,'bronze','Mixed Bag','Mixed Bag',5,false),
 ('triple-genre',2,'silver','Plot Thickener','Plot Thickener',25,false),
 ('triple-genre',3,'gold','Genre Blender','Genre Blender',100,false);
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
 'triple-genre', count(*) filter(where kind='movie' and cardinality(g)>=4)) from w
$function$;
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
      select case when count(*) filter(where m.kind='movie')>=case p_threshold when 1 then 5 when 10 then 45 when 25 then 120 when 3 then 5 when 12 then 45 else 250 end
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
      select t.award_key, t.tier_key, t.tier_label, t.display_name, t.threshold, t.social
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
      v_metric:=coalesce((counts_v2->>v_award)::bigint,_award_metric(p_user,v_award,v_tier.threshold));

      -- Thresholds ascend, and every metric is monotone in its own cap, so a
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
            'tier_label', v_top.tier_label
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
          'tier_label', v_top.tier_label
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
    select u.award_key, u.tier_key, t.threshold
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
    if v_tier.award_key=any(array['reels-1940','reels-1950','reels-1960','reels-2000','reels-2010','reels-2020','before-sound','prewar-reels','deep-year','decade-depth','rom-com','action-comedy','space-scare','funny-frights','noir-files','future-fights','adventure-magic','history-lessons','animated-comedy','hard-boiled','original-ja','original-ko','original-es','original-fr','original-it','original-de','original-hi','original-zh','original-pt','original-sv','tv-detective','tv-mystery','tv-comedy','tv-action','tv-fantasy','tv-drama','tv-throwback','pilot-season','long-haul','series-variety','long-features','period-action','feature-length','foreign-film','animation-japan','thrills-abroad','romantic-drama','pre-2000-horror','classic-sci-fi','triple-genre']) then
      snapshot_counts:=coalesce(snapshot_counts,_award_counts_v2(p_user));
      continue when (snapshot_counts->>v_tier.award_key)::int >= v_tier.threshold;
    else
      continue when _award_metric(p_user, v_tier.award_key, v_tier.threshold) >= v_tier.threshold;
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
commit;
