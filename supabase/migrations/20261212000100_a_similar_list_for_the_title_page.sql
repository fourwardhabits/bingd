-- A Similar list for the title page (GitHub #398).
--
-- Additive. Three changes:
--   1. `media_cache` accepts one more facet, `similar_title`. Only the tmdb-adapter's
--      `similar-title` action writes it, and only the title page's Similar tab reads it.
--      `similar` (For You's and group picks' candidate source) is unchanged and still
--      written only by `handleSimilar`, in TMDB's order.
--   2. Its TTL is 168 hours, the same as `similar`, merged into `tmdb.cache_ttl_hours`.
--   3. The switch: `app_config` `similar.title_blend` = `{"enabled": false}`. While it is
--      off, the adapter writes `similar_title` as a copy of `similar`, so the page shows
--      exactly what it shows today. Turning it on is a config change, not a deploy (see
--      docs/release/similar-title/README.md).
--
-- Deployment order: this migration, then the adapter, then the OTA. An adapter that
-- writes `similar_title` before this constraint allows it fails the write. A client that
-- calls `similar-title` before the adapter has it gets BG400 and falls back to `similar`.
--
-- Rollback: docs/release/similar-title/rollback-20261212000100.sql.

lock table media_cache in share row exclusive mode;

alter table media_cache drop constraint media_cache_known_facet;

alter table media_cache
  add constraint media_cache_known_facet
  check (facet in ('credits', 'keywords', 'providers', 'similar', 'videos', 'similar_title'));

update app_config
   set value = value || '{"similar_title": 168}'::jsonb
 where key = 'tmdb.cache_ttl_hours';

insert into app_config (key, value)
values ('similar.title_blend', '{"enabled": false}'::jsonb)
on conflict (key) do nothing;
