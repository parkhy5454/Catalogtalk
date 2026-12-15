-- v50: plan storage and page limits.
-- Storage is counted per owner (personal) or per team (team members).
-- Limits: free 300MB/30쪽, starter 3GB/100쪽, pro 20GB/300쪽, team 100GB/300쪽.
-- Catalog-count limits are unchanged (free 3, starter 20, pro/team unlimited, team total 200).

alter table flipbooks add column if not exists storage_bytes bigint not null default 0;

create or replace function plan_storage_limit(p_plan text) returns bigint
language sql immutable as $$
  select case p_plan
    when 'free' then 314572800::bigint        -- 300MB
    when 'starter' then 3221225472::bigint    -- 3GB
    when 'pro' then 21474836480::bigint       -- 20GB
    when 'team' then 107374182400::bigint     -- 100GB
    else 314572800::bigint
  end
$$;

create or replace function plan_max_pages(p_plan text) returns int
language sql immutable as $$
  select case p_plan
    when 'free' then 30
    when 'starter' then 100
    when 'pro' then 300
    when 'team' then 300
    else 30
  end
$$;

create or replace function enforce_flipbook_limit()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_plan text;
  v_bonus int;
  v_limit int;
  v_count int;
  v_team uuid;
  v_used bigint;
  v_storage bigint;
begin
  select m.team_id into v_team from team_members m where m.user_id = new.user_id;
  if v_team is not null then
    select count(*) into v_count from flipbooks where team_id = v_team;
    if v_count >= 200 then
      raise exception 'PLAN_LIMIT: 팀 자료는 팀 전체 %개까지 만들 수 있어요', 200
        using errcode = 'P0001';
    end if;
    v_plan := 'team';
    v_storage := plan_storage_limit('team');
    select coalesce(sum(storage_bytes), 0) into v_used from flipbooks where team_id = v_team;
    new.team_id := v_team;
  else
    select coalesce(c.plan, 'free'), coalesce(c.bonus_flipbooks, 0)
      into v_plan, v_bonus
      from customers c where c.user_id = new.user_id;
    v_plan := coalesce(v_plan, 'free');
    v_limit := case v_plan
      when 'free' then 3 + v_bonus
      when 'starter' then 20 + v_bonus
      else null
    end;
    if v_limit is not null then
      select count(*) into v_count from flipbooks where user_id = new.user_id;
      if v_count >= v_limit then
        raise exception 'PLAN_LIMIT: 현재 요금제에서는 플립북을 %개까지 만들 수 있어요', v_limit
          using errcode = 'P0001';
      end if;
    end if;
    v_storage := plan_storage_limit(v_plan);
    select coalesce(sum(storage_bytes), 0) into v_used from flipbooks where user_id = new.user_id and team_id is null;
  end if;

  if new.page_count > plan_max_pages(v_plan) then
    raise exception 'PLAN_LIMIT: 현재 요금제에서는 카탈로그를 %쪽까지 올릴 수 있어요. 나누어 올려 주세요', plan_max_pages(v_plan)
      using errcode = 'P0001';
  end if;
  if v_used + coalesce(new.storage_bytes, 0) > v_storage then
    raise exception 'PLAN_LIMIT: 저장 용량(%)을 모두 사용했어요. 오래된 카탈로그를 삭제하거나 요금제를 올려 주세요',
      pg_size_pretty(v_storage) using errcode = 'P0001';
  end if;
  return new;
end;
$$;
