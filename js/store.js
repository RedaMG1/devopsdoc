// Accès aux données (Supabase) avec cache local de secours.
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { SUPABASE_URL, SUPABASE_KEY } from "./config.js";

const CACHE_KEY = "carnet-devops-cache";
const db = createClient(SUPABASE_URL, SUPABASE_KEY);

function readCache() {
  try {
    const c = JSON.parse(localStorage.getItem(CACHE_KEY));
    if (c && Array.isArray(c.domaines) && Array.isArray(c.sujets)) return c;
  } catch {}
  return null;
}

function writeCache(domaines, sujets) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ domaines, sujets }));
  } catch {}
}

function fail(message, error) {
  console.error(message, error);
  return new Error(message);
}

export async function loadAll() {
  try {
    const [d, s] = await Promise.all([
      db.from("domaines").select("*").order("position"),
      db.from("sujets").select("*").order("position"),
    ]);
    if (d.error) throw d.error;
    if (s.error) throw s.error;
    writeCache(d.data, s.data);
    return { domaines: d.data, sujets: s.data, fromCache: false };
  } catch (e) {
    const cache = readCache();
    if (cache) return { ...cache, fromCache: true };
    throw fail("Impossible de charger les données : connexion indisponible et aucun cache local.", e);
  }
}

export async function createDomaine(nom, position = 0) {
  const { data, error } = await db.from("domaines").insert({ nom, position }).select().single();
  if (error) throw fail("Impossible de créer le domaine.", error);
  return data;
}

export async function renameDomaine(id, nom) {
  const { error } = await db.from("domaines").update({ nom }).eq("id", id);
  if (error) throw fail("Impossible de renommer le domaine.", error);
}

export async function deleteDomaine(id) {
  const { error } = await db.from("domaines").delete().eq("id", id);
  if (error) throw fail("Impossible de supprimer le domaine.", error);
}

export async function createSujet(domaineId, titre, position = 0) {
  const { data, error } = await db
    .from("sujets")
    .insert({ domaine_id: domaineId, titre, position, etapes: [] })
    .select()
    .single();
  if (error) throw fail("Impossible de créer le sujet.", error);
  return data;
}

export async function saveSujet(sujet) {
  const { data, error } = await db
    .from("sujets")
    .update({ titre: sujet.titre, etapes: sujet.etapes, updated_at: new Date().toISOString() })
    .eq("id", sujet.id)
    .select()
    .single();
  if (error) throw fail("Impossible d'enregistrer le sujet.", error);
  return data;
}

export async function deleteSujet(id) {
  const { error } = await db.from("sujets").delete().eq("id", id);
  if (error) throw fail("Impossible de supprimer le sujet.", error);
}
