-- Rollback for 20261212000100 (title-page Similar, #398).
--
-- Run only after the client and adapter that read or write `similar_title` are gone, or
-- with the switch off and the OTA reverted. A client still calling `similar-title` against
-- an adapter without it gets BG400 and falls back to `similar`.
--
-- `similar` (For You) is never touched.

begin;

lock table media_cache in share row exclusive mode;

delete from media_cache where facet = 'similar_title';

alter table media_cache drop constraint media_cache_known_facet;
alter table media_cache
  add constraint media_cache_known_facet
  check (facet in ('credits', 'keywords', 'providers', 'similar', 'videos'));

update app_config
   set value = value - 'similar_title'
 where key = 'tmdb.cache_ttl_hours';

delete from app_config where key = 'similar.title_blend';

commit;
