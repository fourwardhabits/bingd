-- ===========================================================================
-- A cover the profile owner chose (§65.2 #04, private candidate; PROPOSED, not applied)
--
-- The profile header draws a backdrop behind the identity block. Until now there was no
-- field for it: staging metadata shows none. This adds one, and nothing else.
--
-- Shape, and why each part is the way it is:
--
--   1. **Nullable, no default.** Null is "automatic", which is what every existing account
--      is. An older client never selects the column and is unaffected; a newer client
--      reading an older database gets an error from the select and falls back to automatic
--      (see `use-profile-cover.ts`).
--   2. **A catalogue reference, not a URL.** The art is the provider's, served from its
--      CDN, never rehosted (media_items.poster_path). `on delete set null` so a catalogue
--      cleanup can never strand a profile.
--   3. **Owner-only write, through one function.** `profiles` has no update policy; every
--      write is a security-definer RPC that writes the caller's own row. This follows
--      `set_avatar` (20260815030000) exactly.
--   4. **Read exactly where the bio and links are read.** Added to `public_profiles`, the
--      `security_invoker` view `profiles_read` gates, so a private account a viewer may
--      not read does not come back at all. **Not** added to `profile_identity`: that is
--      the locked shell for an account the viewer may not read, and a cover is profile
--      content (the reasoning 20260921000100 records for the links).
--   5. **An automatic cover never reads watch history.** Nothing here computes one. The
--      client derives "automatic" only from the Top ranked titles the viewer can already
--      read on that profile, or draws a neutral backdrop.
--
-- `create or replace view` rather than drop and recreate: appending a column at the end
-- is allowed, keeps every dependant and keeps the grants and revokes exactly as they are.
-- The authenticated grant is still restated, as 20260817001200 asks of anything touching
-- this view; anon's is deliberately not (see below).
-- ===========================================================================

alter table profiles
  add column if not exists cover_media_item_id uuid
    references media_items(id) on delete set null;

-- Column privileges, because profiles is read column by column since 20261024000400:
-- `public_profiles` is security_invoker, so a signed-in reader needs select on the new
-- column itself or the whole view read is refused. Authenticated only, like every other
-- profile column; anon reaches profiles through public_profile_card and nothing else.
grant select (cover_media_item_id) on profiles to authenticated;

comment on column profiles.cover_media_item_id is
  'The film or series the owner chose as their profile cover, or null for automatic. Written only by set_profile_cover. Published through public_profiles, never through profile_identity.';

create or replace view public_profiles with (security_invoker = true) as
select id, username, display_name, bio, avatar_path, visibility, created_at,
       link_instagram, link_tiktok, link_youtube, link_x, link_website,
       cover_media_item_id
  from profiles
 where status = 'active';

-- The grant is restated for authenticated only. **Not anon**: 20261024000400 took the
-- view away from the anon key (anon reaches a person only through public_profile_card),
-- and `create or replace` keeps that revoke. Restating `to anon` here would undo it —
-- anon-surface.test.mjs is the guard.
grant select on public_profiles to authenticated;

comment on view public_profiles is
  'Every profile a caller may see -- bio, the five optional links and the chosen cover included -- resolved through can_view_profile as a security_invoker view. Read by the public profile route and by user search. cover_media_item_id appended by 20261226000100 with create or replace, which keeps dependants, grants and the anon revoke of 20261024000400; only the authenticated grant is restated. The links and the cover are deliberately NOT on profile_identity, which is what a viewer who may not read the account gets.';

create or replace function set_profile_cover(p_media_item_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
begin
  perform assert_can_write();

  if not exists (select 1 from profiles where id = v_user) then
    raise exception 'no profile to set a cover on' using errcode = '42704';
  end if;

  -- Null resets to automatic.
  if p_media_item_id is null then
    update profiles set cover_media_item_id = null where id = v_user;
    return null;
  end if;

  -- A film or a series, with art to draw. A season is chosen through its show.
  if not exists (
    select 1
      from media_items
     where id = p_media_item_id
       and kind in ('movie', 'series')
       and (backdrop_path is not null or poster_path is not null)
  ) then
    raise exception 'a cover must be a film or series with artwork' using errcode = '22023';
  end if;

  update profiles set cover_media_item_id = p_media_item_id where id = v_user;
  return p_media_item_id;
end;
$$;

comment on function set_profile_cover(uuid) is
  'Sets the caller''s own profile cover to a film or series that has artwork, or clears it (automatic) when passed null. Raises 42704 when the caller has no profile, 22023 for anything that is not a film or series with artwork.';

revoke execute on function set_profile_cover(uuid) from public, anon, authenticated;
grant  execute on function set_profile_cover(uuid) to authenticated;
