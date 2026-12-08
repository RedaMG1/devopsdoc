-- Sous-sujets : un sujet peut être rangé sous un autre sujet du même domaine.
-- parent_id null = sujet à la racine du domaine.
-- Supprimer un sujet ne supprime pas ses sous-sujets : l'appli les remonte d'abord d'un niveau
-- (et, par sécurité, la base les remet à la racine si le parent disparaît quand même).

alter table public.sujets
  add column parent_id uuid references public.sujets(id) on delete set null,
  add constraint sujets_parent_pas_soi_meme check (parent_id is null or parent_id <> id);

create index sujets_parent_id_idx on public.sujets (parent_id);
