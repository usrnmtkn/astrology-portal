begin;
alter table public.calendar_subscriptions
  add column latitude double precision,
  add column longitude double precision,
  add column location_label text,
  drop constraint calendar_subscriptions_include_check,
  add constraint calendar_subscriptions_include_check check (
    cardinality(include) between 1 and 10
    and include <@ array['lunations','void-moons','daily-guidance','moon-signs','seasons','ingresses','retrogrades','key','weekly','aspects']::text[]
  ),
  add constraint calendar_subscriptions_planning_location_check check (
    case when 'daily-guidance' = any(include) then
      latitude is not null and latitude between -90 and 90
      and longitude is not null and longitude between -180 and 180
      and location_label is not null and char_length(btrim(location_label)) between 1 and 200
    else latitude is null and longitude is null and location_label is null
    end
  );
commit;
