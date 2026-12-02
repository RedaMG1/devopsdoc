// Accès aux données : tout le contenu vient de Supabase (aucune copie locale des notes).
import { SUPABASE_URL, SUPABASE_KEY } from "./config.js";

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

/** Lit domaines et sujets depuis Supabase. */
export async function loadAll() {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    throw Object.assign(new Error("Impossible de charger les notes : connexion indisponible."), { reseau: true });
  }
  try {
    const { d, s } = await avecDelai(chargerDistant(), DELAI_MS);
    return { domaines: d.data, sujets: s.data };
  } catch (e) {
    const reseau = estErreurReseau(e);
    throw Object.assign(
      fail(reseau ? "Impossible de joindre la base. Si le projet Supabase est en pause, réveille-le depuis supabase.com"
        : `Impossible de charger les notes : ${e?.message || "erreur inconnue"}`, e),
      { reseau });
  }
}

/** Supprime l'ancienne copie locale des notes (versions précédentes de l'appli). */
try { localStorage.removeItem("carnet-devops-cache"); } catch {}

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

const BUCKET = "images";

/** Adresse publique d'une image du bucket. */
export function imageUrl(src) {
  return `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${src.split("/").map(encodeURIComponent).join("/")}`;
}

/** Envoie une image (déjà compressée) ; renvoie son chemin dans le bucket. */
export async function uploadImage(blob, sujetId) {
  const ext = blob.type === "image/webp" ? "webp" : blob.type === "image/png" ? "png" : "jpg";
  const src = `${sujetId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await (await db()).storage.from(BUCKET).upload(src, blob, { contentType: blob.type, cacheControl: "31536000", upsert: false });
  if (error) throw fail(`Impossible d'envoyer l'image : ${error.message || "erreur inconnue"}`, error);
  return src;
}

export async function deleteSujet(id) {
  const { error } = await (await db()).from("sujets").delete().eq("id", id);
  if (error) throw fail("Impossible de supprimer le sujet.", error);
}
