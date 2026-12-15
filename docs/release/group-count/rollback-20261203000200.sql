-- Rollback for 20261203000200_a_group_that_counts_what_it_shows.sql.
-- Drops the recount triggers and function. Counts the migration repaired are correct and
-- stay as they are; a group emptied and deleted by it is not restored (it showed nothing).
begin;
drop trigger if exists feed_events_group_member_gone on feed_events;
drop trigger if exists feed_ranking_titles_group_member_gone on feed_ranking_titles;
drop trigger if exists feed_watchlist_titles_group_member_gone on feed_watchlist_titles;
drop function if exists _group_member_gone();
drop function if exists _group_recount(uuid);
commit;
