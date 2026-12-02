-- Opsy (anciennement Carnet DevOps) — schéma initial
-- Pas de connexion (choix de l'utilisateur) : le rôle anon a tous les droits.

create table public.domaines (
  id uuid primary key default gen_random_uuid(),
  nom text not null,
  position int not null default 0,
  created_at timestamptz not null default now()
);

create table public.sujets (
  id uuid primary key default gen_random_uuid(),
  domaine_id uuid not null references public.domaines(id) on delete cascade,
  titre text not null,
  position int not null default 0,
  etapes jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index sujets_domaine_id_idx on public.sujets (domaine_id);

create function public.set_updated_at() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger sujets_set_updated_at
  before update on public.sujets
  for each row execute function public.set_updated_at();

alter table public.domaines enable row level security;
alter table public.sujets enable row level security;

create policy "anon tout sur domaines" on public.domaines
  for all to anon using (true) with check (true);
create policy "anon tout sur sujets" on public.sujets
  for all to anon using (true) with check (true);

grant select, insert, update, delete on public.domaines, public.sujets to anon;
