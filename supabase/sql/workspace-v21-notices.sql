-- FinGence workspace v21: notifications on a person's own device. Requires workspace-v20-inbox.sql.
--   - fin_devices: a browser or phone on which someone turned notifications on. The address and the two keys come from the browser: a message
--     to it can be written only with FinGence's own signing key, and only that device can read it.
--   - fin_mornings.told_at: when what a morning found went out, so it goes out once.
-- A device belongs to the sign-in it was turned on with. When that sign-in is ended (signing out, a changed password, an Admin), nothing is sent
-- there any more; one that merely ran out, as every sign-in does within a day, changes nothing for 30 days. Then nobody uses FinGence there.
-- The daily call deletes both kinds.
-- One new table, one new column and six functions the app calls. Nothing that exists is replaced and no existing row changes. A backup leaves the devices
-- out, like sign-ins: after a restore each person turns notifications on again.
-- Apply it before the code. The code from before it keeps working with it. RLS is forced with no policies; the functions are SECURITY DEFINER and
-- for the service role only. Written to be re-runnable, so an existing local store (scripts/dev-store.mjs) picks it up.

alter table fingence_workspace.fin_mornings add column if not exists told_at timestamptz;

create table if not exists fingence_workspace.fin_devices (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references fingence_workspace.organizations(id),
    member_id uuid not null references fingence_workspace.members(id) on delete cascade,
    session_id uuid not null references fingence_workspace.sessions(id) on delete cascade,
    endpoint text not null unique check (endpoint like 'https://%' and length(endpoint) <= 1000),
    p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{87}$'),
    auth text not null check (auth ~ '^[A-Za-z0-9_-]{22}$'),
    created_at timestamptz not null default now(),
    -- The last time its owner asked for a test, so a button cannot send without end.
    tested_at timestamptz
);
create index if not exists fin_devices_member on fingence_workspace.fin_devices (member_id, created_at);
alter table fingence_workspace.fin_devices enable row level security;
alter table fingence_workspace.fin_devices force row level security;
revoke all on fingence_workspace.fin_devices from public, anon, authenticated;

-- Whether this device is on for this person, and on how many others they turned notifications on.
create or replace function fingence_workspace.device_of(p_member uuid, p_endpoint text) returns jsonb
language sql stable security definer set search_path = '' as $$
    select jsonb_build_object('on', coalesce(bool_or(d.endpoint = p_endpoint), false), 'others', count(*) filter (where d.endpoint is distinct from p_endpoint))
    from fingence_workspace.fin_devices d join fingence_workspace.sessions s on s.id = d.session_id where d.member_id = p_member and s.ended_at is null
$$;
revoke all on function fingence_workspace.device_of(uuid, text) from public, anon, authenticated;

