// Logique pure d'Ops (aucun import, aucun accès DOM).

const estObjet = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const chaine = (x) => (typeof x === "string" ? x : "");
const TYPES_BLOC = ["texte", "convention", "erreur", "commande", "taches", "image", "lien"];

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
 * Bloc = { type: "texte"|"convention"|"erreur"|"commande", contenu } (convention = pratique d'entreprise ; erreur = piège ou erreur à éviter, en rouge) | { type: "taches", items: [{ texte, fait }] } | { type: "image", src, legende }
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

/**
 * Le contenu d'un bloc commande est-il un extrait de fichier YAML (à coller dans un fichier, pas dans le terminal) ?
 * Première ligne utile = « clé: » ou « - » YAML, et pas de heredoc (<<) qui l'écrirait dans un fichier.
 */
export function estExtraitYaml(contenu) {
  const t = chaine(contenu);
  if (t.includes("<<")) return false;
  const ligne = t.split("\n").map((l) => l.trim()).find((l) => l && !l.startsWith("#")) ?? "";
  return /^(- )?[\w.-]+:(\s|$)/.test(ligne) || ligne === "---";
}

/** Texte cherchable d'un bloc (sans les marques de couleur). */
export function texteBloc(b) {
  if (b.type === "lien") return "";
  if (b.type === "taches") return b.items.map((t) => retirerCouleurs(t.texte)).join("\n");
  if (b.type === "image") return b.legende;
  return b.type === "commande" ? b.contenu : retirerCouleurs(b.contenu);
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
    if (b.type === "texte") lignes.push(`${b.facultatif ? "(Facultatif) " : ""}${retirerCouleurs(b.contenu)}`);
    else if (b.type === "convention") lignes.push(`Convention (en entreprise) : ${retirerCouleurs(b.contenu)}`);
    else if (b.type === "erreur") lignes.push(`Attention : ${retirerCouleurs(b.contenu)}`);
    else if (b.type === "commande") lignes.push("", b.contenu, "");
    else if (b.type === "taches") lignes.push(...b.items.map((t) => `[${t.fait ? "x" : " "}] ${retirerCouleurs(t.texte)}`));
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

/**
 * Supprime l'étape désignée par `chemin` (avec ses sous-étapes), ou seulement son bloc `bloc` si un index est donné.
 * Le reste ne bouge pas. Renvoie une copie ; chemin ou index invalide = copie inchangée.
 */
export function supprimerPartie(etapes, chemin, bloc = null) {
  const copie = structuredClone(etapes);
  const partie = chemin.length ? trouverPartie(copie, chemin) : undefined;
  if (!partie) return copie;
  if (bloc !== null) { if (partie.blocs[bloc]) partie.blocs.splice(bloc, 1); return copie; }
  const liste = chemin.length === 1 ? copie : trouverPartie(copie, chemin.slice(0, -1)).sousEtapes;
  liste.splice(chemin.at(-1), 1);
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
 * - `ip-…` avec tous ses mots (ip-vm, ip-passerelle, ip-vm-dns entier : ip-vm-dns ≠ ip-vm) ;
 * - `<…>` commençant par une lettre, sur une seule ligne (<utilisateur>, <n°VLAN>, <MAC>).
 *   Les heredocs (`<<'EOF'`) et les redirections ne sont pas concernés.
 */
const VARIABLE = /(?<![A-Za-z0-9_-])ip-[a-z0-9]+(?:-[a-z0-9]+)*|(?<![A-Za-z0-9_])(?:nom|ici|mon)-[a-z0-9]+|<[A-Za-zÀ-ÿ°][^<>\n]{0,40}>/g;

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

// ---------- Mots en couleur ----------
// Dans un texte, une convention, une erreur ou une tâche : {vert|mot}. Les commandes n'en ont pas (elles sont copiées telles quelles).

/** Couleurs proposées pour les mots (la teinte exacte dépend du thème : classes .mot-<id>). */
export const COULEURS_MOT = [
  { id: "rouge", nom: "Rouge" }, { id: "orange", nom: "Orange" }, { id: "jaune", nom: "Jaune" }, { id: "vert", nom: "Vert" },
  { id: "bleu", nom: "Bleu" }, { id: "violet", nom: "Violet" }, { id: "rose", nom: "Rose" }, { id: "gris", nom: "Gris" },
];
const MOT_COULEUR = new RegExp(`\\{(${COULEURS_MOT.map((c) => c.id).join("|")})\\|([^{}]+)\\}`, "g");

/** Découpe un texte en morceaux [{ texte, couleur }] (couleur null = normal), sans les marques. */
export function decouperCouleurs(text) {
  const t = String(text ?? "");
  const morceaux = [];
  let fin = 0;
  for (const m of t.matchAll(MOT_COULEUR)) {
    if (m.index > fin) morceaux.push({ texte: t.slice(fin, m.index), couleur: null });
    morceaux.push({ texte: m[2], couleur: m[1] });
    fin = m.index + m[0].length;
  }
  if (fin < t.length) morceaux.push({ texte: t.slice(fin), couleur: null });
  return morceaux;
}

/** Texte sans les marques de couleur. */
export function retirerCouleurs(text) {
  return decouperCouleurs(text).map((m) => m.texte).join("");
}

/**
 * Met la sélection [debut, fin[ d'un texte (marques comprises) dans une couleur ; couleur null, ou déjà la sienne = retirée.
 * Sélection vide : le mot coloré, ou le mot, sous le curseur. Renvoie { texte, debut, fin } (nouvelle sélection), ou null s'il n'y a aucun mot.
 */
export function colorierTexte(text, debut, fin, couleur) {
  const t = String(text ?? "");
  // Texte sans marques, couleur de chaque caractère, et position de chaque caractère d'origine dans ce texte.
  const couleurs = [];
  const versNu = new Array(t.length + 1).fill(0);
  let nu = "";
  let i = 0;
  const lire = (n, c) => { for (let k = 0; k < n; k++) { versNu[i] = nu.length; nu += t[i]; couleurs.push(c); i += 1; } };
  const sauter = (n) => { for (let k = 0; k < n; k++) { versNu[i] = nu.length; i += 1; } };
  for (const m of t.matchAll(MOT_COULEUR)) {
    lire(m.index - i, null);
    sauter(m[1].length + 2);
    lire(m[2].length, m[1]);
    sauter(1);
  }
  lire(t.length - i, null);
  versNu[t.length] = nu.length;

  let a = versNu[Math.max(0, Math.min(debut, t.length))];
  let b = versNu[Math.max(0, Math.min(fin, t.length))];
  if (a === b) {
    const c = couleurs[a] ?? couleurs[a - 1] ?? null;
    const dans = c ? (k) => couleurs[k] === c : (k) => k >= 0 && k < nu.length && !couleurs[k] && /[^\s{}.,;:!?()«»"]/.test(nu[k]);
    while (dans(a - 1)) a -= 1;
    while (dans(b)) b += 1;
  }
  while (a < b && /\s/.test(nu[a])) a += 1;
  while (b > a && /\s/.test(nu[b - 1])) b -= 1;
  if (a === b) return null;

  let toutes = true;
  for (let k = a; k < b; k++) if (couleurs[k] !== couleur) toutes = false;
  for (let k = a; k < b; k++) couleurs[k] = toutes || /[{}]/.test(nu[k]) ? null : couleur;

  let res = "";
  let d = 0;
  let f = 0;
  for (let k = 0; k <= nu.length; k++) {
    const avant = k > 0 ? couleurs[k - 1] : null;
    const ici = k < nu.length ? couleurs[k] : null;
    if (avant && avant !== ici) { if (k === b) f = res.length; res += "}"; } else if (k === b) f = res.length;
    if (ici && avant !== ici) res += `{${ici}|`;
    if (k === a) d = res.length;
    if (k < nu.length) res += nu[k];
  }
  return { texte: res, debut: d, fin: f };
}

// ---------- Apparence (page Paramètres) ----------

/** Polices proposées (présentes sur Windows, avec des équivalents ailleurs). */
export const POLICES = [
  { id: "segoe", nom: "Segoe UI", css: '"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif' },
  { id: "verdana", nom: "Verdana (large, très lisible)", css: "Verdana, Geneva, sans-serif" },
  { id: "calibri", nom: "Calibri", css: "Calibri, Carlito, sans-serif" },
  { id: "trebuchet", nom: "Trebuchet", css: '"Trebuchet MS", sans-serif' },
  { id: "georgia", nom: "Georgia (livre)", css: "Georgia, serif" },
  { id: "cambria", nom: "Cambria (livre)", css: "Cambria, Georgia, serif" },
  { id: "cascadia", nom: "Cascadia Code (code)", css: '"Cascadia Code", Consolas, monospace' },
  { id: "consolas", nom: "Consolas (code)", css: 'Consolas, "Courier New", monospace' },
  { id: "courier", nom: "Courier New (code)", css: '"Courier New", monospace' },
];
export const TAILLE_BLOC = { min: 11, max: 22 };

/** Blocs réglables : couleurs et taille par défaut (px) ; `police: false` = couleurs seulement. */
export const BLOCS_APPARENCE = [
  { id: "texte", nom: "Texte", taille: 14.5, couleurs: ["texte", "fond", "bord"] },
  { id: "commande", nom: "Commande", taille: 13, couleurs: ["texte", "fond", "bord"] },
  { id: "convention", nom: "Convention", taille: 14.5, couleurs: ["texte", "fond", "bord"] },
  { id: "taches", nom: "Checklist", taille: 14.5, couleurs: ["texte", "fond", "bord"] },
  { id: "nom", nom: "Noms à remplacer (nom-appli…)", police: false, couleurs: ["texte"] },
];

const COULEUR_HEX = /^#[0-9a-f]{6}$/i;
const policeValide = (x) => POLICES.some((p) => p.id === x);

/**
 * Réglages d'apparence valides : { police?, blocs: { [bloc]: { police?, taille?, sombre: { texte?, fond?, bord? }, clair: {…} } } }.
 * Les couleurs sont rangées par mode (thèmes sombres / clairs) pour rester lisibles quand on change de thème. Le reste est ignoré.
 */
export function normaliserApparence(raw) {
  const r = estObjet(raw) ? raw : {};
  const blocs = {};
  for (const def of BLOCS_APPARENCE) {
    const b = estObjet(r.blocs) && estObjet(r.blocs[def.id]) ? r.blocs[def.id] : {};
    const couleurs = (m) => Object.fromEntries(def.couleurs.filter((c) => COULEUR_HEX.test(b[m]?.[c] ?? "")).map((c) => [c, b[m][c].toLowerCase()]));
    const propre = { sombre: couleurs("sombre"), clair: couleurs("clair") };
    if (def.police !== false) {
      if (policeValide(b.police)) propre.police = b.police;
      if (Number.isFinite(b.taille)) propre.taille = Math.min(TAILLE_BLOC.max, Math.max(TAILLE_BLOC.min, b.taille));
    }
    blocs[def.id] = propre;
  }
  return { ...(policeValide(r.police) ? { police: r.police } : {}), blocs };
}

/** Variables CSS des réglages pour un mode (`clair` : thème clair). Seules celles qui sont réglées sont renvoyées. */
export function variablesApparence(apparence, clair) {
  const police = (id) => POLICES.find((p) => p.id === id).css;
  const vars = {};
  if (apparence.police) vars["--font"] = police(apparence.police);
  for (const def of BLOCS_APPARENCE) {
    const b = apparence.blocs[def.id];
    if (b.police) vars[`--${def.id}-police`] = police(b.police);
    if (b.taille) vars[`--${def.id}-taille`] = `${b.taille}px`;
    for (const [c, v] of Object.entries(b[clair ? "clair" : "sombre"])) vars[`--${def.id}-${c}`] = v;
  }
  return vars;
}

/** Contraste WCAG entre deux couleurs #rrggbb (1 à 21 ; lisible à partir de 4,5). */
export function contraste(a, b) {
  const lum = (hex) => {
    const [r, g, bl] = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16) / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

/** Noms à remplacer d'un sujet (titres, textes et commandes), sans doublon, dans l'ordre d'apparition. */
export function variablesEtapes(etapes) {
  const vus = new Set();
  const ajouter = (t) => { for (const m of decouperVariables(t)) if (m.variable) vus.add(m.texte); };
  const parcourir = (liste) => {
    for (const e of liste) {
      ajouter(e.titre);
      for (const b of e.blocs) if (typeof b.contenu === "string") ajouter(b.contenu);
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
    const contenus = toutes.flatMap((p) => p.blocs.flatMap((b) => (b.type === "taches" ? b.items.map((t) => retirerCouleurs(t.texte)) : [texteBloc(b)])));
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

/**
 * Change l'ordre des domaines : place `id` juste avant le domaine `avant` (null = à la fin).
 * Renvoie les changements [{ id, position }] (positions renumérotées 1..n), [] si rien ne change, null si introuvable.
 */
export function deplacerDomaine(domaines, id, avant = null) {
  const domaine = domaines.find((d) => d.id === id);
  if (!domaine) return null;
  if (avant === id) return [];
  const liste = domaines.filter((d) => d.id !== id).sort(parPosition);
  const i = avant ? liste.findIndex((d) => d.id === avant) : -1;
  liste.splice(i < 0 ? liste.length : i, 0, domaine);
  return liste.flatMap((d, k) => (d.position === k + 1 ? [] : [{ id: d.id, position: k + 1 }]));
}

/** Déplace un élément de `delta` (-1|1) ; renvoie toujours un nouveau tableau. */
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
