// Logique pure du carnet (aucun import, aucun accès DOM).

const estObjet = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const chaine = (x) => (typeof x === "string" ? x : "");
const TYPES_BLOC = ["texte", "commande", "taches"];

function normalizeBlocs(raw) {
  return (Array.isArray(raw) ? raw : [])
    .filter((b) => estObjet(b) && TYPES_BLOC.includes(b.type))
    .map((b) => (b.type === "taches"
      ? { type: "taches", items: (Array.isArray(b.items) ? b.items : []).filter(estObjet).map((t) => ({ texte: chaine(t.texte), fait: t.fait === true })) }
      : { type: b.type, contenu: chaine(b.contenu) }));
}

/** Profondeur maximale d'imbrication : 1 → 1.1 → 1.1.1 → 1.1.1.1. */
export const NIVEAUX_MAX = 4;

/**
 * Normalise des étapes potentiellement malformées.
 * Étape = { titre, blocs, sousEtapes: [Étape] } (imbrication jusqu'à NIVEAUX_MAX niveaux ; au-delà, ignoré).
 * Bloc = { type: "texte"|"commande", contenu } | { type: "taches", items: [{ texte, fait }] }.
 */
export function normalizeEtapes(raw, niveau = 1) {
  if (!Array.isArray(raw) || niveau > NIVEAUX_MAX) return [];
  return raw.filter(estObjet).map((e) => ({
    titre: chaine(e.titre),
    blocs: normalizeBlocs(e.blocs),
    sousEtapes: normalizeEtapes(e.sousEtapes, niveau + 1),
  }));
}

/** Toutes les étapes, à tous les niveaux, à plat (étapes normalisées). */
const parties = (etapes) => etapes.flatMap((e) => [e, ...parties(e.sousEtapes)]);

/** Étape désignée par un chemin d'index ([0, 2] = sous-étape 1.3), ou undefined. */
export function trouverPartie(etapes, chemin) {
  let liste = etapes;
  let partie;
  for (const i of chemin) {
    partie = liste?.[i];
    if (!partie) return undefined;
    liste = partie.sousEtapes;
  }
  return partie;
}

/** Texte cherchable d'un bloc. */
export function texteBloc(b) {
  return b.type === "taches" ? b.items.map((t) => t.texte).join("\n") : b.contenu;
}

/** Nombre de tâches cochées / total (étapes normalisées). */
export function compterTaches(etapes) {
  const items = parties(etapes).flatMap((p) => p.blocs).filter((b) => b.type === "taches").flatMap((b) => b.items);
  return { faites: items.filter((t) => t.fait).length, total: items.length };
}

/** Nombre de blocs commande (étapes normalisées). */
export function compterCommandes(etapes) {
  return parties(etapes).flatMap((p) => p.blocs).filter((b) => b.type === "commande").length;
}

/**
 * Inverse la case `item` du bloc checklist `bloc` de l'étape désignée par `chemin`.
 * Renvoie une copie ; chemin invalide = copie inchangée.
 */
export function basculerTache(etapes, { chemin, bloc, item }) {
  const copie = structuredClone(etapes);
  const partie = trouverPartie(copie, chemin);
  const t = partie?.blocs[bloc]?.type === "taches" ? partie.blocs[bloc].items[item] : undefined;
  if (t) t.fait = !t.fait;
  return copie;
}

/** Normalise les fins de ligne, retire par ligne les espaces de fin et un `$ ` initial (pas `# `, commentaire shell/YAML), puis les lignes vides aux extrémités. */
export function cleanCommand(text) {
  const lignes = String(text ?? "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.replace(/[ \t]+$/, "").replace(/^[ \t]*\$ /, ""));
  while (lignes.length && lignes[0] === "") lignes.shift();
  while (lignes.length && lignes[lignes.length - 1] === "") lignes.pop();
  return lignes.join("\n");
}

/** Minuscules sans accents. */
export function normalizeText(s) {
  return String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

/** Recherche plein texte ; tous les mots de la requête doivent être présents. */
export function searchNotes(domaines, sujets, query) {
  const mots = normalizeText(query).split(/\s+/).filter(Boolean);
  if (!mots.length) return [];
  const results = [];
  for (const s of sujets) {
    const domaineNom = domaines.find((d) => d.id === s.domaine_id)?.nom ?? "";
    const etapes = normalizeEtapes(s.etapes);
    const toutes = parties(etapes);
    // Un élément par tâche (pas la checklist entière) pour un extrait précis.
    const contenus = toutes.flatMap((p) => p.blocs.flatMap((b) => (b.type === "taches" ? b.items.map((t) => t.texte) : [b.contenu])));
    const haystack = normalizeText(
      [domaineNom, s.titre, ...toutes.map((p) => p.titre), ...contenus].join("\n"),
    );
    if (!mots.every((m) => haystack.includes(m))) continue;
    const hit = contenus.find((c) => normalizeText(c).includes(mots[0]));
    results.push({
      sujetId: s.id, domaineNom, titre: s.titre,
      extrait: hit ? hit.slice(0, 80) : "",
    });
  }
  return results;
}

/** Déplace un élément de `delta` (-1|1) ; renvoie toujours un nouveau tableau. */
export function moveItem(arr, index, delta) {
  const out = [...arr];
  const j = index + delta;
  if (index < 0 || index >= out.length || j < 0 || j >= out.length) return out;
  [out[index], out[j]] = [out[j], out[index]];
  return out;
}

/** Construit l'objet d'export JSON, trié par position. */
export function buildExport(domaines, sujets, now) {
  const byPos = (a, b) => (a.position ?? 0) - (b.position ?? 0);
  return {
    version: 1,
    exporte_le: now.toISOString(),
    domaines: [...domaines].sort(byPos).map((d) => ({
      nom: d.nom,
      sujets: sujets.filter((s) => s.domaine_id === d.id).sort(byPos).map((s) => ({
        titre: s.titre,
        etapes: normalizeEtapes(s.etapes),
      })),
    })),
  };
}

/** Nom de fichier d'export (date locale). */
export function exportFilename(now) {
  const p = (n) => String(n).padStart(2, "0");
  return `carnet-devops-${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}.json`;
}