-- Turns this device on for whoever is signed in on it. It had another owner when someone else used the same browser: the newest one counts.
create or replace function public.fingence_workspace_device_on(p_token_hash text, p_endpoint text, p_p256dh text, p_auth text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record;
begin
    select * into a from fingence_workspace.actor(p_token_hash);
    if not found then return jsonb_build_object('error', 'FORBIDDEN'); end if;
    if p_endpoint is null or p_endpoint not like 'https://%' or length(p_endpoint) > 1000 or p_p256dh is null or p_p256dh !~ '^[A-Za-z0-9_-]{87}$' or p_auth is null or p_auth !~ '^[A-Za-z0-9_-]{22}$' then return jsonb_build_object('error', 'INVALID_INPUT'); end if;
    insert into fingence_workspace.fin_devices (organization_id, member_id, session_id, endpoint, p256dh, auth) values (a.organization_id, a.member_id, a.session_id, p_endpoint, p_p256dh, p_auth)
    on conflict (endpoint) do update set organization_id = excluded.organization_id, member_id = excluded.member_id, session_id = excluded.session_id, p256dh = excluded.p256dh, auth = excluded.auth, created_at = now();
    -- Ten devices are plenty for one person; beyond that the oldest go.
    delete from fingence_workspace.fin_devices d where d.member_id = a.member_id and d.id not in (select x.id from fingence_workspace.fin_devices x where x.member_id = a.member_id order by x.created_at desc, x.id limit 10);
    return fingence_workspace.device_of(a.member_id, p_endpoint);
end $$;

-- What this device is, asked once by every fresh page. A device that is theirs moves along to the sign-in of today.
create or replace function public.fingence_workspace_device_here(p_token_hash text, p_endpoint text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record;
begin
    select * into a from fingence_workspace.actor(p_token_hash);
    if not found then return jsonb_build_object('error', 'FORBIDDEN'); end if;
    update fingence_workspace.fin_devices d set session_id = a.session_id where d.endpoint = p_endpoint and d.member_id = a.member_id and d.session_id <> a.session_id
        and exists (select 1 from fingence_workspace.sessions s where s.id = d.session_id and s.ended_at is null);
    return fingence_workspace.device_of(a.member_id, p_endpoint);
end $$;

-- Off means gone: the row is deleted. Only its owner's.
create or replace function public.fingence_workspace_device_off(p_token_hash text, p_endpoint text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record;
begin
    select * into a from fingence_workspace.actor(p_token_hash);
    if not found then return jsonb_build_object('error', 'FORBIDDEN'); end if;
    delete from fingence_workspace.fin_devices d where d.endpoint = p_endpoint and d.member_id = a.member_id;
    return fingence_workspace.device_of(a.member_id, p_endpoint);
end $$;

-- A test goes to the device that asks for it and nowhere else, at most once in ten seconds.
create or replace function public.fingence_workspace_device_test(p_token_hash text, p_endpoint text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record; d fingence_workspace.fin_devices;
begin
    select * into a from fingence_workspace.actor(p_token_hash);
    if not found then return jsonb_build_object('error', 'FORBIDDEN'); end if;
    select * into d from fingence_workspace.fin_devices x where x.endpoint = p_endpoint and x.member_id = a.member_id for update;
    if not found then return jsonb_build_object('error', 'NOT_FOUND'); end if;
    if d.tested_at > now() - interval '10 seconds' then return jsonb_build_object('error', 'TOO_SOON'); end if;
    update fingence_workspace.fin_devices x set tested_at = now() where x.id = d.id;
    return jsonb_build_object('id', d.id, 'endpoint', d.endpoint, 'p256dh', d.p256dh, 'auth', d.auth);
end $$;

-- Devices whose browser or phone gave the address up. The push service says so, and then nothing can reach them.
create or replace function public.fingence_workspace_devices_gone(p_ids jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
    delete from fingence_workspace.fin_devices d where d.id::text in (select jsonb_array_elements_text(p_ids));
    get diagnostics n = row_count;
    return jsonb_build_object('gone', n);
end $$;

-- Whom to tell this morning, and how many things wait. It takes what it returns: a morning goes out once, also when two calls come together.
-- Counted are the things of the last days that never went out, that are still open and that nobody put away. Whoever asked Fin to look has seen
-- them. A team that paused Fin, or turned its inbox off, is told nothing, and what it found stays untold.
create or replace function public.fingence_workspace_notices_due() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare taken uuid[];
begin
    delete from fingence_workspace.fin_devices v using fingence_workspace.sessions s where s.id = v.session_id and (s.ended_at is not null or s.expires_at < now() - interval '30 days');
    with told as (update fingence_workspace.fin_mornings d set told_at = now()
        where d.told_at is null and d.status = 'FOUND' and d.finished_at > now() - interval '4 days' and fingence_workspace.fin_refused(d.organization_id) is null
            and exists (select 1 from fingence_workspace.inboxes i where i.organization_id = d.organization_id and i.stopped_at is null)
        returning d.id)
    select coalesce(array_agg(id), '{}') into taken from told;
    return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'endpoint', x.endpoint, 'p256dh', x.p256dh, 'auth', x.auth, 'count', x.things) order by x.id) from (
        select v.id, v.endpoint, v.p256dh, v.auth, count(*) as things
        from fingence_workspace.fin_devices v
            join fingence_workspace.members m on m.id = v.member_id and m.active and m.organization_id = v.organization_id
            join fingence_workspace.sessions s on s.id = v.session_id and s.ended_at is null
            join fingence_workspace.fin_mornings d on d.organization_id = v.organization_id and d.id = any (taken) and d.member_id is distinct from v.member_id
            join fingence_workspace.fin_things t on t.morning_id = d.id and t.settled_on is null and t.not_useful_at is null
        group by v.id) x), '[]');
end $$;

do $$ declare f text; begin
    foreach f in array array['fingence_workspace_device_on(text, text, text, text)', 'fingence_workspace_device_here(text, text)', 'fingence_workspace_device_off(text, text)', 'fingence_workspace_device_test(text, text)',
        'fingence_workspace_devices_gone(jsonb)', 'fingence_workspace_notices_due()'] loop
        execute format('revoke execute on function public.%s from public, anon, authenticated', f);
        execute format('grant execute on function public.%s to service_role', f);
    end loop;
end $$;
