// Logique pure d'Ops (aucun import, aucun accès DOM).

const estObjet = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const chaine = (x) => (typeof x === "string" ? x : "");
const TYPES_BLOC = ["texte", "commande", "taches", "image", "lien"];

/** Statuts possibles d'une étape (facultatif : absent = aucun statut). */
export const STATUTS = [
  { id: "afaire", nom: "À faire" },
  { id: "encours", nom: "En cours" },
  { id: "fait", nom: "Fait" },
  { id: "bloque", nom: "Bloqué" },
  { id: "alternative", nom: "Alternative" }, // une autre façon de faire
];
const estStatut = (x) => STATUTS.some((s) => s.id === x);

function normalizeBlocs(raw) {
  return (Array.isArray(raw) ? raw : [])
    .filter((b) => estObjet(b) && TYPES_BLOC.includes(b.type))
    .filter((b) => b.type !== "image" || chaine(b.src))
    .filter((b) => b.type !== "lien" || chaine(b.sujet))
    .map((b) => {
      const option = b.facultatif === true ? { facultatif: true } : {};
      if (b.type === "taches") return { type: "taches", items: (Array.isArray(b.items) ? b.items : []).filter(estObjet).map((t) => ({ texte: chaine(t.texte), fait: t.fait === true })), ...option };
      if (b.type === "image") return { type: "image", src: b.src, legende: chaine(b.legende), ...option };
      if (b.type === "lien") return { type: "lien", sujet: b.sujet, ...option };
      return { type: b.type, contenu: chaine(b.contenu), ...option };
    });
}

/** Profondeur maximale d'imbrication : 1 → 1.1 → 1.1.1 → 1.1.1.1. */
export const NIVEAUX_MAX = 4;

/**
 * Normalise des étapes potentiellement malformées.
 * Étape = { titre, blocs, sousEtapes: [Étape], statut?, optionnel? } (optionnel: true = astuce, pas obligatoire) (imbrication jusqu'à NIVEAUX_MAX niveaux ; au-delà, ignoré).
 * Bloc = { type: "texte"|"commande", contenu } | { type: "taches", items: [{ texte, fait }] } | { type: "image", src, legende }
 *      | { type: "lien", sujet } (renvoi vers un autre sujet, par son id).
 * Tout bloc peut porter `facultatif: true` (astuce, pas obligatoire).
 */
