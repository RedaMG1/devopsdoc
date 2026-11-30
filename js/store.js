// Accès aux données (Supabase) avec cache local de secours.
import { SUPABASE_URL, SUPABASE_KEY } from "./config.js";

const CACHE_KEY = "carnet-devops-cache";
export const SUPABASE_JS_URL = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm";

let clientPromise = null;
/** Charge supabase-js à la demande (un échec n'empêche pas le démarrage de l'appli). */
function getClient() {
  clientPromise ??= import(SUPABASE_JS_URL)
    .then(({ createClient }) => createClient(SUPABASE_URL, SUPABASE_KEY))
    .catch((e) => { clientPromise = null; throw e; });
  return clientPromise;
}

async function db() {
  try {
    return await getClient();
  } catch (e) {
    throw fail("Impossible de charger la bibliothèque de données (connexion indisponible ?).", e);
  }
}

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

/** Met à jour le cache local (à appeler après chaque modification réussie). */
export function saveCache(domaines, sujets) {
  writeCache(domaines, sujets);
}

function fail(message, error) {
  console.error(message, error);
  return new Error(message);
}

const DELAI_MS = 4000;

/** Rejette si la promesse ne se résout pas dans le délai imparti. */
function avecDelai(promise, ms) {
  let timer;
  const limite = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error("délai dépassé"), { reseau: true })), ms);
  });
  return Promise.race([promise, limite]).finally(() => clearTimeout(timer));
}

/** Vrai si l'erreur ressemble à un problème de connexion (et non de configuration ou de droits). */
function estErreurReseau(e) {
  return e?.reseau === true || e instanceof TypeError || /fetch|network|import|réseau/i.test(String(e?.message ?? ""));
}

async function chargerDistant() {
  const client = await getClient();
  const [d, s] = await Promise.all([
    client.from("domaines").select("*").order("position"),
    client.from("sujets").select("*").order("position"),
  ]);
  if (d.error) throw d.error;
  if (s.error) throw s.error;
  return { d, s };
}

export async function loadAll() {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    const cache = readCache();
    if (cache) return { ...cache, fromCache: true };
    throw Object.assign(new Error("Impossible de charger les données : connexion indisponible et aucun cache local."), { reseau: true });
  }
  try {
    const { d, s } = await avecDelai(chargerDistant(), DELAI_MS);
    writeCache(d.data, s.data);
    return { domaines: d.data, sujets: s.data, fromCache: false };
  } catch (e) {
    console.warn("Chargement distant impossible, utilisation du cache :", e);
    const cache = readCache();
    if (cache) return { ...cache, fromCache: true };
    const reseau = estErreurReseau(e);
    throw Object.assign(
      fail(reseau ? "Impossible de charger les données : connexion indisponible et aucun cache local."
        : `Impossible de charger les données : ${e?.message || "erreur inconnue"}`, e),
      { reseau });
  }
}

export async function createDomaine(nom, position = 0) {
  const { data, error } = await (await db()).from("domaines").insert({ nom, position }).select().single();
  if (error) throw fail("Impossible de créer le domaine.", error);
  return data;
}

export async function renameDomaine(id, nom) {
  const { error } = await (await db()).from("domaines").update({ nom }).eq("id", id);
  if (error) throw fail("Impossible de renommer le domaine.", error);
}

export async function deleteDomaine(id) {
  const { error } = await (await db()).from("domaines").delete().eq("id", id);
  if (error) throw fail("Impossible de supprimer le domaine.", error);
}

export async function createSujet(domaineId, titre, position = 0) {
  const { data, error } = await (await db())
    .from("sujets")
    .insert({ domaine_id: domaineId, titre, position, etapes: [] })
    .select()
    .single();
  if (error) throw fail("Impossible de créer le sujet.", error);
  return data;
}

/** Enregistre un sujet ; échoue si la ligne a changé en base depuis `sujet.updated_at`. */
export async function saveSujet(sujet) {
  const { data, error } = await (await db())
    .from("sujets")
    .update({ titre: sujet.titre, etapes: sujet.etapes })
    .eq("id", sujet.id)
    .eq("updated_at", sujet.updated_at)
    .select()
    .maybeSingle();
  if (error) throw fail("Impossible d'enregistrer le sujet.", error);
  if (!data) {
    throw fail("Ce sujet a été modifié ailleurs. Rechargez la page avant d'enregistrer (pensez à copier vos modifications).",
      new Error("updated_at obsolète ou sujet supprimé"));
  }
  return data;
}

export async function deleteSujet(id) {
  const { error } = await (await db()).from("sujets").delete().eq("id", id);
  if (error) throw fail("Impossible de supprimer le sujet.", error);
}
