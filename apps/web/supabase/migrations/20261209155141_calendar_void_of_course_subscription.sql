begin;
alter table public.calendar_subscriptions
  drop constraint calendar_subscriptions_include_check,
  add constraint calendar_subscriptions_include_check check (
    cardinality(include) between 1 and 9
    and include <@ array['lunations','void-moons','moon-signs','seasons','ingresses','retrogrades','key','weekly','aspects']::text[]
  );
commit;