export function normalizeEtapes(raw, niveau = 1) {
  if (!Array.isArray(raw) || niveau > NIVEAUX_MAX) return [];
  return raw.filter(estObjet).map((e) => ({
    titre: chaine(e.titre),
    blocs: normalizeBlocs(e.blocs),
    sousEtapes: normalizeEtapes(e.sousEtapes, niveau + 1),
    ...(estStatut(e.statut) ? { statut: e.statut } : {}),
    ...(e.optionnel === true ? { optionnel: true } : {}),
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

/** Regroupe les blocs facultatifs qui se suivent ; chaque bloc garde son index d'origine. */
export function grouperBlocs(blocs) {
  const groupes = [];
  blocs.forEach((bloc, index) => {
    const facultatif = bloc.facultatif === true;
    const dernier = groupes.at(-1);
    if (facultatif && dernier?.facultatif) dernier.blocs.push({ bloc, index });
    else groupes.push({ facultatif, blocs: [{ bloc, index }] });
  });
  return groupes;
}

/** Texte cherchable d'un bloc. */
export function texteBloc(b) {
  if (b.type === "lien") return "";
  if (b.type === "taches") return b.items.map((t) => t.texte).join("\n");
  return b.type === "image" ? b.legende : b.contenu;
}

/** Nombre de niveaux d'une étape normalisée, elle comprise (1 = pas de sous-étape). */
export function profondeurEtape(etape) {
  return 1 + Math.max(0, ...etape.sousEtapes.map(profondeurEtape));
}

/**
 * Version texte d'une étape normalisée et de ses sous-étapes (pour le presse-papiers).
 * `titreSujet(id)` donne le titre d'un sujet lié (ou null).
 */
export function texteEtape(etape, numero = "", titreSujet = () => null) {
  const lignes = [`${numero} ${etape.titre}${etape.optionnel ? " (optionnel)" : ""}`.trim()];
  for (const b of etape.blocs) {
    if (b.facultatif && b.type !== "texte") lignes.push("(Facultatif)");
    if (b.type === "texte") lignes.push(`${b.facultatif ? "(Facultatif) " : ""}${b.contenu}`);
    else if (b.type === "commande") lignes.push("", b.contenu, "");
    else if (b.type === "taches") lignes.push(...b.items.map((t) => `[${t.fait ? "x" : " "}] ${t.texte}`));
    else if (b.type === "image") lignes.push(`[Image : ${b.legende || b.src}]`);
    else if (b.type === "lien") lignes.push(`→ Voir le sujet « ${titreSujet(b.sujet) ?? "sujet introuvable"} »`);
  }
  etape.sousEtapes.forEach((se, k) => lignes.push("", texteEtape(se, numero ? `${numero}.${k + 1}` : "", titreSujet)));
  return lignes.join("\n");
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

/**
 * Déplace le bloc `de.index` de l'étape `de.chemin` vers l'étape `vers.chemin`, inséré à `vers.position`
 * (index dans la liste telle qu'affichée, avant de retirer le bloc). Renvoie une copie ; chemin ou index invalide = copie inchangée.
 */
export function deplacerBloc(etapes, de, vers) {
  const copie = structuredClone(etapes);
  const source = trouverPartie(copie, de.chemin);
  const cible = trouverPartie(copie, vers.chemin);
  if (!source || !cible || !source.blocs[de.index]) return copie;
  let position = Math.max(0, Math.min(vers.position, cible.blocs.length));
  if (source === cible && de.index < position) position -= 1;
  const [bloc] = source.blocs.splice(de.index, 1);
  cible.blocs.splice(position, 0, bloc);
  return copie;
}

/** Change le statut de l'étape désignée par `chemin` ("" = retiré). Renvoie une copie ; chemin ou statut invalide = copie inchangée. */
export function changerStatut(etapes, chemin, statut) {
  const copie = structuredClone(etapes);
  const partie = trouverPartie(copie, chemin);
  if (!partie || (statut && !estStatut(statut))) return copie;
  if (statut) partie.statut = statut; else delete partie.statut;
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

/**
 * `sudo` placé en tête de commande : début de ligne (après un éventuel `$ `), ou après `&&`, `||`, `;`, `|`, `$(`, `` ` ``.
 * `sudo -…` (avec options) n'est pas concerné : le retirer changerait le sens de la commande.
 */
const SUDO = /(^[ \t]*(?:\$ )?|(?:&&|\|\||[;|`]|\$\()[ \t]*)sudo[ \t]+(?=[^\s-])/m;

/** Retire les `sudo` en tête de commande (voir SUDO) ; le reste du texte est inchangé. */
export function retirerSudo(text) {
  return String(text ?? "").replace(new RegExp(SUDO.source, "gm"), "$1");
}

/** Le texte contient-il un `sudo` que retirerSudo enlèverait ? */
export function contientSudo(text) {
  return SUDO.test(String(text ?? ""));
}

/**
 * Noms à remplacer dans la doc :
 * - `nom-…`, `ici-…` ou `mon-…` suivis d'un mot en minuscules (nom-appli, nom-cluster, mon-domaine…),
 *   pas collés à une lettre avant ; dans `nom-cluster-worker`, seul `nom-cluster` est repéré ;
 * - `<…>` commençant par une lettre, sur une seule ligne (<utilisateur>, <n°VLAN>, <MAC>).
 *   Les heredocs (`<<'EOF'`) et les redirections ne sont pas concernés.
 */
const VARIABLE = /(?<![A-Za-z0-9_])(?:nom|ici|mon)-[a-z0-9]+|<[A-Za-zÀ-ÿ°][^<>\n]{0,40}>/g;

/** Découpe un texte en morceaux [{ texte, variable }] ; les morceaux mis bout à bout redonnent le texte. */
export function decouperVariables(text) {
  const t = String(text ?? "");
  const morceaux = [];
  let fin = 0;
  for (const m of t.matchAll(VARIABLE)) {
    if (m.index > fin) morceaux.push({ texte: t.slice(fin, m.index), variable: false });
    morceaux.push({ texte: m[0], variable: true });
    fin = m.index + m[0].length;
  }
  if (fin < t.length) morceaux.push({ texte: t.slice(fin), variable: false });
  return morceaux;
}

/** Noms à remplacer d'un sujet (titres, textes et commandes), sans doublon, dans l'ordre d'apparition. */
export function variablesEtapes(etapes) {
  const vus = new Set();
  const ajouter = (t) => { for (const m of decouperVariables(t)) if (m.variable) vus.add(m.texte); };
  const parcourir = (liste) => {
    for (const e of liste) {
      ajouter(e.titre);
      for (const b of e.blocs) if (b.type === "texte" || b.type === "commande") ajouter(b.contenu);
      parcourir(e.sousEtapes);
    }
  };
  parcourir(etapes);
  return [...vus];
}

/** Remplace les noms à remplacer qui ont une valeur (valeurs : { "nom-appli": "web" }). */
export function adapterTexte(text, valeurs) {
  return decouperVariables(text).map((m) => (m.variable && valeurs[m.texte]?.trim() ? valeurs[m.texte].trim() : m.texte)).join("");
}

/**
 * Valeurs « Adapter » qui s'appliquent à l'étape `chemin` ([] = tout le sujet).
 * adaptations = { "": valeurs du sujet, "0": valeurs de l'étape 1, "0.1": valeurs de la 1.2… } ; la plus proche gagne.
 */
export function valeursAdaptation(adaptations, chemin = []) {
  const res = { ...(adaptations?.[""] ?? {}) };
  for (let k = 1; k <= chemin.length; k++) Object.assign(res, adaptations?.[cleEtape(chemin.slice(0, k))] ?? {});
  return res;
}

/** Largeur de la barre latérale (px) : par défaut, minimum et maximum. */
export const LARGEUR_BARRE = { defaut: 290, min: 200, max: 560 };

/** Largeur de barre valide (nombre arrondi entre min et max ; sinon la largeur par défaut). */
export function bornerLargeur(px) {
  const n = Number(px);
  if (px === undefined || px === null || px === "" || !Number.isFinite(n)) return LARGEUR_BARRE.defaut;
  return Math.round(Math.min(LARGEUR_BARRE.max, Math.max(LARGEUR_BARRE.min, n)));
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
    const contenus = toutes.flatMap((p) => p.blocs.flatMap((b) => (b.type === "taches" ? b.items.map((t) => t.texte) : [texteBloc(b)])));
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
/**
 * Déplace un sujet dans l'arbre : sous `parentId` (null = racine) du domaine `domaineId`, juste avant le frère `avant` (null = à la fin).
 * Renvoie les changements à enregistrer [{ id, position?, parent_id?, domaine_id? }] (positions des frères renumérotées 1..n ;
 * les sous-sujets suivent s'il change de domaine), [] si rien ne change, null si impossible (dans lui-même ou un de ses sous-sujets).
 */
export function deplacerSujet(sujets, id, { domaineId, parentId = null, avant = null }) {
  const sujet = sujets.find((s) => s.id === id);
  if (!sujet) return null;
  if (parentId === id || (parentId && ancetresSujet(sujets, parentId).some((p) => p.id === id))) return null;
  const freres = sujets.filter((s) => s.id !== id && s.domaine_id === domaineId && (s.parent_id ?? null) === parentId).sort(parPosition);
  const i = avant ? freres.findIndex((s) => s.id === avant) : -1;
  freres.splice(i < 0 ? freres.length : i, 0, sujet);
  const changements = [];
  freres.forEach((s, k) => {
    const c = { id: s.id };
    if (s === sujet && s.domaine_id !== domaineId) c.domaine_id = domaineId;
    if (s === sujet && (s.parent_id ?? null) !== parentId) c.parent_id = parentId;
    if (s.position !== k + 1) c.position = k + 1;
    if (Object.keys(c).length > 1) changements.push(c);
  });
  if (sujet.domaine_id !== domaineId) {
    const descendre = (p) => sujets.filter((s) => s.parent_id === p).forEach((s) => { changements.push({ id: s.id, domaine_id: domaineId }); descendre(s.id); });
    descendre(id);
  }
  return changements;
}

export function moveItem(arr, index, delta) {
  const out = [...arr];
  const j = index + delta;
  if (index < 0 || index >= out.length || j < 0 || j >= out.length) return out;
  [out[index], out[j]] = [out[j], out[index]];
  return out;
}

const parPosition = (a, b) => (a.position ?? 0) - (b.position ?? 0);

// ---------- Sous-sujets ----------

/** Parent d'un sujet s'il est valable (existe, même domaine, pas lui-même), sinon null. */
function parentValable(parId, s) {
  const p = s.parent_id ? parId.get(s.parent_id) : undefined;
  return p && p.id !== s.id && p.domaine_id === s.domaine_id ? p : null;
}

/**
 * Sujets d'un domaine en arbre : [{ sujet, enfants: [...] }], triés par position à chaque niveau.
 * Un parent introuvable, d'un autre domaine ou pris dans une boucle : le sujet est affiché à la racine.
 */
export function arbreSujets(sujets, domaineId) {
  const siens = sujets.filter((s) => s.domaine_id === domaineId).sort(parPosition);
  const parId = new Map(siens.map((s) => [s.id, s]));
  const enfants = new Map();
  for (const s of siens) {
    const p = parentValable(parId, s)?.id ?? null;
    if (!enfants.has(p)) enfants.set(p, []);
    enfants.get(p).push(s);
  }
  const vus = new Set();
  const construire = (p) => (enfants.get(p) ?? []).filter((s) => !vus.has(s.id)).map((s) => {
    vus.add(s.id);
    return { sujet: s, enfants: construire(s.id) };
  });
  const racines = construire(null);
  for (const s of siens) if (!vus.has(s.id)) { vus.add(s.id); racines.push({ sujet: s, enfants: construire(s.id) }); }
  return racines;
}

/** Sujets parents d'un sujet, du plus haut au parent direct (s'arrête sur un parent non valable ou une boucle). */
export function ancetresSujet(sujets, id) {
  const parId = new Map(sujets.map((s) => [s.id, s]));
  const chaine = [];
  const vus = new Set([id]);
  let s = parId.get(id);
  while (s) {
    const p = parentValable(parId, s);
    if (!p || vus.has(p.id)) break;
    vus.add(p.id);
    chaine.unshift(p);
    s = p;
  }
  return chaine;
}

/** Construit l'objet d'export JSON, trié par position (sous-sujets imbriqués dans `sous_sujets`). */
export function buildExport(domaines, sujets, now, suivis = []) {
  const avecIcone = (x) => (normalizeIcone(x.icone) ? { icone: normalizeIcone(x.icone) } : {});
  const exporter = ({ sujet: s, enfants }) => {
    const siens = suivis.filter((x) => x.sujet_id === s.id)
      .map((x) => ({ nom: x.nom, coches: normalizeCoches(x.coches), cree_le: x.created_at }));
    return {
      titre: s.titre,
      ...avecIcone(s),
      etapes: normalizeEtapes(s.etapes),
      ...(siens.length ? { suivis: siens } : {}),
      ...(enfants.length ? { sous_sujets: enfants.map(exporter) } : {}),
    };
  };
  return {
    version: 1,
    exporte_le: now.toISOString(),
    domaines: [...domaines].sort(parPosition).map((d) => ({
      nom: d.nom,
      ...avecIcone(d),
      sujets: arbreSujets(sujets, d.id).map(exporter),
    })),
  };
}

// ---------- Icônes ----------

/** Icône (emoji) d'un domaine ou d'un sujet : texte court, sinon null. */
export function normalizeIcone(x) {
  const t = typeof x === "string" ? x.trim() : "";
  return t && t.length <= 16 ? t : null;
}

// ---------- Suivis (copie à cocher d'un sujet) ----------

/** Clé d'une étape dans un suivi : index séparés par des points ("0", "0.1"). */
export const cleEtape = (chemin) => chemin.join(".");
/** Clé d'une tâche de checklist dans un suivi : "<étape>:<bloc>:<tâche>". */
export const cleTache = (chemin, bloc, item) => `${cleEtape(chemin)}:${bloc}:${item}`;

/** Coches d'un suivi : seules les clés à true sont gardées. */
export function normalizeCoches(raw) {
  if (!estObjet(raw)) return {};
  return Object.fromEntries(Object.entries(raw).filter(([, v]) => v === true));
}

/** Coche ou décoche une clé ; renvoie une copie (décocher retire la clé). */
export function basculerCoche(coches, cle) {
  const copie = { ...coches };
  if (copie[cle]) delete copie[cle]; else copie[cle] = true;
  return copie;
}

/** Chemins de toutes les étapes obligatoires, à tous les niveaux (une étape optionnelle et son contenu sont ignorés). */
function chemins(etapes, prefixe = []) {
  return etapes.flatMap((e, i) => (e.optionnel ? [] : [[...prefixe, i], ...chemins(e.sousEtapes, [...prefixe, i])]));
}

/** Étapes et sous-étapes cochées / total (étapes normalisées). */
export function progressionSuivi(etapes, coches) {
  const tous = chemins(etapes);
  return { faites: tous.filter((c) => coches[cleEtape(c)] === true).length, total: tous.length };
}

/** Nom de fichier d'export (date locale). */
export function exportFilename(now) {
  const p = (n) => String(n).padStart(2, "0");
  return `ops-${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}.json`;
}
