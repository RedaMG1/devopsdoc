-- Icônes (emoji facultatif) des domaines et des sujets, et suivis d'un sujet.
-- Un suivi est une copie « à cocher » d'un sujet : coches = { "<clé>": true }.
--   clé d'étape : index séparés par des points ("0", "0.1")
--   clé de tâche de checklist : "<étape>:<bloc>:<tâche>" ("0.1:2:3")

alter table public.domaines add column icone text;
alter table public.sujets add column icone text;

create table public.suivis (
  id uuid primary key default gen_random_uuid(),
  sujet_id uuid not null references public.sujets(id) on delete cascade,
  nom text not null,
  coches jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index suivis_sujet_id_idx on public.suivis (sujet_id);

create trigger suivis_set_updated_at
  before update on public.suivis
  for each row execute function public.set_updated_at();

alter table public.suivis enable row level security;

create policy "anon tout sur suivis" on public.suivis
  for all to anon using (true) with check (true);

grant select, insert, update, delete on public.suivis to anon;
