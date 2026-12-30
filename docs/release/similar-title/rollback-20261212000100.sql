-- Rollback for 20261212000100 (title-page Similar, #398).
--
-- Order: revert the OTA, then the adapter, then run this. Safe out of order too (IQA round 1,
-- 2026-12-19):
--   - a client still calling `similar-title` against an adapter without the action gets
--     BG400 and reads `similar`;
--   - an adapter that still has the action, against this rolled-back database, has its
--     `similar_title` claim refused by `media_cache_known_facet` (SQLSTATE 23514). It
--     answers BG400 too (`UnknownFacet` in store.ts), so the client reads `similar` rather
--     than showing an error. Before that fix it answered BG500 and emptied the tab for every
--     reader who had not yet received the reverted OTA.
--   - if this runs between such an adapter's claim and its write, the write is refused the
--     same way and answered the same way (IQA round 2: `putFacet` maps it too, and
--     tmdb-adapter/index.test.ts pins both through the real handler).
-- Re-runnable: a second run deletes nothing and leaves the same constraint.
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
