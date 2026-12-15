// Interface d'Ops : arbre, lecture, édition, recherche, export, thèmes.
import {
  normalizeEtapes, cleanCommand, searchNotes, moveItem, buildExport, exportFilename,
  compterTaches, compterCommandes, basculerTache, grouperBlocs, changerStatut, trouverPartie, NIVEAUX_MAX, STATUTS,
  cleEtape, cleTache, normalizeCoches, basculerCoche, progressionSuivi, normalizeIcone, retirerSudo, contientSudo, deplacerBloc, arbreSujets, ancetresSujet, decouperVariables, profondeurEtape, texteEtape, variablesEtapes, adapterTexte, valeursAdaptation, deplacerSujet,
  deplacerDomaine, supprimerPartie, decouperCouleurs, estExtraitYaml, colorierTexte, COULEURS_MOT,
} from "./model.js";
import {
  loadAll, createDomaine, updateDomaine, deleteDomaine, createSujet, saveSujet, deleteSujet, uploadImage, imageUrl,
  setIconeSujet, remonterSousSujets, deplacerSujets, deplacerDomaines, createSuivi, saveCoches, renameSuivi, deleteSuivi,
} from "./store.js";
import { h, icon } from "./dom.js";
import { demanderTexte, demanderNomIcone, confirmer } from "./dialog.js";
import { THEMES, GROUPES_THEMES, themeCourant, appliquerTheme } from "./theme.js";
import { appliquerApparence } from "./apparence.js";
import { pageParametres } from "./parametres.js";
import { initBarre } from "./barre.js";

const state = {
  domaines: [],
  sujets: [],
  suivis: [], // copies à cocher des sujets
  vue: "doc", // "doc" | "suivis" (liste) | "suivi" (un suivi ouvert) | "parametres"
  vueAvant: "doc", // vue à retrouver en fermant les paramètres
  suivi: null, // id du suivi ouvert
  ouverts: new Set(), // ids des domaines et des sujets dépliés dans l'arbre
  courant: null, // id du sujet affiché
  draft: null, // { id, titre, etapes } en mode édition
  original: "", // sérialisation du brouillon au début de l'édition
  focusChemin: null, // édition d'une seule étape (chemin d'index) ; null = tout le sujet
  requete: "",
  echecChargement: false,
  pret: false, // premier chargement terminé (évite d'afficher l'accueil vide trop tôt)
  sansSudo: false, // commandes affichées et copiées sans `sudo` (en mémoire seulement : remis à zéro au rechargement)
  adaptations: {}, // { [sujetId]: { "nom-appli": "web", … } } : noms remplacés à l'affichage et à la copie (en mémoire seulement)
  adapterOuvert: false, // panneau « Adapter » ouvert : false, "" (tout le sujet) ou clé d'étape ("0.1")
  etapeCopiee: null, // { etape, sujet } : étape copiée (blocs et sous-étapes compris), prête à coller — en mémoire seulement
};

const $ = (id) => document.getElementById(id);

/** Bouton avec icône et/ou libellé. `edit` : désactivé en lecture seule. */
function bouton({ ico, label, onclick, cls = "", title = "", edit = false }) {
  const b = h("button", { type: "button", class: `btn ${cls}${label ? "" : " icon-only"}`, onclick });
  if (ico) b.append(icon(ico));
  if (label) b.append(h("span", { textContent: label }));
  if (title) { b.title = title; b.setAttribute("aria-label", title); }
  if (edit) b.disabled = lectureSeule();
  return b;
}

/** Lecture seule : navigateur hors ligne. */
const lectureSeule = () => !navigator.onLine;

function majHorsLigne() {
  const ro = lectureSeule();
  const banniere = $("offline-banner");
  banniere.hidden = !ro;
  banniere.replaceChildren();
  if (ro) {
    banniere.append(icon("alert"));
    banniere.append("Hors ligne — lecture seule");
  }
  $("add-domaine").disabled = ro;
  $("export").disabled = state.echecChargement || (!state.domaines.length && !state.sujets.length);
}

function message(texte, info = false) {
  const s = $("status");
  s.replaceChildren();
  if (texte) s.append(icon(info ? "alert" : "x"), h("span", { textContent: texte }));
  s.className = info ? "info" : "";
}

/** Exécute une action asynchrone en affichant l'erreur (en français) dans la zone d'état. */
async function run(fn) {
  try {
    message("");
    return await fn();
  } catch (e) {
    message(e.message || "Une erreur est survenue.");
    return undefined;
  }
}

// Enregistrements en cours : un rechargement silencieux qui en croise un est ignoré (il rapporterait l'ancienne version).
let ecritures = 0; // change au début et à la fin de chaque enregistrement
let ecrituresEnCours = 0;
async function ecriture(fn) {
  ecritures += 1;
  ecrituresEnCours += 1;
  try { return await fn(); } finally { ecrituresEnCours -= 1; ecritures += 1; }
}

const sujetCourant = () => state.sujets.find((s) => s.id === state.courant);
const domaineDe = (sujet) => state.domaines.find((x) => x.id === sujet.domaine_id);
const nextPosition = (list) => list.reduce((m, x) => Math.max(m, x.position ?? 0), 0) + 1;
const enEdition = () => state.draft !== null;
const modifie = () => enEdition() && JSON.stringify(state.draft) !== state.original;
/** Chemin de l'étape éditée seule, ou null (pas d'édition, ou édition de tout le sujet). */
const cheminEdite = () => (enEdition() ? state.focusChemin : null);
const memeChemin = (a, b) => !!a && !!b && a.length === b.length && a.every((n, k) => n === b[k]);
const parPos = (a, b) => (a.position ?? 0) - (b.position ?? 0);
const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? "s" : ""}`;

// ---------- Reprise après rafraîchissement ----------
// Seul l'emplacement est mémorisé : la page ouverte (dans l'URL), les domaines dépliés et le défilement
// de chaque page (on reprend là où on en était). Le contenu, lui, vient toujours de Supabase.
// URL : #parametres, #<sujet> (documentation), #<sujet>/suivis (liste des suivis), #<sujet>/suivi/<suivi>.

const CLE_SESSION = "ops-session";
const CLE_DEFILEMENT = "ops-defilement"; // { "<page>": position }
const PAGES_MAX = 100;

/** Lit l'emplacement dans l'URL. */
function lireHash() {
  const [sujet, vue, suivi] = decodeURIComponent(location.hash.slice(1)).split("/");
  if (!sujet) return { sujet: null, vue: "doc", suivi: null };
  if (sujet === "parametres") return { sujet: null, vue: "parametres", suivi: null };
  if (vue === "suivi" && suivi) return { sujet, vue: "suivi", suivi };
  return { sujet, vue: vue === "suivis" ? "suivis" : "doc", suivi: null };
}

/** Page affichée, telle qu'écrite dans l'URL (sans #). */
function pageCourante() {
  if (state.vue === "parametres") return "parametres";
  if (!state.courant) return "";
  const id = encodeURIComponent(state.courant);
  if (state.vue === "suivi" && state.suivi) return `${id}/suivi/${encodeURIComponent(state.suivi)}`;
  return state.vue === "suivis" ? `${id}/suivis` : id;
}

function lireDefilements() {
  try {
    const d = JSON.parse(localStorage.getItem(CLE_DEFILEMENT) ?? "{}");
    return d && typeof d === "object" && !Array.isArray(d) ? d : {};
  } catch { return {}; }
}

let pageAffichee = null; // page dont le défilement est suivi (null tant que rien n'est affiché)

/** Mémorise où on en est : page dans l'URL, domaines dépliés, défilement de la page affichée. */
function memoriserSession() {
  if (!state.pret) return; // ne pas écraser l'emplacement mémorisé avant de l'avoir restauré
  const page = pageCourante();
  const hash = page ? "#" + page : "";
  if (location.hash !== hash) history.replaceState(null, "", location.pathname + location.search + hash);
  try {
    localStorage.setItem(CLE_SESSION, JSON.stringify({ courant: state.courant, ouverts: [...state.ouverts] }));
  } catch { /* stockage indisponible : pas de reprise */ }
  if (pageAffichee !== null && !restaurationEnCours) enregistrerDefilement(pageAffichee, $("main").scrollTop);
}

/** Mémorise la position de défilement d'une page (les PAGES_MAX plus récentes sont gardées). */
function enregistrerDefilement(page, y) {
  try {
    const d = lireDefilements();
    delete d[page];
    d[page] = Math.round(y);
    const cles = Object.keys(d);
    for (const k of cles.slice(0, Math.max(0, cles.length - PAGES_MAX))) delete d[k];
    localStorage.setItem(CLE_DEFILEMENT, JSON.stringify(d));
  } catch { /* stockage indisponible */ }
}

function restaurerSession() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(CLE_SESSION) ?? "null"); } catch { /* illisible */ }
  if (!s || typeof s !== "object") s = {};
  const url = lireHash();
  state.courant = url.sujet ?? (typeof s.courant === "string" ? s.courant : null);
  if (url.sujet || url.vue === "parametres") Object.assign(state, { vue: url.vue, suivi: url.suivi });
  state.ouverts = new Set(Array.isArray(s.ouverts) ? s.ouverts.filter((x) => typeof x === "string") : []);
}

// Remet le défilement mémorisé d'une page. Les images au-dessus peuvent finir de charger après :
// on réajuste à chaque image chargée pendant quelques secondes, tant qu'on n'a pas défilé soi-même.
let restaurationEnCours = false;
let finRestauration = 0;
function restaurerDefilement(page) {
  const y = lireDefilements()[page] ?? 0;
  const main = $("main");
  clearTimeout(finRestauration);
  restaurationEnCours = y > 0;
  const appliquer = () => { if (restaurationEnCours) main.scrollTop = y; };
  main.scrollTop = y;
  if (!y) return;
  requestAnimationFrame(appliquer);
  for (const img of $("content").querySelectorAll("img")) {
    img.loading = "eager"; // charge les images pour que la hauteur de la page soit la bonne
    if (!img.complete) img.addEventListener("load", appliquer, { once: true });
  }
  finRestauration = setTimeout(() => { restaurationEnCours = false; }, 4000);
}
// Défilement par l'utilisateur : on arrête de réajuster.
for (const ev of ["wheel", "touchstart", "keydown", "mousedown"]) {
  addEventListener(ev, () => { if (restaurationEnCours) { restaurationEnCours = false; memoriserBientot(); } }, { passive: true });
}

let minuteurSession = 0;
const memoriserBientot = () => { clearTimeout(minuteurSession); minuteurSession = setTimeout(memoriserSession, 300); };

/** Demande confirmation si des modifications non enregistrées seraient perdues. */
async function peutQuitter() {
  if (!modifie()) return true;
  return confirmer({
    titre: "Abandonner les modifications ?",
    message: "Des modifications de ce sujet ne sont pas enregistrées. Elles seront perdues.",
    ok: "Abandonner", danger: true,
  });
}

// ---------- Barre latérale ----------

function renderTree() {
  const tree = $("tree");
  tree.replaceChildren();
  if (state.requete.trim()) {
    const res = searchNotes(state.domaines, state.sujets, state.requete);
    tree.append(h("div", { class: "tree-label", textContent: res.length ? pluriel(res.length, "résultat") : "Recherche" }));
    if (!res.length) tree.append(h("div", { class: "empty", textContent: "Aucun résultat." }));
    for (const r of res) {
      tree.append(
        h("button", { type: "button", class: "result", onclick: () => ouvrirSujet(r.sujetId) },
          h("div", { class: "hit-domaine", textContent: r.domaineNom }),
          h("strong", { textContent: r.titre }),
          r.extrait ? h("div", { class: "hit-extrait", textContent: r.extrait }) : null),
      );
    }
    return;
  }
  if (state.echecChargement) {
    tree.append(h("div", { class: "empty-tree" }, icon("alert", 22), h("div", { textContent: "Notes indisponibles." })),
      bouton({ ico: "refresh", label: "Réessayer", onclick: () => charger(), cls: "primary" }));
    return;
  }
  if (!state.domaines.length) {
    tree.append(h("div", { class: "empty-tree" }, icon("folder", 22),
      h("div", { textContent: "Aucun domaine pour l'instant." }),
      h("div", { textContent: "Commence par « Nouveau domaine »." })));
    return;
  }
  tree.append(h("div", { class: "tree-label", textContent: "Domaines" }));
  for (const d of [...state.domaines].sort(parPos)) {
    const ouvert = state.ouverts.has(d.id);
    const sujets = state.sujets.filter((s) => s.domaine_id === d.id).sort(parPos);
    const ligneDomaine = h("div", { class: `domaine-row${ouvert ? " open" : ""}` },
        h("button", {
          type: "button", class: "domaine-toggle", title: d.nom,
          onclick: () => {
            if (ouvert) state.ouverts.delete(d.id); else state.ouverts.add(d.id);
            renderTree();
            memoriserSession();
          },
        }, h("span", { class: "chev" }, icon("chevron", 14)), iconeOu(d.icone, "folder", 15, "folder"),
        h("span", { class: "domaine-nom", textContent: d.nom }), h("span", { class: "count", textContent: sujets.length })),
        h("div", { class: "row-actions" },
          bouton({ ico: "plus", onclick: () => actionNouveauSujet(d), title: "Ajouter un sujet", edit: true }),
          bouton({ ico: "pencil", onclick: () => actionModifierDomaine(d), title: "Modifier le domaine (nom, icône)", edit: true }),
          bouton({ ico: "trash", onclick: () => actionSupprimerDomaine(d), title: "Supprimer le domaine", cls: "danger", edit: true })));
    cibleDomaine(ligneDomaine, d);
    tree.append(ligneDomaine);
    if (!ouvert) continue;
    const liste = h("div", { class: "sujets" });
    if (!sujets.length) liste.append(h("div", { class: "empty", textContent: "Aucun sujet." }));
    for (const n of arbreSujets(state.sujets, d.id)) liste.append(...lignesSujet(d, n));
    tree.append(liste);
  }
}

/** Ligne d'un sujet dans l'arbre, suivie de ses sous-sujets s'il est déplié. */
function lignesSujet(d, { sujet: s, enfants }) {
  const aEnfants = enfants.length > 0;
  const ouvert = aEnfants && state.ouverts.has(s.id);
  const enCours = suivisDe(s.id).filter((x) => !termine(s, x)).length;
  const badge = enCours ? h("span", { class: "suivi-badge", title: `${pluriel(enCours, "suivi")} en cours`, textContent: enCours }) : null;
  let chev = h("span", { class: "sujet-chev vide" });
  if (aEnfants) {
    chev = h("button", {
      type: "button", class: "sujet-chev", title: `${ouvert ? "Replier" : "Déplier"} (${pluriel(enfants.length, "sous-sujet")})`,
      onclick: () => {
        if (ouvert) state.ouverts.delete(s.id); else state.ouverts.add(s.id);
        renderTree();
        memoriserSession();
      },
    }, icon("chevron", 12));
    chev.setAttribute("aria-expanded", String(ouvert));
    chev.setAttribute("aria-label", chev.title);
  }
  const actif = s.id === state.courant;
  const ligne = h("div", { class: `sujet-row${ouvert ? " open" : ""}${actif ? " active" : ""}` },
    chev,
    h("button", {
      type: "button", class: "sujet-link" + (actif ? " active" : ""), title: s.titre, onclick: () => ouvrirSujet(s.id),
    }, iconeOu(s.icone, "file", 14), h("span", { class: "sujet-titre", textContent: s.titre }), badge),
    h("div", { class: "row-actions" },
      bouton({ ico: "plus", onclick: () => actionNouveauSujet(d, s), title: "Ajouter un sous-sujet", edit: true })));
  glisserSujet(ligne, s);
  if (!ouvert) return [ligne];
  const sous = h("div", { class: "sous-sujets" });
  for (const n of enfants) sous.append(...lignesSujet(d, n));
  return [ligne, sous];
}

// ---------- Glisser-déposer des sujets dans l'arbre ----------

let sujetGlisse = null; // id du sujet en cours de déplacement
let domaineGlisse = null; // id du domaine en cours de déplacement
const peutGlisserSujet = () => !enEdition() && !lectureSeule();

function effacerMarquesSujet() {
  document.querySelectorAll(".drop-avant, .drop-apres, .drop-dans").forEach((el) => el.classList.remove("drop-avant", "drop-apres", "drop-dans"));
}

/** Fin d'un glisser dans l'arbre. Appelée aussi au dépôt : la ligne glissée est redessinée et n'envoie alors pas « dragend ». */
function finGlisserArbre() {
  sujetGlisse = null;
  domaineGlisse = null;
  document.querySelector("#tree .glisse")?.classList.remove("glisse");
  document.body.classList.remove("glisse-sujet");
  effacerMarquesSujet();
}

/** Où déposer sur la ligne d'un sujet : haut = avant, bas = après, milieu = dedans (sous-sujet). */
function zoneDepot(e, ligne) {
  const r = ligne.getBoundingClientRect();
  const y = (e.clientY - r.top) / r.height;
  return y < 0.3 ? "avant" : y > 0.7 ? "apres" : "dans";
}

/** Ligne de sujet : on peut la glisser, et déposer un autre sujet avant, après ou dedans. */
function glisserSujet(ligne, s) {
  if (!peutGlisserSujet()) return;
  ligne.draggable = true;
  ligne.title = "Glisser pour déplacer (haut / bas : avant / après ; milieu : en sous-sujet)";
  ligne.addEventListener("dragstart", (e) => {
    finGlisserArbre();
    sujetGlisse = s.id;
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", s.titre);
    ligne.classList.add("glisse");
    document.body.classList.add("glisse-sujet");
  });
  ligne.addEventListener("dragend", finGlisserArbre);
  ligne.addEventListener("dragover", (e) => {
    if (!sujetGlisse || sujetGlisse === s.id) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    const zone = zoneDepot(e, ligne);
    if (!ligne.classList.contains(`drop-${zone}`)) { effacerMarquesSujet(); ligne.classList.add(`drop-${zone}`); }
  });
  ligne.addEventListener("dragleave", (e) => { if (!ligne.contains(e.relatedTarget)) ligne.classList.remove("drop-avant", "drop-apres", "drop-dans"); });
  ligne.addEventListener("drop", (e) => {
    if (!sujetGlisse || sujetGlisse === s.id) return;
    e.preventDefault();
    const zone = zoneDepot(e, ligne);
    const id = sujetGlisse;
    const parentId = s.parent_id ?? null;
    if (zone === "dans") { state.ouverts.add(s.id); deposerSujet(id, { domaineId: s.domaine_id, parentId: s.id, avant: null }); return; }
    let avant = s.id;
    if (zone === "apres") {
      const freres = state.sujets.filter((x) => x.id !== id && x.domaine_id === s.domaine_id && (x.parent_id ?? null) === parentId).sort(parPos);
      avant = freres[freres.findIndex((x) => x.id === s.id) + 1]?.id ?? null;
    }
    deposerSujet(id, { domaineId: s.domaine_id, parentId, avant });
  });
}

/** Ligne de domaine : on peut la glisser pour changer l'ordre des domaines ; y déposer un sujet le met à la fin de ce domaine. */
function cibleDomaine(ligne, d) {
  if (!peutGlisserSujet()) return;
  ligne.draggable = true;
  ligne.addEventListener("dragstart", (e) => {
    finGlisserArbre();
    domaineGlisse = d.id;
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", d.nom);
    ligne.classList.add("glisse");
  });
  ligne.addEventListener("dragend", finGlisserArbre);
  const moitie = (e) => { const r = ligne.getBoundingClientRect(); return e.clientY < r.top + r.height / 2 ? "avant" : "apres"; };
  ligne.addEventListener("dragover", (e) => {
    if (domaineGlisse && domaineGlisse !== d.id) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      const zone = moitie(e);
      if (!ligne.classList.contains(`drop-${zone}`)) { effacerMarquesSujet(); ligne.classList.add(`drop-${zone}`); }
      return;
    }
    if (!sujetGlisse) return;
    e.preventDefault();
    if (!ligne.classList.contains("drop-dans")) { effacerMarquesSujet(); ligne.classList.add("drop-dans"); }
  });
  ligne.addEventListener("dragleave", (e) => { if (!ligne.contains(e.relatedTarget)) ligne.classList.remove("drop-avant", "drop-apres", "drop-dans"); });
  ligne.addEventListener("drop", (e) => {
    if (domaineGlisse && domaineGlisse !== d.id) {
      e.preventDefault();
      const id = domaineGlisse;
      let avant = d.id;
      if (moitie(e) === "apres") {
        const autres = state.domaines.filter((x) => x.id !== id).sort(parPos);
        avant = autres[autres.findIndex((x) => x.id === d.id) + 1]?.id ?? null;
      }
      deposerDomaine(id, avant);
      return;
    }
    if (!sujetGlisse) return;
    e.preventDefault();
    state.ouverts.add(d.id);
    deposerSujet(sujetGlisse, { domaineId: d.id, parentId: null, avant: null });
  });
}

/** Nouvel ordre des domaines : affiché tout de suite, puis enregistré (retour en arrière si l'enregistrement échoue). */
async function deposerDomaine(id, avant) {
  finGlisserArbre();
  const changements = deplacerDomaine(state.domaines, id, avant);
  if (!changements?.length) return;
  const ancien = state.domaines;
  const positions = new Map(changements.map((c) => [c.id, c.position]));
  state.domaines = state.domaines.map((x) => (positions.has(x.id) ? { ...x, position: positions.get(x.id) } : x));
  renderTree();
  if (!(await run(() => ecriture(() => deplacerDomaines(changements))))) { state.domaines = ancien; renderTree(); }
}

/** Applique le déplacement tout de suite à l'écran, puis l'enregistre (retour en arrière si l'enregistrement échoue). */
async function deposerSujet(id, cible) {
  finGlisserArbre();
  if (enEdition()) { message("Enregistre ou annule la modification en cours avant de déplacer un sujet."); return; }
  const changements = deplacerSujet(state.sujets, id, cible);
  if (changements === null) { message("Impossible : un sujet ne peut pas aller dans lui-même ni dans un de ses sous-sujets."); return; }
  if (!changements.length) return;
  const avant = state.sujets;
  const parId = new Map(changements.map(({ id: cid, ...champs }) => [cid, champs]));
  state.sujets = state.sujets.map((x) => (parId.has(x.id) ? { ...x, ...parId.get(x.id) } : x));
  renderTree();
  memoriserSession();
  const lignes = await run(() => ecriture(() => deplacerSujets(changements)));
  if (!lignes) { state.sujets = avant; renderTree(); return; }
  const aJour = new Map(lignes.map((l) => [l.id, l]));
  state.sujets = state.sujets.map((x) => aJour.get(x.id) ?? x);
  renderTree();
  renderMain();
}

/** Déplie dans l'arbre le domaine et les sujets parents d'un sujet. */
function deplierVers(s) {
  state.ouverts.add(s.domaine_id);
  for (const p of ancetresSujet(state.sujets, s.id)) state.ouverts.add(p.id);
}

async function actionNouveauDomaine() {
  const r = await demanderNomIcone({ titre: "Nouveau domaine", label: "Nom (ex. Kubernetes, Docker, Terraform)", ok: "Créer", placeholder: "Kubernetes" });
  if (!r) return;
  await run(async () => {
    const d = await createDomaine(r.nom, nextPosition(state.domaines), normalizeIcone(r.icone));
    state.domaines.push(d);
    state.ouverts.add(d.id);
    majHorsLigne();
    renderTree();
    renderMain();
  });
}

async function actionModifierDomaine(d) {
  const r = await demanderNomIcone({ titre: "Modifier le domaine", valeur: d.nom, icone: d.icone, ok: "Enregistrer" });
  const icone = normalizeIcone(r?.icone);
  if (!r || (r.nom === d.nom && icone === normalizeIcone(d.icone))) return;
  await run(async () => {
    await updateDomaine(d.id, { nom: r.nom, icone });
    const cur = state.domaines.find((x) => x.id === d.id); // les données ont pu être rechargées entre-temps
    if (cur) Object.assign(cur, { nom: r.nom, icone });
    majHorsLigne();
    renderTree();
    renderMain();
  });
}

async function actionSupprimerDomaine(d) {
  const n = state.sujets.filter((s) => s.domaine_id === d.id).length;
  const ok = await confirmer({
    titre: `Supprimer « ${d.nom} » ?`,
    message: n ? `Ses ${pluriel(n, "sujet")} seront supprimés aussi. Cette action est définitive.` : "Cette action est définitive.",
    ok: "Supprimer", danger: true,
  });
  if (!ok) return;
  const contientCourant = sujetCourant()?.domaine_id === d.id;
  if (contientCourant && !(await peutQuitter())) return;
  await run(async () => {
    await deleteDomaine(d.id);
    state.domaines = state.domaines.filter((x) => x.id !== d.id);
    const retires = new Set(state.sujets.filter((s) => s.domaine_id === d.id).map((s) => s.id));
    state.sujets = state.sujets.filter((s) => !retires.has(s.id));
    state.suivis = state.suivis.filter((x) => !retires.has(x.sujet_id));
    if (contientCourant) { state.courant = null; state.draft = null; }
    majHorsLigne();
    renderTree();
    renderMain();
  });
}

/** Crée un sujet dans le domaine `d`, ou un sous-sujet de `parent`. */
async function actionNouveauSujet(d, parent = null) {
  if (!(await peutQuitter())) return;
  const r = await demanderNomIcone({
    titre: parent ? "Nouveau sous-sujet" : "Nouveau sujet",
    label: `Dans « ${parent ? parent.titre : d.nom} »`, ok: "Créer", placeholder: "Installation d'un environnement de base",
  });
  if (!r) return;
  await run(async () => {
    const freres = state.sujets.filter((s) => s.domaine_id === d.id && (s.parent_id ?? null) === (parent?.id ?? null));
    const s = await createSujet(d.id, r.nom, nextPosition(freres), normalizeIcone(r.icone), parent?.id ?? null);
    state.sujets.push(s);
    majHorsLigne();
    deplierVers(s);
    state.courant = s.id;
    Object.assign(state, { vue: "doc", suivi: null });
    commencerEdition();
    renderTree();
    renderMain();
  });
}

// ---------- Zone principale : lecture ----------

async function ouvrirSujet(id) {
  if (id === state.courant && enEdition()) return; // déjà en cours d'édition
  if (!(await peutQuitter())) return;
  const s = state.sujets.find((x) => x.id === id);
  if (!s) return;
  state.courant = id;
  Object.assign(state, { vue: "doc", suivi: null });
  state.draft = null;
  deplierVers(s);
  message("");
  renderTree();
  renderMain();
}

/** Emoji si une icône est choisie, sinon l'icône SVG par défaut. */
function iconeOu(emoji, defaut, taille, cls = "") {
  const e = normalizeIcone(emoji);
  return e ? h("span", { class: `emoji ${cls}`, textContent: e }) : h("span", { class: cls }, icon(defaut, taille));
}

function crumb(sujet) {
  const d = domaineDe(sujet);
  const fil = h("div", { class: "crumb" }, iconeOu(d?.icone, "folder", 14), h("span", { textContent: d?.nom ?? "" }));
  for (const p of ancetresSujet(state.sujets, sujet.id)) {
    fil.append(h("span", { class: "crumb-sep" }, icon("chevron", 12)),
      h("button", { type: "button", class: "crumb-lien", title: `Ouvrir « ${p.titre} »`, onclick: () => ouvrirSujet(p.id) },
        iconeOu(p.icone, "file", 13), h("span", { textContent: p.titre })));
  }
  return fil;
}

const texteTaches = ({ faites, total }) => `${faites}/${total} tâches faites`;

// Cocher une case enregistre tout de suite. Les enregistrements passent en file pour que des clics
// rapides ne se marchent pas dessus (chacun repart du dernier updated_at connu).
let fileTaches = Promise.resolve();
const etapesConfirmees = new Map(); // id du sujet → étapes telles qu'enregistrées en base

/** Remplace les étapes du sujet en mémoire et les enregistre en file ; en cas d'échec, revient à la version enregistrée. */
function enregistrerEnFile(s, etapes, echec) {
  const id = s.id;
  if (!etapesConfirmees.has(id)) etapesConfirmees.set(id, s.etapes);
  s.etapes = etapes;
  fileTaches = fileTaches.then(async () => {
    const cur = state.sujets.find((x) => x.id === id);
    if (!cur) return;
    try {
      const saved = await saveSujet({ id, updated_at: cur.updated_at, titre: cur.titre, etapes: cur.etapes });
      cur.updated_at = saved.updated_at;
      etapesConfirmees.set(id, saved.etapes);
      majHorsLigne();
    } catch (e) {
      cur.etapes = etapesConfirmees.get(id) ?? cur.etapes;
      message(`${echec} : ${e.message || "erreur inconnue."}`);
      if (!enEdition()) renderMain();
    }
  });
  ecriture(() => fileTaches);
}

function basculer(chemin, li, compteur) {
  const s = sujetCourant();
  if (!s || lectureSeule() || enEdition()) return;
  enregistrerEnFile(s, basculerTache(normalizeEtapes(s.etapes), chemin), "Case non enregistrée");
  // Mise à jour sur place (pas de re-rendu : le focus et la position restent).
  const bloc = trouverPartie(s.etapes, chemin.chemin).blocs[chemin.bloc];
  li.classList.toggle("fait", bloc.items[chemin.item].fait);
  compteur.textContent = `${bloc.items.filter((t) => t.fait).length}/${bloc.items.length}`;
  const meta = document.querySelector(".meta-taches");
  if (meta) meta.textContent = texteTaches(compterTaches(s.etapes));
}

/** Statut changé depuis la lecture : enregistré tout de suite. */
function changerStatutLecture(chemin, statut) {
  const s = sujetCourant();
  if (!s || lectureSeule() || enEdition()) return;
  enregistrerEnFile(s, changerStatut(normalizeEtapes(s.etapes), chemin, statut), "Statut non enregistré");
  renderMain();
}

/** Supprime depuis la lecture une étape (avec ses sous-étapes), ou un seul de ses blocs (`index`), après confirmation. */
async function supprimerLecture(chemin, index = null) {
  const s = sujetCourant();
  if (!s || lectureSeule() || enEdition()) return;
  const cible = () => {
    const e = trouverPartie(normalizeEtapes(s.etapes), chemin);
    return index === null ? e : e?.blocs[index];
  };
  const avant = cible();
  if (!avant) return;
  const numero = numeroDe(chemin);
  const etape = index === null;
  const nom = etape ? `${chemin.length === 1 ? "l'étape" : "la sous-étape"} ${numero}` : "";
  const nbSous = etape ? avant.sousEtapes.length : 0;
  const ok = await confirmer({
    titre: etape ? `Supprimer ${nom} ?` : `Supprimer ce bloc (${TYPES_BLOC[avant.type].nom}) ?`,
    message: etape
      ? `« ${avant.titre || "Sans titre"} » sera supprimée avec ses blocs${nbSous ? ` et ${nbSous > 1 ? `ses ${nbSous} sous-étapes` : "sa sous-étape"}` : ""}. Le reste du sujet ne change pas.`
      : `Seul ce bloc de l'étape ${numero} sera supprimé. Le reste ne change pas.`,
    ok: "Supprimer", danger: true,
  });
  if (!ok || sujetCourant() !== s || enEdition()) return;
  // Le sujet a changé pendant la question (rechargement) : on ne supprime pas autre chose à la place.
  if (JSON.stringify(cible()) !== JSON.stringify(avant)) { message("Le sujet vient de changer : rien n'a été supprimé. Réessaie."); return; }
  if (etape) {
    // Les valeurs « Adapter » par étape sont rangées par numéro, et les numéros changent.
    state.adapterOuvert = false;
    state.adaptations[s.id] = { "": adaptationsSujet()[""] ?? {} };
  }
  message("");
  enregistrerEnFile(s, supprimerPartie(normalizeEtapes(s.etapes), chemin, index), "Suppression non enregistrée");
  renderMain();
}

/** Menu de statut (pastille colorée ; « Statut » discret quand il n'y en a pas). */
function menuStatut(valeur, onchange, disabled = false) {
  const sel = h("select", { class: `statut statut-${valeur || "aucun"}`, title: "Statut de l'étape", disabled });
  sel.setAttribute("aria-label", "Statut de l'étape");
  sel.append(h("option", { value: "", textContent: valeur ? "Aucun statut" : "Statut" }));
  for (const st of STATUTS) sel.append(h("option", { value: st.id, textContent: st.nom }));
  sel.value = valeur || "";
  sel.addEventListener("change", () => onchange(sel.value));
  return sel;
}

const pastilleStatut = (valeur) => (valeur
  ? h("span", { class: `statut statut-${valeur}`, textContent: STATUTS.find((x) => x.id === valeur)?.nom ?? "" })
  : null);

/** Image agrandie dans une fenêtre (clic ou Échap pour fermer) ; `plein` : directement en plein écran. */
function agrandir(url, legende, plein = false) {
  const img = h("img", { src: url, alt: legende || "Capture d'écran" });
  const imagePleinEcran = (e) => {
    e?.stopPropagation();
    img.requestFullscreen?.().catch(() => message("Plein écran indisponible dans ce navigateur.", true));
  };
  const dlg = h("dialog", { class: "lightbox", onclick: () => dlg.close(), onclose: () => dlg.remove() },
    h("div", { class: "lightbox-bar" },
      bouton({ ico: "expand", label: "Plein écran", cls: "sm", onclick: imagePleinEcran }),
      bouton({ ico: "x", title: "Fermer", cls: "sm", onclick: () => dlg.close() })),
    img,
    legende ? h("p", { textContent: legende }) : null);
  // Ouvert directement en plein écran : on ferme tout en quittant le plein écran.
  if (plein) img.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement) dlg.close(); });
  document.body.append(dlg);
  dlg.showModal();
  if (plein) imagePleinEcran();
}

// ---------- Plein écran de la page ----------

const enPleinEcran = () => document.body.classList.contains("plein-ecran");

/** Masque la barre latérale et passe le navigateur en plein écran (Échap pour quitter). */
function basculerPleinEcran() {
  const actif = !enPleinEcran();
  document.body.classList.toggle("plein-ecran", actif);
  if (actif) document.documentElement.requestFullscreen?.().catch(() => {});
  else if (document.fullscreenElement === document.documentElement) document.exitFullscreen().catch(() => {});
  renderMain();
}

function boutonPleinEcran() {
  const actif = enPleinEcran();
  return bouton({
    ico: actif ? "shrink" : "expand", label: actif ? "Quitter" : "Plein écran", cls: "ghost",
    title: actif ? "Quitter le plein écran (Échap)" : "Lire en plein écran", onclick: basculerPleinEcran,
  });
}

/** Au moins une commande du sujet commence par `sudo` (étapes et sous-étapes). */
function aDesSudo(etapes) {
  return etapes.some((e) => e.blocs.some((b) => b.type === "commande" && contientSudo(b.contenu)) || aDesSudo(e.sousEtapes));
}

/** Interrupteur sudo : retire ou remet `sudo` dans les commandes affichées et copiées (pas enregistré). */
function boutonSudo() {
  const avec = !state.sansSudo;
  const b = bouton({
    ico: "terminal", label: avec ? "Avec sudo" : "Sans sudo", cls: `ghost sudo-btn${avec ? "" : " off"}`,
    title: avec ? "Retirer sudo des commandes" : "Remettre sudo dans les commandes",
    onclick: () => { state.sansSudo = avec; renderMain(); },
  });
  b.setAttribute("aria-pressed", String(avec));
  return b;
}

/** Checklist. Dans un suivi, les cases sont celles du suivi (la documentation n'est pas touchée). */
function renderTaches(bloc, chemin, suivi = null) {
  const coches = suivi ? normalizeCoches(suivi.coches) : null;
  const estFait = (t, item) => (suivi ? coches[cleTache(chemin.chemin, chemin.bloc, item)] === true : t.fait);
  const compteur = h("span", { class: "taches-count", textContent: `${bloc.items.filter(estFait).length}/${bloc.items.length}` });
  const liste = h("ul", { class: "taches" });
  bloc.items.forEach((t, item) => {
    const fait = estFait(t, item);
    const li = h("li", { class: fait ? "fait" : "" });
    const cb = h("input", { type: "checkbox", checked: fait, disabled: lectureSeule() || enEdition() });
    if (suivi) {
      const cle = cleTache(chemin.chemin, chemin.bloc, item);
      cb.dataset.cle = `suivi-${cle}`;
      cb.addEventListener("change", () => basculerSuivi(suivi, cle));
    } else cb.addEventListener("change", () => basculer({ ...chemin, item }, li, compteur));
    li.append(h("label", {}, cb, h("span", {}, ...avecCouleurs(t.texte || "(tâche sans texte)", (x) => [x]))));
    liste.append(li);
  });
  return h("div", { class: "bloc checklist" },
    h("div", { class: "checklist-head" }, icon("list", 13), h("span", { textContent: "Checklist" }), compteur),
    bloc.items.length ? liste : h("div", { class: "empty", textContent: "Checklist vide." }));
}

/** Renvoi vers un autre sujet : carte cliquable avec son nom (toujours à jour). */
function renderLien(bloc) {
  const cible = state.sujets.find((s) => s.id === bloc.sujet);
  if (!cible) {
    return h("div", { class: "bloc lien introuvable" }, icon("link", 16),
      h("span", { textContent: "Sujet lié introuvable (il a peut-être été supprimé)." }));
  }
  const sous = cible.parent_id && cible.parent_id === state.courant;
  const chemin = [domaineDe(cible)?.nom, ...ancetresSujet(state.sujets, cible.id).map((p) => p.titre)].filter(Boolean).join(" › ");
  return h("button", { type: "button", class: "bloc lien", title: `Ouvrir « ${cible.titre} »`, onclick: () => ouvrirSujet(cible.id) },
    h("span", { class: "lien-ico" }, iconeOu(cible.icone, "file", 18)),
    h("span", { class: "lien-corps" },
      h("span", { class: "lien-type" }, icon("link", 12), sous ? "Sous-sujet" : "Voir le sujet"),
      h("strong", { class: "lien-titre", textContent: cible.titre }),
      sous || !chemin ? null : h("span", { class: "lien-chemin", textContent: chemin })),
    h("span", { class: "lien-fleche" }, icon("chevron", 16)));
}

/** Liste de tous les sujets (par domaine, sous-sujets en retrait) pour choisir la cible d'un lien. */
function optionsSujets(exclure) {
  const groupes = [];
  for (const d of [...state.domaines].sort(parPos)) {
    const groupe = h("optgroup", { label: d.nom });
    const ajouter = ({ sujet: s, enfants }, niveau) => {
      if (s.id !== exclure) groupe.append(h("option", { value: s.id, textContent: `${"\u00a0\u00a0\u00a0".repeat(niveau)}${niveau ? "↳ " : ""}${s.titre}` }));
      for (const n of enfants) ajouter(n, niveau + 1);
    };
    for (const n of arbreSujets(state.sujets, d.id)) ajouter(n, 0);
    if (groupe.children.length) groupes.push(groupe);
  }
  return groupes;
}

/** Valeurs « Adapter » du sujet affiché, par portée : { "": tout le sujet, "0": étape 1, "0.1": sous-étape 1.2… }. */
const adaptationsSujet = () => state.adaptations[state.courant] ?? {};
/** Valeurs qui s'appliquent à l'étape `chemin` ([] = tout le sujet). */
const valeursAdaptees = (chemin = []) => valeursAdaptation(adaptationsSujet(), chemin);
/** Valeurs choisies dans le panneau de cette portée seulement (sans celles héritées). */
const valeursPropres = (cle) => adaptationsSujet()[cle] ?? {};
const nbValeurs = (valeurs) => Object.values(valeurs).filter((v) => v?.trim()).length;

/** Texte dont les noms à remplacer (nom-appli, nom-cluster…) sont mis en couleur, ou remplacés par la valeur choisie avec « Adapter ». */
function avecVariables(texte, chemin = []) {
  const valeurs = valeursAdaptees(chemin);
  return decouperVariables(texte).map((m) => {
    if (!m.variable) return m.texte;
    const v = valeurs[m.texte]?.trim();
    return v
      ? h("span", { class: "var adaptee", title: `Adapté : ${m.texte} → ${v}`, textContent: v })
      : h("span", { class: "var", title: "À remplacer par ton propre nom (bouton « Adapter »)", textContent: m.texte });
  });
}

/** Texte avec ses mots en couleur ({vert|mot}) ; `rendre` affiche chaque morceau (par défaut : noms à remplacer mis en couleur). */
function avecCouleurs(texte, rendre = avecVariables) {
  return decouperCouleurs(texte).flatMap((m) => (m.couleur ? [h("span", { class: `mot-${m.couleur}` }, ...rendre(m.texte))] : rendre(m.texte)));
}

/** Bouton « Adapter » du sujet (cle "") ou d'une étape (cle "0.1"). */
function boutonAdapter(cle, cls, titre) {
  const nb = nbValeurs(valeursPropres(cle));
  const ouvert = state.adapterOuvert === cle;
  const b = bouton({
    ico: "sliders", label: nb ? `Adapter (${nb})` : "Adapter", cls: `${cls} adapter-btn${ouvert || nb ? " actif" : ""}`,
    title: titre, onclick: () => { state.adapterOuvert = ouvert ? false : cle; renderMain(); },
  });
  b.setAttribute("aria-expanded", String(ouvert));
  return b;
}

/** Retire les valeurs d'une portée (cle) ou de tout le sujet (cle null). */
function reinitialiserAdaptation(cle = null) {
  if (cle === null) delete state.adaptations[state.courant];
  else {
    const tout = { ...adaptationsSujet() };
    delete tout[cle];
    state.adaptations[state.courant] = tout;
  }
  renderMain();
}

/** Change la valeur d'un nom dans une portée, re-rend la page et remet le curseur dans le champ. */
function majAdaptation(cle, variable, champ) {
  const valeurs = { ...valeursPropres(cle) };
  if (champ.value.trim()) valeurs[variable] = champ.value; else delete valeurs[variable];
  state.adaptations[state.courant] = { ...adaptationsSujet(), [cle]: valeurs };
  const { selectionStart: debut, selectionEnd: fin } = champ;
  const cleChamp = champ.dataset.cle;
  renderMain();
  const nouveau = $("content").querySelector(`[data-cle="${cleChamp}"]`);
  if (nouveau) { nouveau.focus({ preventScroll: true }); nouveau.setSelectionRange(debut, fin); }
}

/** Panneau « Adapter » d'une portée : un champ par nom à remplacer, et « Réinitialiser ». */
function panneauAdapter(variables, chemin = []) {
  const cle = cleEtape(chemin);
  const propres = valeursPropres(cle);
  // Valeurs héritées (du sujet ou d'une étape parente), affichées en indication dans les champs vides.
  const heritees = chemin.length ? valeursAdaptees(chemin.slice(0, -1)) : {};
  const portee = chemin.length ? `${chemin.length === 1 ? "l'étape" : "la sous-étape"} ${numeroDe(chemin)}` : "";
  const r = bouton({ ico: "refresh", label: "Réinitialiser", cls: "ghost sm", title: "Remettre les noms d'origine", onclick: () => reinitialiserAdaptation(cle) });
  r.disabled = !nbValeurs(propres);
  return h("section", { class: `adapter${chemin.length ? " adapter-etape" : ""}` },
    h("div", { class: "adapter-head" },
      icon("sliders", 15),
      h("strong", { textContent: chemin.length ? `Adapter ${portee} seulement` : "Adapter tout le sujet" }),
      h("span", {
        class: "adapter-aide",
        textContent: chemin.length
          ? "Ces noms ne changent que dans cette étape et ses sous-étapes. La doc enregistrée ne change pas."
          : "Les commandes affichées et copiées utilisent tes noms. La doc enregistrée ne change pas.",
      }),
      h("div", { class: "spacer" }),
      r,
      bouton({ ico: "x", cls: "ghost sm", title: "Fermer", onclick: () => { state.adapterOuvert = false; renderMain(); } })),
    h("div", { class: "adapter-liste" }, ...variables.map((v, i) => {
      const herite = heritees[v]?.trim();
      const champ = h("input", {
        type: "text", value: propres[v] ?? "", placeholder: herite ? `${herite} (sujet)` : "ta valeur", spellcheck: false, autocomplete: "off",
        oninput: (e) => majAdaptation(cle, v, e.target),
      });
      champ.dataset.cle = `adapter-${cle}-${i}`;
      champ.setAttribute("aria-label", `Remplacer ${v} par`);
      return h("label", { class: "adapter-ligne" }, h("code", { class: `var${propres[v]?.trim() ? " barre" : ""}`, textContent: v }), icon("chevron", 14), champ);
    })));
}

function renderBloc(bloc, chemin, suivi = null) {
  if (bloc.type === "taches") return renderTaches(bloc, chemin, suivi);
  if (bloc.type === "commande") {
    const texte = state.sansSudo ? retirerSudo(bloc.contenu) : bloc.contenu;
    const libelle = h("span", { textContent: "Copier" });
    const copier = h("button", { type: "button", class: "copy", title: "Copier la commande" }, icon("copy", 14), libelle);
    copier.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(cleanCommand(adapterTexte(texte, valeursAdaptees(chemin?.chemin))));
        copier.classList.add("copied");
        copier.firstChild.replaceWith(icon("check", 14));
        libelle.textContent = "Copié";
        setTimeout(() => {
          copier.classList.remove("copied");
          copier.firstChild.replaceWith(icon("copy", 14));
          libelle.textContent = "Copier";
        }, 1500);
      } catch {
        message("Copie impossible : autorisez l'accès au presse-papiers.");
      }
    });
    return h("div", { class: "bloc cmd" },
      h("div", { class: "cmd-head" },
        estExtraitYaml(bloc.contenu)
          ? h("div", { class: "cmd-label yaml", title: "Extrait de fichier : à mettre dans le fichier, pas à coller dans le terminal" }, h("span", { class: "dots" }, h("i"), h("i"), h("i")), icon("file", 13), "yaml · dans un fichier")
          : h("div", { class: "cmd-label" }, h("span", { class: "dots" }, h("i"), h("i"), h("i")), icon("terminal", 13), "shell"),
        copier),
      h("pre", {}, h("code", {}, ...avecVariables(texte, chemin?.chemin))));
  }
  if (bloc.type === "lien") return renderLien(bloc);
  if (bloc.type === "image") {
    const url = imageUrl(bloc.src);
    return h("figure", { class: "bloc image" },
      h("div", { class: "image-cadre" },
        h("button", { type: "button", class: "image-btn", title: "Agrandir", onclick: () => agrandir(url, bloc.legende) },
          h("img", { src: url, alt: bloc.legende || "Capture d'écran", loading: "lazy" })),
        bouton({ ico: "expand", title: "Voir l'image en plein écran", cls: "sm image-fs", onclick: () => agrandir(url, bloc.legende, true) })),
      bloc.legende ? h("figcaption", { textContent: bloc.legende }) : null);
  }
  const contenu = avecCouleurs(bloc.contenu, (t) => avecVariables(t, chemin?.chemin));
  if (bloc.type === "convention") {
    return h("aside", { class: "bloc convention" },
      h("div", { class: "convention-tete" }, icon("building", 14), h("span", { textContent: "Convention" }), h("span", { class: "convention-tag", textContent: "En entreprise" })),
      h("div", { class: "convention-texte" }, ...contenu));
  }
  if (bloc.type === "erreur") {
    return h("aside", { class: "bloc erreur", role: "note" },
      h("div", { class: "erreur-tete" }, icon("alert", 14), h("span", { textContent: "Attention" })),
      h("div", { class: "erreur-texte" }, ...contenu));
  }
  return h("div", { class: "bloc texte" }, ...contenu);
}

/** Cadre d'une astuce : contenu facultatif, hors du déroulé obligatoire. */
function renderAstuce(blocs) {
  return h("aside", { class: "bloc astuce" },
    h("div", { class: "astuce-head" }, icon("bulb", 14), h("span", { textContent: "Astuce" }), h("span", { class: "astuce-tag", textContent: "Facultatif" })),
    ...blocs);
}

function dateFr(iso) {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime())
    ? d.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }) : "";
}

/** En-tête d'un sujet : chemin, icône, titre, outils, résumé, onglets Documentation / Suivis. */
function enTeteSujet(sujet, etapes) {
  const enCours = enEdition();
  const doc = state.vue === "doc";
  const nbCmd = compterCommandes(etapes);
  const taches = compterTaches(etapes);
  const modifieLe = dateFr(sujet.updated_at);
  const sep = () => h("span", { textContent: "·" });
  const icone = normalizeIcone(sujet.icone);
  const boutonIcone = h("button", {
    type: "button", class: `icone-sujet${icone ? "" : " vide"}`, disabled: enCours || lectureSeule(),
    title: icone ? "Changer l'icône" : "Ajouter une icône", onclick: () => actionIconeSujet(sujet),
  }, icone ?? icon("plus", 16));
  boutonIcone.setAttribute("aria-label", boutonIcone.title);
  const nbSuivis = suivisDe(sujet.id).length;
  const variables = enCours ? [] : variablesEtapes(etapes);
  const adapte = Object.values(adaptationsSujet()).some((v) => nbValeurs(v));
  const onglet = (vue, ico, label) => {
    const actif = vue === "doc" ? doc : !doc;
    const b = bouton({ ico, label, cls: `onglet${actif ? " actif" : ""}`, onclick: () => changerVue(vue) });
    b.setAttribute("aria-current", String(actif));
    return b;
  };
  return h("header", { class: "page-head" },
    crumb(sujet),
    h("div", { class: "head-row" },
      h("div", { class: "titre-sujet" }, boutonIcone, h("h1", { textContent: sujet.titre })),
      h("div", { class: "toolbar" },
        variables.length ? boutonAdapter("", "ghost", "Remplacer les noms en rouge (nom-appli, mon-dossier…) par les tiens dans tout le sujet") : null,
        adapte ? bouton({ ico: "refresh", label: "Reset", cls: "ghost", title: "Remettre tous les noms d'origine (sujet et étapes)", onclick: () => reinitialiserAdaptation() }) : null,
        aDesSudo(etapes) ? boutonSudo() : null,
        boutonPleinEcran(),
        enCours || !doc ? null : bouton({ ico: "sub", label: "Sous-sujet", cls: "ghost", title: "Créer un sous-sujet de ce sujet", onclick: () => actionNouveauSujet(domaineDe(sujet), sujet), edit: true }),
        enCours || !doc ? null : bouton({ ico: "pencil", label: "Modifier", title: "Modifier tout le sujet", onclick: () => editer(), edit: true }))),
    h("div", { class: "meta" },
      h("span", { textContent: pluriel(etapes.length, "étape") }), sep(),
      h("span", { textContent: pluriel(nbCmd, "commande") }),
      taches.total && doc ? sep() : null,
      taches.total && doc ? h("span", { class: "meta-taches", textContent: texteTaches(taches) }) : null,
      modifieLe ? sep() : null,
      modifieLe ? h("span", { textContent: `modifié le ${modifieLe}` }) : null),
    state.adapterOuvert === "" && variables.length ? panneauAdapter(variables) : null,
    enCours ? null : h("nav", { class: "onglets" },
      onglet("doc", "file", "Documentation"),
      onglet("suivis", "check", nbSuivis ? `Suivis (${nbSuivis})` : "Suivis")));
}

function renderLecture(sujet) {
  const enCours = enEdition(); // édition d'une seule étape : le reste s'affiche en lecture, depuis le brouillon
  const etapes = enCours ? state.draft.etapes : normalizeEtapes(sujet.etapes);
  const root = h("div", {}, enTeteSujet(sujet, etapes));
  if (!enCours && state.vue === "suivis") { root.append(renderSuivis(sujet, etapes)); return root; }
  if (!enCours && state.vue === "suivi") { root.append(renderSuivi(sujet, etapes)); return root; }
  if (!etapes.length) {
    root.append(h("div", { class: "vide" },
      h("p", { textContent: "Ce sujet est vide." }),
      bouton({ ico: "plus", label: "Ajouter une étape", cls: "primary", onclick: ajouterEtape, edit: true })), barreCopie());
    return root;
  }
  const liste = h("ol", { class: "etapes" });
  etapes.forEach((e, i) => {
    liste.append(h("li", { class: "etape" }, h("div", { class: "num", textContent: i + 1 }), etapeLecture(e, [i])));
  });
  root.append(liste);
  if (!enCours) root.append(bouton({ ico: "plus", label: "Ajouter une étape", cls: "dashed add-etape", onclick: ajouterEtape, edit: true }), barreCopie());
  return root;
}

const cleDe = (chemin) => chemin.map((n, k) => (k ? `s${n}` : `e${n}`)).join("-");
const numeroDe = (chemin) => chemin.map((n) => n + 1).join(".");

/** Contenu d'une étape (ou sous-étape) en lecture, sous-étapes comprises, à tous les niveaux. */
function etapeLecture(etape, chemin) {
  if (memeChemin(chemin, cheminEdite())) return editeurEtape(etape, chemin, null);
  const racine = chemin.length === 1;
  const numero = numeroDe(chemin);
  const enCours = enEdition();
  const variablesEtape = variablesEtapes([etape]);
  const corps = h("div", { class: racine ? "etape-body" : "sous-body" },
    h("div", { class: "titre-row" },
      h(racine ? "h3" : "h4", {}, ...avecVariables(etape.titre || (racine ? `Étape ${numero}` : `Sous-étape ${numero}`), chemin)),
      badgeOptionnel(etape),
      enCours ? pastilleStatut(etape.statut) : menuStatut(etape.statut, (v) => changerStatutLecture(chemin, v), lectureSeule()),
      !enCours && chemin.length < NIVEAUX_MAX
        ? bouton({ ico: "sub", label: "Sous-étape", cls: "ghost sm add-sub", title: `Ajouter une sous-étape dans ${numero}`, onclick: () => ajouterSousEtape(chemin), edit: true })
        : null,
      enCours ? null : bouton({ ico: "pencil", label: "Modifier", cls: "ghost sm add-sub", title: `Modifier ${racine ? "l'étape" : "la sous-étape"} ${numero}`, onclick: () => editer(chemin), edit: true }),
      boutonCopier(etape, chemin),
      enCours ? null : boutonColler(chemin, "ghost sm add-sub"),
      enCours || !variablesEtape.length ? null
        : boutonAdapter(cleEtape(chemin), "ghost sm add-sub", `Remplacer les noms en rouge seulement dans ${racine ? "l'étape" : "la sous-étape"} ${numero} (et ses sous-étapes)`),
      enCours ? null : bouton({ ico: "trash", cls: "ghost sm add-sub danger", title: `Supprimer ${racine ? "l'étape" : "la sous-étape"} ${numero}`, onclick: () => supprimerLecture(chemin), edit: true })),
    !enCours && variablesEtape.length && state.adapterOuvert === cleEtape(chemin) ? panneauAdapter(variablesEtape, chemin) : null,
    ...grouperBlocs(etape.blocs).flatMap((g) => {
      const rendus = g.blocs.map(({ bloc, index }) => {
        const rendu = renderBloc(bloc, { chemin, bloc: index });
        if (enCours) return rendu;
        return h("div", { class: "bloc-lecture" }, rendu,
          bouton({ ico: "trash", cls: "ghost sm danger suppr-bloc", title: "Supprimer ce bloc", onclick: () => supprimerLecture(chemin, index), edit: true }));
      });
      return g.facultatif ? [renderAstuce(rendus)] : rendus;
    }));
  if (etape.sousEtapes.length) {
    const ol = h("ol", { class: "sous-etapes" });
    etape.sousEtapes.forEach((se, k) => {
      const c = [...chemin, k];
      ol.append(h("li", { class: "sous-etape" }, h("div", { class: "sous-num", textContent: numeroDe(c) }), etapeLecture(se, c)));
    });
    corps.append(ol);
  }
  return corps;
}

// ---------- Suivis : une copie à cocher du sujet ----------

const suivisDe = (sujetId) => state.suivis.filter((x) => x.sujet_id === sujetId);
const suiviCourant = () => state.suivis.find((x) => x.id === state.suivi && x.sujet_id === state.courant);
const progression = (sujet, suivi) => progressionSuivi(normalizeEtapes(sujet.etapes), normalizeCoches(suivi.coches));
const termine = (sujet, suivi) => { const p = progression(sujet, suivi); return p.total > 0 && p.faites === p.total; };

function changerVue(vue, suivi = null) {
  if (enEdition()) return;
  Object.assign(state, { vue, suivi });
  message("");
  renderTree();
  renderMain();
}

function barreProgression({ faites, total }) {
  const pct = total ? Math.round((faites / total) * 100) : 0;
  const barre = h("div", { class: `progression${total && faites === total ? " complete" : ""}` }, h("div", { class: "progression-remplie" }));
  barre.firstChild.style.width = `${pct}%`;
  barre.setAttribute("role", "progressbar");
  barre.setAttribute("aria-valuenow", String(pct));
  barre.setAttribute("aria-valuemin", "0");
  barre.setAttribute("aria-valuemax", "100");
  return barre;
}

const texteProgression = ({ faites, total }) => `${faites}/${total} étape${total > 1 ? "s" : ""} validée${faites > 1 ? "s" : ""}`;

function renderSuivis(sujet, etapes) {
  const liste = [...suivisDe(sujet.id)].reverse(); // le plus récent en premier
  const root = h("section", { class: "suivis" },
    h("div", { class: "suivis-head" },
      h("p", { class: "suivis-intro", textContent: "Un suivi est une copie à cocher de ce sujet : chaque étape devient une case à valider pendant que tu suis la doc. La documentation, elle, ne change pas." }),
      bouton({ ico: "plus", label: "Nouveau suivi", cls: "primary", onclick: () => actionNouveauSuivi(sujet), edit: true })));
  if (!etapes.length) root.append(h("div", { class: "empty", textContent: "Ce sujet n'a pas encore d'étape à suivre." }));
  else if (!liste.length) root.append(h("div", { class: "vide" }, h("p", { textContent: "Aucun suivi pour ce sujet." })));
  for (const x of liste) {
    const p = progression(sujet, x);
    const cree = dateFr(x.created_at);
    root.append(h("div", { class: `suivi-carte${termine(sujet, x) ? " termine" : ""}` },
      h("button", { type: "button", class: "suivi-ouvrir", onclick: () => changerVue("suivi", x.id) },
        h("div", { class: "suivi-nom" }, icon(termine(sujet, x) ? "check" : "list", 15), h("strong", { textContent: x.nom })),
        barreProgression(p),
        h("div", { class: "suivi-info", textContent: `${texteProgression(p)}${cree ? ` · créé le ${cree}` : ""}` })),
      h("div", { class: "suivi-actions" },
        bouton({ ico: "pencil", title: "Renommer le suivi", cls: "ghost", onclick: () => actionRenommerSuivi(x), edit: true }),
        bouton({ ico: "trash", title: "Supprimer le suivi", cls: "danger", onclick: () => actionSupprimerSuivi(x), edit: true }))));
  }
  return root;
}

function renderSuivi(sujet, etapes) {
  const x = suiviCourant();
  if (!x) return h("div", { class: "empty", textContent: "Ce suivi n'existe plus." });
  const p = progressionSuivi(etapes, normalizeCoches(x.coches));
  const root = h("section", { class: "suivi" },
    h("div", { class: "suivi-barre" },
      bouton({ ico: "chevron", label: "Tous les suivis", cls: "ghost sm retour", onclick: () => changerVue("suivis") }),
      h("div", { class: "suivi-titre" }, h("strong", { textContent: x.nom }),
        h("span", { class: "suivi-info", textContent: texteProgression(p) })),
      bouton({ ico: "pencil", title: "Renommer le suivi", cls: "ghost", onclick: () => actionRenommerSuivi(x), edit: true }),
      bouton({ ico: "trash", title: "Supprimer le suivi", cls: "danger", onclick: () => actionSupprimerSuivi(x), edit: true })),
    barreProgression(p));
  if (!etapes.length) { root.append(h("div", { class: "empty", textContent: "Ce sujet n'a pas encore d'étape." })); return root; }
  const liste = h("ol", { class: "etapes etapes-suivi" });
  etapes.forEach((e, i) => {
    const fait = normalizeCoches(x.coches)[cleEtape([i])] === true;
    liste.append(h("li", { class: `etape${fait ? " validee" : ""}` }, h("div", { class: "num", textContent: i + 1 }), etapeSuivi(e, [i], x)));
  });
  root.append(liste);
  if (p.total && p.faites === p.total) root.append(h("div", { class: "suivi-fini" }, icon("check", 16), "Toutes les étapes sont validées."));
  return root;
}

/** Étape d'un suivi : une case à cocher devant le titre, contenu de la doc en lecture seule. */
function etapeSuivi(etape, chemin, suivi) {
  const racine = chemin.length === 1;
  const numero = numeroDe(chemin);
  const cle = cleEtape(chemin);
  const fait = normalizeCoches(suivi.coches)[cle] === true;
  const cb = h("input", { type: "checkbox", checked: fait, disabled: lectureSeule() });
  cb.dataset.cle = `suivi-${cle}`;
  cb.setAttribute("aria-label", `Valider ${racine ? "l'étape" : "la sous-étape"} ${numero}`);
  cb.addEventListener("change", () => basculerSuivi(suivi, cle));
  const corps = h("div", { class: `${racine ? "etape-body" : "sous-body"}${fait ? " validee" : ""}` },
    h("label", { class: "titre-row suivi-case" }, cb,
      h(racine ? "h3" : "h4", {}, ...avecVariables(etape.titre || (racine ? `Étape ${numero}` : `Sous-étape ${numero}`), chemin)), badgeOptionnel(etape)),
    ...grouperBlocs(etape.blocs).flatMap((g) => {
      const rendus = g.blocs.map(({ bloc, index }) => renderBloc(bloc, { chemin, bloc: index }, suivi));
      return g.facultatif ? [renderAstuce(rendus)] : rendus;
    }));
  if (etape.sousEtapes.length) {
    const ol = h("ol", { class: "sous-etapes" });
    etape.sousEtapes.forEach((se, k) => {
      const c = [...chemin, k];
      ol.append(h("li", { class: "sous-etape" }, h("div", { class: "sous-num", textContent: numeroDe(c) }), etapeSuivi(se, c, suivi)));
    });
    corps.append(ol);
  }
  return corps;
}

// Les cases d'un suivi s'enregistrent tout de suite, en file (la dernière écriture gagne).
let fileSuivis = Promise.resolve();
const cochesConfirmees = new Map(); // id du suivi → coches enregistrées
const cochesLocales = new Map(); // id du suivi → coches pas encore confirmées par la base (gardées si on recharge)

function basculerSuivi(suivi, cle) {
  const id = suivi.id;
  const actuel = state.suivis.find((x) => x.id === id); // les données ont pu être rechargées depuis l'affichage
  if (lectureSeule() || !actuel) return;
  if (!cochesConfirmees.has(id)) cochesConfirmees.set(id, normalizeCoches(actuel.coches));
  actuel.coches = basculerCoche(normalizeCoches(actuel.coches), cle);
  cochesLocales.set(id, actuel.coches);
  focusApres = `suivi-${cle}`;
  renderTree();
  renderMain();
  fileSuivis = fileSuivis.then(async () => {
    const cur = state.suivis.find((x) => x.id === id);
    if (!cur) return;
    try {
      const envoyees = cur.coches;
      const saved = await saveCoches(id, envoyees);
      cochesConfirmees.set(id, normalizeCoches(saved.coches));
      if (cochesLocales.get(id) === envoyees) cochesLocales.delete(id); // rien de plus récent en attente
      const apres = state.suivis.find((x) => x.id === id);
      if (apres) apres.updated_at = saved.updated_at;
    } catch (e) {
      cochesLocales.delete(id);
      const apres = state.suivis.find((x) => x.id === id);
      if (apres) apres.coches = cochesConfirmees.get(id) ?? apres.coches;
      message(`Case non enregistrée : ${e.message || "erreur inconnue."}`);
      renderTree();
      renderMain();
    }
  });
}

async function actionNouveauSuivi(sujet) {
  const nom = await demanderTexte({
    titre: "Nouveau suivi", label: `Copie à cocher de « ${sujet.titre} »`, ok: "Créer",
    valeur: `${sujet.titre} — ${new Date().toLocaleDateString("fr-FR")}`,
  });
  if (!nom) return;
  await run(async () => {
    const x = await createSuivi(sujet.id, nom);
    state.suivis.push(x);
    Object.assign(state, { vue: "suivi", suivi: x.id });
    renderTree();
    renderMain();
  });
}

async function actionRenommerSuivi(x) {
  const nom = await demanderTexte({ titre: "Renommer le suivi", valeur: x.nom, ok: "Renommer" });
  if (!nom || nom === x.nom) return;
  await run(async () => {
    await renameSuivi(x.id, nom);
    const cur = state.suivis.find((y) => y.id === x.id);
    if (cur) cur.nom = nom;
    renderMain();
  });
}

async function actionSupprimerSuivi(x) {
  const ok = await confirmer({ titre: `Supprimer « ${x.nom} » ?`, message: "Les cases cochées de ce suivi seront perdues. La documentation du sujet n'est pas touchée.", ok: "Supprimer", danger: true });
  if (!ok) return;
  await run(async () => {
    await fileSuivis;
    await deleteSuivi(x.id);
    state.suivis = state.suivis.filter((y) => y.id !== x.id);
    if (state.suivi === x.id) Object.assign(state, { vue: "suivis", suivi: null });
    renderTree();
    renderMain();
  });
}

/** Change l'icône du sujet (enregistrée tout de suite). */
async function actionIconeSujet(sujet) {
  if (enEdition()) return;
  const r = await demanderNomIcone({ titre: "Icône du sujet", label: sujet.titre, icone: sujet.icone, ok: "Enregistrer", nom: false });
  const icone = normalizeIcone(r?.icone);
  if (!r || icone === normalizeIcone(sujet.icone)) return;
  await run(async () => {
    await fileTaches; // les cases en cours d'enregistrement d'abord (même updated_at)
    const saved = await setIconeSujet(sujet.id, icone);
    const cur = state.sujets.find((x) => x.id === sujet.id); // les données ont pu être rechargées entre-temps
    if (cur) Object.assign(cur, { icone: saved.icone, updated_at: saved.updated_at });
    etapesConfirmees.delete(sujet.id);
    renderTree();
    renderMain();
  });
}

/** Ajoute une étape (passe en édition si besoin) et place le curseur dans son titre. */
async function ajouterEtape() {
  if (!enEdition()) {
    await fileTaches;
    if (!sujetCourant() || enEdition()) return;
    commencerEdition();
    state.focusChemin = [state.draft.etapes.length];
  }
  state.draft.etapes.push({ titre: "", blocs: [], sousEtapes: [] });
  focusApres = `e${state.draft.etapes.length - 1}`;
  renderMain();
}

/** Badge « Optionnel » à côté du titre d'une étape optionnelle (astuce). */
function badgeOptionnel(etape) {
  return etape.optionnel ? h("span", { class: "badge-optionnel", title: "Étape facultative : astuce, pas obligatoire" }, icon("bulb", 12), "Optionnel") : null;
}

/** Bascule « Optionnel » d'une étape en édition. */
function basculeOptionnel(etape) {
  const b = bouton({
    ico: "bulb", label: "Optionnel", cls: `ghost sm astuce-btn${etape.optionnel ? " actif" : ""}`,
    title: etape.optionnel ? "Optionnelle : cliquer pour la rendre obligatoire" : "Marquer comme optionnelle (astuce)",
    onclick: () => { if (etape.optionnel) delete etape.optionnel; else etape.optionnel = true; renderMain(); },
  });
  b.setAttribute("aria-pressed", String(etape.optionnel === true));
  return b;
}

/** Ajoute une sous-étape dans l'étape `chemin` (passe en édition si besoin). */
async function ajouterSousEtape(chemin, optionnel = false) {
  if (!enEdition()) {
    await fileTaches;
    if (!sujetCourant() || enEdition()) return;
    commencerEdition();
    const p = trouverPartie(state.draft.etapes, chemin);
    state.focusChemin = p ? [...chemin, p.sousEtapes.length] : null;
  }
  const parent = trouverPartie(state.draft.etapes, chemin);
  if (!parent || chemin.length >= NIVEAUX_MAX) return;
  parent.sousEtapes.push({ titre: "", blocs: [], sousEtapes: [], ...(optionnel ? { optionnel: true } : {}) });
  focusApres = `${cleDe(chemin)}-s${parent.sousEtapes.length - 1}`;
  renderMain();
}

// ---------- Copier / coller une étape (blocs et sous-étapes compris) ----------

const titreCopie = () => state.etapeCopiee?.etape.titre || "Sans titre";

/** La copie tient-elle sous `chemin` (null = à la racine) sans dépasser NIVEAUX_MAX ? */
const copieTient = (chemin) => !!state.etapeCopiee && (chemin?.length ?? 0) + profondeurEtape(state.etapeCopiee.etape) <= NIVEAUX_MAX;

/** Copie l'étape (pour la coller dans l'appli) et son texte dans le presse-papiers. */
async function copierEtape(etape, chemin) {
  const copie = structuredClone(etape);
  state.etapeCopiee = { etape: copie, sujet: sujetCourant()?.titre ?? "" };
  const pourTexte = state.sansSudo
    ? { ...copie, blocs: copie.blocs.map((b) => (b.type === "commande" ? { ...b, contenu: retirerSudo(b.contenu) } : b)) }
    : copie;
  try {
    await navigator.clipboard.writeText(texteEtape(pourTexte, numeroDe(chemin), (id) => state.sujets.find((s) => s.id === id)?.titre ?? null));
  } catch { /* presse-papiers refusé : la copie interne suffit */ }
  renderMain();
  message(`« ${titreCopie()} » copiée (avec tout son contenu). Colle-la avec « Coller » : à la fin d'un sujet ou en sous-étape.`, true);
}

/** Colle l'étape copiée à la fin du sujet (`chemin` null) ou en dernière sous-étape de `chemin`. */
async function collerEtape(chemin = null) {
  if (!state.etapeCopiee) return;
  if (!copieTient(chemin)) { message(`Trop de niveaux : on ne peut pas coller « ${titreCopie()} » ici (${NIVEAUX_MAX} niveaux au maximum).`); return; }
  const listeDe = () => (chemin ? trouverPartie(state.draft.etapes, chemin)?.sousEtapes : state.draft.etapes);
  if (!enEdition()) {
    await fileTaches;
    if (!sujetCourant() || enEdition()) return;
    commencerEdition();
    const l = listeDe();
    state.focusChemin = l ? [...(chemin ?? []), l.length] : null;
  }
  const liste = listeDe();
  if (!liste) return;
  liste.push(structuredClone(state.etapeCopiee.etape));
  focusApres = chemin ? `${cleDe(chemin)}-s${liste.length - 1}` : `e${liste.length - 1}`;
  renderMain();
  message(`« ${titreCopie()} » collée. Pense à enregistrer.`, true);
}

function boutonCopier(etape, chemin) {
  const quoi = chemin.length === 1 ? "l'étape" : "la sous-étape";
  return bouton({
    ico: "copy", label: "Copier", cls: "ghost sm add-sub",
    title: `Copier ${quoi} ${numeroDe(chemin)} avec tout son contenu (blocs et sous-étapes)`,
    onclick: () => copierEtape(etape, chemin),
  });
}

/** « Coller » en sous-étape de `chemin` : seulement s'il y a une copie et qu'elle tient. */
function boutonColler(chemin, cls) {
  if (!copieTient(chemin)) return null;
  return bouton({
    ico: "paste", label: "Coller", cls,
    title: `Coller « ${titreCopie()} » en sous-étape de ${numeroDe(chemin)}`,
    onclick: () => collerEtape(chemin), edit: true,
  });
}

/** Rappel de l'étape copiée, avec « Coller à la fin » et « Oublier ». */
function barreCopie() {
  const c = state.etapeCopiee;
  if (!c) return ""; // "" et pas null : Element.append(null) afficherait « null »
  return h("div", { class: "barre-copie" },
    icon("paste"),
    h("span", { class: "barre-copie-texte" }, "Étape copiée : ", h("b", { textContent: `« ${titreCopie()} »` }),
      c.sujet ? ` (de « ${c.sujet} »)` : ""),
    h("div", { class: "spacer" }),
    bouton({ ico: "paste", label: "Coller à la fin", cls: "sm", onclick: () => collerEtape(null), edit: true }),
    bouton({ ico: "x", cls: "ghost sm", title: "Oublier l'étape copiée", onclick: () => { state.etapeCopiee = null; message(""); renderMain(); } }));
}

function renderAccueil() {
  const nbCmd = state.sujets.reduce((n, s) => n + compterCommandes(normalizeEtapes(s.etapes)), 0);
  const vide = !state.domaines.length;
  return h("div", { class: "welcome" },
    h("div", { class: "welcome-logo", textContent: ">_" }),
    h("h1", { textContent: vide ? "Bienvenue dans Ops" : "Ops" }),
    h("p", {
      textContent: vide
        ? "Crée un domaine (Kubernetes, Docker…), puis des sujets avec leurs étapes et leurs commandes prêtes à copier."
        : "Choisis un sujet dans la barre latérale, ou cherche une commande.",
    }),
    vide ? null : h("div", { class: "stats" },
      h("div", { class: "stat" }, h("b", { textContent: state.domaines.length }), h("span", { textContent: "domaines" })),
      h("div", { class: "stat" }, h("b", { textContent: state.sujets.length }), h("span", { textContent: "sujets" })),
      h("div", { class: "stat" }, h("b", { textContent: nbCmd }), h("span", { textContent: "commandes" }))),
    vide ? bouton({ ico: "plus", label: "Nouveau domaine", cls: "primary", onclick: actionNouveauDomaine, edit: true }) : null,
    h("div", { class: "hint" }, "Astuce : ", h("kbd", { textContent: "Ctrl K" }), " pour rechercher partout."));
}

// ---------- Zone principale : édition ----------

function commencerEdition() {
  const s = sujetCourant();
  state.draft = { id: s.id, updated_at: s.updated_at, titre: s.titre, etapes: structuredClone(normalizeEtapes(s.etapes)) };
  state.original = JSON.stringify(state.draft);
}

/** Passe en édition une fois les cases cochées enregistrées (sinon le brouillon partirait d'un updated_at périmé). */
async function editer(chemin = null) {
  await fileTaches;
  if (!sujetCourant() || enEdition()) return;
  Object.assign(state, { vue: "doc", suivi: null });
  commencerEdition();
  state.focusChemin = chemin;
  if (chemin) focusApres = cleDe(chemin);
  renderMain();
}

// ---------- Images ----------

/** Réduit une image (≤ 1600 px de large) en WebP, sinon JPEG. */
async function compresserImage(fichier) {
  const bmp = await createImageBitmap(fichier);
  const echelle = Math.min(1, 1600 / bmp.width);
  const c = h("canvas", { width: Math.round(bmp.width * echelle), height: Math.round(bmp.height * echelle) });
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  const versBlob = (type) => new Promise((ok) => c.toBlob(ok, type, 0.85));
  const webp = await versBlob("image/webp");
  return webp?.type === "image/webp" ? webp : versBlob("image/jpeg");
}

/** Compresse, envoie et ajoute les images à la fin des blocs donnés (étape du brouillon). */
async function ajouterImages(fichiers, blocs) {
  const images = [...fichiers].filter((f) => f.type.startsWith("image/"));
  if (!images.length || lectureSeule()) return;
  const id = state.draft?.id;
  message(images.length > 1 ? `Envoi de ${images.length} images…` : "Envoi de l'image…", true);
  try {
    for (const f of images) {
      const src = await uploadImage(await compresserImage(f), id);
      blocs.push({ type: "image", src, legende: "" });
    }
    message("");
  } catch (e) {
    message(e.message || "Impossible d'envoyer l'image.");
  }
  if (enEdition() && state.draft.id === id) renderMain();
}

/** Blocs de l'étape éditée où se trouve l'élément (sinon de l'étape éditée seule). */
function blocsCibles(el) {
  const carte = el?.closest?.("[data-chemin]");
  const chemin = carte ? carte.dataset.chemin.split(",").map(Number) : cheminEdite();
  return chemin ? trouverPartie(state.draft.etapes, chemin)?.blocs : undefined;
}

let focusApres = null; // data-cle du champ à focaliser après le prochain rendu

function remplacer(arr, nouveau) { arr.splice(0, arr.length, ...nouveau); }

/** Boutons ↑ ↓ 🗑 d'un élément (liste = tableau parent, i = index). */
function actions(liste, i, confirmation) {
  return h("div", { class: "actions" },
    bouton({ ico: "up", title: "Monter", onclick: () => { remplacer(liste, moveItem(liste, i, -1)); renderMain(); } }),
    bouton({ ico: "down", title: "Descendre", onclick: () => { remplacer(liste, moveItem(liste, i, 1)); renderMain(); } }),
    bouton({
      ico: "trash", title: "Supprimer", cls: "danger",
      onclick: async () => {
        if (await confirmer({ ...confirmation, ok: "Supprimer", danger: true })) { liste.splice(i, 1); renderMain(); }
      },
    }));
}

/** Zone de texte qui s'agrandit avec son contenu. */
function autoTaille(zone) {
  const ajuster = () => { zone.style.height = "auto"; zone.style.height = `${zone.scrollHeight + 2}px`; };
  zone.addEventListener("input", ajuster);
  requestAnimationFrame(ajuster);
  return zone;
}

/** Marque un champ pour pouvoir le focaliser après un re-rendu. */
function champCle(el, cle) { el.dataset.cle = cle; return el; }

const TYPES_BLOC = {
  texte: { ico: "text", nom: "Texte" },
  convention: { ico: "building", nom: "Convention" },
  erreur: { ico: "alert", nom: "Erreur" },
  commande: { ico: "terminal", nom: "Commande" },
  taches: { ico: "list", nom: "Checklist" },
  image: { ico: "image", nom: "Image" },
  lien: { ico: "link", nom: "Lien vers un sujet" },
};

/** Éditeur d'une checklist : Entrée ajoute une tâche, Retour arrière sur une tâche vide la retire. */
function editeurTaches(bloc, cle) {
  const zone = h("div", { class: "taches-edit" });
  const ajouter = (index) => { bloc.items.splice(index, 0, { texte: "", fait: false }); focusApres = `${cle}-${index}`; renderMain(); };
  bloc.items.forEach((t, idx) => {
    const champ = champCle(h("input", { value: t.texte, placeholder: "Tâche à faire…", oninput: (e) => { t.texte = e.target.value; } }), `${cle}-${idx}`);
    champ.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); ajouter(idx + 1); }
      else if (e.key === "Backspace" && !champ.value && bloc.items.length > 1) {
        e.preventDefault();
        bloc.items.splice(idx, 1);
        focusApres = `${cle}-${Math.max(0, idx - 1)}`;
        renderMain();
      }
    });
    zone.append(h("div", { class: `tache-edit${t.fait ? " fait" : ""}` },
      h("input", { type: "checkbox", checked: t.fait, title: "Fait", onchange: (e) => { t.fait = e.target.checked; e.target.parentElement.classList.toggle("fait", t.fait); } }),
      champ,
      bouton({ ico: "x", title: "Retirer la tâche", cls: "danger", onclick: () => { bloc.items.splice(idx, 1); renderMain(); } })));
  });
  zone.append(bouton({ ico: "plus", label: "Tâche", cls: "dashed sm", onclick: () => ajouter(bloc.items.length) }));
  return zone;
}

// ---------- Glisser-déposer des blocs (mode édition) ----------

let blocGlisse = null; // { chemin, index } du bloc en cours de déplacement
let depot = null; // { el, cls } : repère affiché à l'endroit du dépôt

function marquerDepot(el, cls) {
  if (depot?.el === el && depot.cls === cls) return;
  depot?.el.classList.remove(depot.cls);
  el.classList.add(cls);
  depot = { el, cls };
}

function finGlisser() {
  depot?.el.classList.remove(depot.cls);
  depot = null;
  blocGlisse = null;
  document.querySelector(".bloc-edit.glisse")?.classList.remove("glisse");
  document.body.classList.remove("glisse-bloc");
}

// Pendant un glisser, la page défile toute seule près du haut ou du bas de la zone de lecture.
document.addEventListener("dragover", (e) => {
  if (!blocGlisse) return;
  const r = $("main").getBoundingClientRect();
  const bord = 80;
  if (e.clientY > r.bottom - bord) $("main").scrollTop += 16;
  else if (e.clientY < r.top + bord) $("main").scrollTop -= 16;
});

/** Dépose le bloc glissé dans l'étape `chemin`, à la position `position` (liste telle qu'affichée). */
function deposerBloc(chemin, position) {
  const de = blocGlisse;
  finGlisser();
  if (!de || !state.draft) return;
  state.draft.etapes = deplacerBloc(state.draft.etapes, de, { chemin, position });
  renderMain();
}

/** Poignée ⋮⋮ d'un bloc : on la saisit pour glisser le bloc ailleurs (même étape ou autre étape). */
function poigneeBloc(el, chemin, index) {
  const p = h("span", { class: "poignee", title: "Glisser pour déplacer le bloc", draggable: true }, icon("grip", 16));
  p.setAttribute("aria-hidden", "true"); // au clavier : boutons Monter / Descendre
  p.addEventListener("dragstart", (e) => {
    blocGlisse = { chemin, index };
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("application/x-ops-bloc", String(index));
    e.dataTransfer.setDragImage(el, 24, 16);
    requestAnimationFrame(() => { el.classList.add("glisse"); document.body.classList.add("glisse-bloc"); });
  });
  p.addEventListener("dragend", finGlisser);
  return p;
}

/** Fait d'un bloc une cible de dépôt : moitié haute = avant, moitié basse = après. */
function cibleBloc(el, chemin, index) {
  const avant = (e) => { const r = el.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; };
  el.addEventListener("dragover", (e) => {
    if (!blocGlisse) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "move";
    marquerDepot(el, avant(e) ? "drop-avant" : "drop-apres");
  });
  el.addEventListener("drop", (e) => {
    if (!blocGlisse) return;
    e.preventDefault();
    e.stopPropagation();
    deposerBloc(chemin, avant(e) ? index : index + 1);
  });
}

/** Pastilles qui mettent en couleur la sélection (ou le mot sous le curseur) du dernier champ utilisé dans le bloc `el`. */
function paletteMots(el) {
  let champ = null;
  const estTexte = (x) => x.matches("textarea, input:not([type=checkbox])");
  el.addEventListener("focusin", (e) => { if (estTexte(e.target)) champ = e.target; });
  const colorier = (couleur) => {
    const cible = champ?.isConnected ? champ : [...el.querySelectorAll("textarea, input")].find(estTexte);
    if (!cible) return;
    const r = colorierTexte(cible.value, cible.selectionStart, cible.selectionEnd, couleur);
    cible.focus();
    if (!r) { message("Sélectionne d'abord le mot à mettre en couleur.", true); return; }
    // insertText garde l'annulation (Ctrl+Z) du navigateur et déclenche « input ».
    cible.select();
    if (!document.execCommand("insertText", false, r.texte)) { cible.value = r.texte; cible.dispatchEvent(new Event("input", { bubbles: true })); }
    cible.setSelectionRange(r.debut, r.fin);
  };
  const pastille = (id, nom, titre) => {
    const b = h("button", { type: "button", class: `pastille-mot${id ? ` mot-${id}` : " sans"}`, title: titre, onclick: () => colorier(id) }, id ? null : icon("x", 10));
    b.addEventListener("mousedown", (e) => e.preventDefault()); // garde la sélection dans le champ
    b.setAttribute("aria-label", titre);
    return b;
  };
  const zone = h("div", { class: "palette-mots", role: "group" },
    ...COULEURS_MOT.map((c) => pastille(c.id, c.nom, `Mettre la sélection en ${c.nom.toLowerCase()}`)),
    pastille(null, "", "Retirer la couleur"));
  zone.setAttribute("aria-label", "Couleur des mots");
  return zone;
}

function editeurBlocs(blocs, cle, chemin) {
  return blocs.map((bloc, j) => {
    const type = TYPES_BLOC[bloc.type];
    const cleBloc = `${cle}-b${j}`;
    let contenu;
    if (bloc.type === "taches") {
      contenu = editeurTaches(bloc, cleBloc);
    } else if (bloc.type === "lien") {
      const choix = h("select", { class: "lien-choix", title: "Sujet vers lequel renvoyer", onchange: (e) => { bloc.sujet = e.target.value; } }, ...optionsSujets(state.draft?.id));
      if (!state.sujets.some((s) => s.id === bloc.sujet)) choix.prepend(h("option", { value: bloc.sujet, textContent: "(sujet introuvable)" }));
      choix.value = bloc.sujet;
      contenu = champCle(choix, cleBloc);
    } else if (bloc.type === "image") {
      contenu = h("div", { class: "image-edit" },
        h("img", { src: imageUrl(bloc.src), alt: "" }),
        champCle(h("input", { value: bloc.legende, placeholder: "Légende (facultatif)", oninput: (e) => { bloc.legende = e.target.value; } }), cleBloc));
    } else {
      const commande = bloc.type === "commande";
      contenu = champCle(autoTaille(h("textarea", {
        class: commande ? "mono" : "", value: bloc.contenu, spellcheck: !commande, rows: 2,
        placeholder: commande ? "kubectl get pods -A" : bloc.type === "convention" ? "Ce qui se fait en entreprise…" : bloc.type === "erreur" ? "Erreur à éviter et comment la reconnaître…" : "Explication, remarque…",
        oninput: (e) => { bloc.contenu = e.target.value; },
      })), cleBloc);
    }
    // Ancienne marque « facultatif » par bloc : on peut seulement la retirer (les astuces sont des sous-étapes optionnelles).
    const bascule = bloc.facultatif ? bouton({
      ico: "bulb", label: "Astuce", cls: "ghost sm astuce-btn actif",
      title: "Ancienne astuce dans le bloc : cliquer pour la retirer (mets plutôt l'astuce dans une sous-étape optionnelle)",
      onclick: () => { delete bloc.facultatif; renderMain(); },
    }) : null;
    const tete = h("div", { class: "bloc-edit-head" });
    const el = h("div", { class: `bloc-edit${bloc.facultatif ? " facultatif" : ""}` }, tete, contenu);
    tete.append(
      poigneeBloc(el, chemin, j),
      h("span", { class: `chip chip-${bloc.type}` }, icon(type.ico, 12), type.nom),
      ...(["texte", "convention", "erreur", "taches"].includes(bloc.type) ? [paletteMots(el)] : []),
      h("div", { class: "spacer" }),
      ...(bascule ? [bascule] : []),
      actions(blocs, j, { titre: "Supprimer ce bloc ?" }));
    cibleBloc(el, chemin, j);
    return el;
  });
}

/** Boutons d'ajout de blocs (+ un bouton supplémentaire éventuel). */
function adders(blocs, cle, ...extra) {
  const ajouter = (bloc, suffixe = "") => { focusApres = `${cle}-b${blocs.length}${suffixe}`; blocs.push(bloc); renderMain(); };
  return h("div", { class: "adders" },
    bouton({ ico: "text", label: "Texte", cls: "dashed sm", onclick: () => ajouter({ type: "texte", contenu: "" }) }),
    bouton({ ico: "building", label: "Convention", cls: "dashed sm", title: "Pratique qui se fait en entreprise", onclick: () => ajouter({ type: "convention", contenu: "" }) }),
    bouton({ ico: "alert", label: "Erreur", cls: "dashed sm", title: "Erreur ou piège à éviter (affiché en rouge)", onclick: () => ajouter({ type: "erreur", contenu: "" }) }),
    bouton({ ico: "terminal", label: "Commande", cls: "dashed sm", onclick: () => ajouter({ type: "commande", contenu: "" }) }),
    bouton({ ico: "list", label: "Checklist", cls: "dashed sm", onclick: () => ajouter({ type: "taches", items: [{ texte: "", fait: false }] }, "-0") }),
    bouton({
      ico: "image", label: "Image", cls: "dashed sm", title: "Ajouter une image (ou Ctrl+V d'une capture)",
      onclick: () => {
        const choix = h("input", { type: "file", accept: "image/*", multiple: true, onchange: () => ajouterImages(choix.files, blocs) });
        choix.click();
      },
    }),
    bouton({
      ico: "link", label: "Lien", cls: "dashed sm", title: "Renvoyer vers un autre sujet (par ex. un sous-sujet)",
      onclick: () => {
        const autres = state.sujets.filter((s) => s.id !== state.draft?.id);
        if (!autres.length) { message("Aucun autre sujet vers lequel faire un lien."); return; }
        // Par défaut : le premier sous-sujet du sujet édité, sinon le premier autre sujet.
        const cible = autres.filter((s) => s.parent_id === state.draft?.id).sort(parPos)[0] ?? autres[0];
        ajouter({ type: "lien", sujet: cible.id });
      },
    }),
    ...extra);
}

/** Carte d'édition d'une étape (ou sous-étape), sous-étapes comprises, à tous les niveaux. */
function editeurEtape(etape, chemin, liste) {
  const racine = chemin.length === 1;
  const cle = cleDe(chemin);
  const numero = numeroDe(chemin);
  const seule = liste === null; // étape éditée seule, au milieu de la lecture
  const corps = h("div", { class: `${racine ? "etape-body card" : "sous-body card sub"}${seule ? " seule" : ""}` },
    h("div", { class: "etape-head" },
      champCle(h("input", {
        value: etape.titre, placeholder: racine ? `Titre de l'étape ${numero}` : `Titre de la sous-étape ${numero}`,
        oninput: (e) => { etape.titre = e.target.value; },
      }), cle),
      menuStatut(etape.statut, (v) => { if (v) etape.statut = v; else delete etape.statut; renderMain(); }),
      basculeOptionnel(etape),
      boutonCopier(etape, chemin),
      seule ? null : actions(liste, chemin.at(-1), {
        titre: racine ? "Supprimer cette étape ?" : "Supprimer cette sous-étape ?",
        message: `« ${etape.titre || "Sans titre"} » et tout son contenu (sous-étapes comprises) seront retirés du brouillon.`,
      })),
    ...editeurBlocs(etape.blocs, cle, chemin),
    adders(etape.blocs, cle, chemin.length < NIVEAUX_MAX
      ? bouton({ ico: "sub", label: "Sous-étape", cls: "dashed sm", onclick: () => ajouterSousEtape(chemin) })
      : null,
    chemin.length < NIVEAUX_MAX
      ? bouton({ ico: "bulb", label: "Astuce", cls: "dashed sm", title: "Ajouter une astuce : une sous-étape marquée « Optionnel »", onclick: () => ajouterSousEtape(chemin, true) })
      : null,
    boutonColler(chemin, "dashed sm")));
  if (etape.sousEtapes.length) {
    const ol = h("ol", { class: "sous-etapes" });
    etape.sousEtapes.forEach((se, k) => {
      const c = [...chemin, k];
      ol.append(h("li", { class: "sous-etape" }, h("div", { class: "sous-num", textContent: numeroDe(c) }), editeurEtape(se, c, etape.sousEtapes)));
    });
    corps.append(ol);
  }
  corps.dataset.chemin = chemin.join(",");
  // Bloc glissé sur l'étape, hors des blocs : il va à la fin de l'étape (repère sur la barre d'ajout).
  const barreAjout = corps.querySelector(":scope > .adders");
  corps.addEventListener("dragover", (e) => {
    if (blocGlisse) { e.preventDefault(); e.stopPropagation(); marquerDepot(barreAjout, "drop-fin"); return; }
    if (e.dataTransfer?.types.includes("Files")) { e.preventDefault(); e.stopPropagation(); }
  });
  corps.addEventListener("drop", (e) => {
    if (blocGlisse) { e.preventDefault(); e.stopPropagation(); deposerBloc(chemin, etape.blocs.length); return; }
    if (!e.dataTransfer?.files.length) return;
    e.preventDefault();
    e.stopPropagation();
    ajouterImages(e.dataTransfer.files, etape.blocs);
  });
  if (seule) corps.append(barreEdition(`Modification de ${racine ? "l'étape" : "la sous-étape"} ${numero}`));
  return corps;
}

/** Barre Annuler / Enregistrer du brouillon. */
function barreEdition(texte) {
  return h("div", { class: "save-bar" },
    h("span", { class: "save-hint", textContent: texte }),
    h("div", { class: "spacer" }),
    bouton({
      label: "Annuler", cls: "ghost",
      onclick: async () => {
        if (!(await peutQuitter())) return;
        state.draft = null;
        renderMain();
      },
    }),
    enregistrerBtn());
}

function renderEdition() {
  const dr = state.draft;
  const s = sujetCourant();
  const root = h("div", {});
  root.append(h("header", { class: "page-head" },
    crumb(s),
    h("div", { class: "head-row" },
      h("input", {
        class: "titre-input", value: dr.titre, placeholder: "Titre du sujet",
        oninput: (e) => { dr.titre = e.target.value; },
      }),
      h("div", { class: "toolbar" }, bouton({ ico: "trash", label: "Supprimer le sujet", cls: "danger", onclick: actionSupprimerSujet, edit: true })))));

  const liste = h("ol", { class: "etapes" });
  dr.etapes.forEach((etape, i) => {
    liste.append(h("li", { class: "etape" }, h("div", { class: "num", textContent: i + 1 }), editeurEtape(etape, [i], dr.etapes)));
  });
  root.append(liste);
  root.append(bouton({ ico: "plus", label: "Ajouter une étape", cls: "dashed add-etape", onclick: ajouterEtape }), barreCopie());
  root.append(barreEdition("Mode édition"));
  return root;
}

/** Reste actif tant que le navigateur est en ligne : l'échec éventuel s'affiche à l'enregistrement (brouillon conservé). */
function enregistrerBtn() {
  const b = bouton({ ico: "check", label: "Enregistrer", onclick: actionEnregistrer, cls: "primary" });
  b.disabled = !navigator.onLine;
  return b;
}

async function actionEnregistrer() {
  const dr = state.draft;
  const titre = dr.titre.trim();
  if (!titre) { message("Le titre du sujet ne peut pas être vide."); return; }
  await run(async () => {
    const saved = await saveSujet({ id: dr.id, updated_at: dr.updated_at, titre, etapes: dr.etapes });
    const i = state.sujets.findIndex((x) => x.id === saved.id);
    if (i >= 0) state.sujets[i] = saved; else state.sujets.push(saved);
    state.draft = null;
    majHorsLigne();
    renderTree();
    renderMain();
  });
}

async function actionSupprimerSujet() {
  const s = sujetCourant();
  const nbSous = state.sujets.filter((x) => x.parent_id === s.id).length;
  const ok = await confirmer({
    titre: `Supprimer « ${s.titre} » ?`,
    message: "Le sujet et toutes ses étapes seront supprimés. Cette action est définitive."
      + (nbSous === 1 ? " Son sous-sujet est gardé et remonte d'un niveau." : "")
      + (nbSous > 1 ? ` Ses ${nbSous} sous-sujets sont gardés et remontent d'un niveau.` : ""),
    ok: "Supprimer", danger: true,
  });
  if (!ok) return;
  await run(async () => {
    const parent = s.parent_id ?? null;
    if (nbSous) await remonterSousSujets(s.id, parent);
    await deleteSujet(s.id);
    for (const x of state.sujets) if (x.parent_id === s.id) x.parent_id = parent;
    state.sujets = state.sujets.filter((x) => x.id !== s.id);
    state.suivis = state.suivis.filter((x) => x.sujet_id !== s.id);
    state.courant = null;
    state.draft = null;
    majHorsLigne();
    renderTree();
    renderMain();
  });
}

function renderMain() {
  const yAvant = $("main").scrollTop; // position de la page affichée, avant de remplacer son contenu
  const zone = $("content");
  const s = sujetCourant();
  zone.replaceChildren();
  if (state.vue === "parametres") {
    zone.append(pageParametres({ bouton, apercu: apercuBloc, choisirTheme, fermer: fermerParametres, redessiner: renderMain }));
  } else if (!s) zone.append(state.echecChargement || !state.pret ? h("div") : renderAccueil());
  else {
    // Étape éditée seule devenue introuvable (déplacée, rechargement) : on passe à l'édition complète.
    if (cheminEdite() && !trouverPartie(state.draft.etapes, cheminEdite())) state.focusChemin = null;
    zone.append(enEdition() && !cheminEdite() ? renderEdition() : renderLecture(s));
  }
  if (focusApres) {
    // Case d'un suivi : pas de saut de défilement ; champ d'édition : on l'amène à l'écran.
    zone.querySelector(`[data-cle="${focusApres}"]`)?.focus({ preventScroll: focusApres.startsWith("suivi-") });
    focusApres = null;
  }
  // Nouvelle page affichée (données chargées) : on reprend son défilement mémorisé.
  const page = pageCourante();
  if (state.pret && page !== pageAffichee) {
    if (pageAffichee !== null && !restaurationEnCours) enregistrerDefilement(pageAffichee, yAvant);
    pageAffichee = page;
    restaurerDefilement(page);
  }
  memoriserSession();
}

// ---------- Paramètres ----------

/** Exemple d'un type de bloc, pour la page Paramètres. */
function apercuBloc(id) {
  if (id === "taches") {
    return h("div", { class: "bloc checklist" },
      h("div", { class: "checklist-head" }, icon("list", 13), h("span", { textContent: "Checklist" })),
      h("ul", { class: "taches" }, h("li", {}, h("label", {}, h("input", { type: "checkbox", checked: false }), h("span", { textContent: "Vérifier que le pod tourne" })))));
  }
  const contenu = {
    texte: "Une explication, avec un {vert|mot en couleur} et un {orange|autre}.",
    commande: "kubectl get pods -n default",
    convention: "Les fichiers d'une appli vont dans {bleu|/opt}, pas dans /root.",
    nom: "Remplace nom-appli par le nom de ton appli.",
  }[id];
  return renderBloc({ type: id === "nom" ? "texte" : id, contenu });
}

async function ouvrirParametres() {
  if (state.vue === "parametres") { fermerParametres(); return; }
  if (!(await peutQuitter())) return;
  state.draft = null;
  Object.assign(state, { vueAvant: state.vue, vue: "parametres" });
  message("");
  renderMain();
}

/** Revient à la page ouverte avant les paramètres. */
function fermerParametres() {
  state.vue = state.vueAvant;
  if (state.vue === "suivi" && !suiviCourant()) Object.assign(state, { vue: state.courant ? "suivis" : "doc", suivi: null });
  renderMain();
}

// ---------- Thèmes ----------

function choisirTheme(id) {
  appliquerTheme(id);
  appliquerApparence(); // couleurs de blocs du mode clair ou sombre
  groupeThemes = THEMES.find((t) => t.id === id).groupe;
  renderThemes();
  if (state.vue === "parametres") renderMain();
}

let groupeThemes = THEMES.find((t) => t.id === themeCourant()).groupe; // famille affichée dans la barre latérale

function renderThemes() {
  const zone = $("themes");
  const actuel = themeCourant();
  const onglets = h("div", { class: "themes-onglets" }, ...GROUPES_THEMES.map((g) => {
    const b = h("button", { type: "button", class: "themes-onglet", title: g.aide, textContent: g.nom, onclick: () => { groupeThemes = g.id; renderThemes(); } });
    b.setAttribute("aria-pressed", String(g.id === groupeThemes));
    return b;
  }));
  zone.replaceChildren(onglets);
  for (const t of THEMES.filter((x) => x.groupe === groupeThemes)) {
    const pastille = h("button", {
      type: "button", class: "swatch", title: t.nom, role: "radio",
      onclick: () => choisirTheme(t.id),
    });
    pastille.setAttribute("aria-checked", String(t.id === actuel));
    pastille.setAttribute("aria-label", `Thème ${t.nom}`);
    pastille.style.background = `linear-gradient(135deg, ${t.fond} 50%, ${t.accent} 50%)`;
    zone.append(pastille);
  }
}

// ---------- Export ----------

function exporter() {
  if (state.echecChargement) return;
  const now = new Date();
  const json = JSON.stringify(buildExport(state.domaines, state.sujets, now, state.suivis), null, 2);
  const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  const a = h("a", { href: url, download: exportFilename(now) });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------- Démarrage ----------

initBarre();
$("search-ico").append(icon("search", 15));
$("add-domaine").append(icon("plus"), h("span", { textContent: "Nouveau domaine" }));
$("export").append(icon("download"));
$("parametres").append(icon("gear"));
$("parametres").addEventListener("click", ouvrirParametres);
$("search").addEventListener("input", (e) => { state.requete = e.target.value; renderTree(); });
$("search").addEventListener("keydown", (e) => {
  if (e.key === "Escape") { e.target.value = ""; state.requete = ""; renderTree(); e.target.blur(); }
});
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); $("search").focus(); $("search").select(); }
  // Échap quitte le mode plein écran (si le navigateur ne l'a pas déjà intercepté), sauf dans un champ ou une fenêtre.
  else if (e.key === "Escape" && enPleinEcran() && !document.querySelector("dialog[open]")
    && !e.target.closest?.("input, textarea, select")) basculerPleinEcran();
});
// Plein écran quitté par le navigateur (Échap, F11) : on réaffiche la barre latérale.
let pageEnPleinEcran = false;
document.addEventListener("fullscreenchange", () => {
  if (document.fullscreenElement === document.documentElement) pageEnPleinEcran = true;
  else if (!document.fullscreenElement && pageEnPleinEcran) {
    pageEnPleinEcran = false;
    if (enPleinEcran()) { document.body.classList.remove("plein-ecran"); renderMain(); }
  }
});
$("add-domaine").addEventListener("click", actionNouveauDomaine);
$("export").addEventListener("click", exporter);
window.addEventListener("pagehide", memoriserSession);
// Coller une capture (Ctrl+V) pendant l'édition : dans l'étape où se trouve le curseur.
document.addEventListener("paste", (e) => {
  if (!enEdition()) return;
  const fichiers = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith("image/"));
  if (!fichiers.length) return;
  e.preventDefault();
  const blocs = blocsCibles(document.activeElement);
  if (!blocs) { message("Clique d'abord dans l'étape où mettre l'image, puis Ctrl+V.", true); return; }
  ajouterImages(fichiers, blocs);
});
// Les modifications non enregistrées ne sont pas conservées localement : on prévient avant de quitter.
window.addEventListener("beforeunload", (e) => { if (modifie()) e.preventDefault(); });
// Lien ou URL modifiée à la main (#<id>) : ouvre ce sujet.
window.addEventListener("hashchange", async () => {
  const cible = lireHash();
  if (location.hash.slice(1) === pageCourante()) return;
  if (!(await peutQuitter())) { memoriserSession(); return; }
  if (cible.vue === "parametres") { state.draft = null; Object.assign(state, { vueAvant: state.vue, vue: "parametres" }); renderMain(); return; }
  // Sujet ou suivi pas encore chargé (créé ailleurs depuis) : on relit la base avant d'abandonner.
  const connu = () => cible.sujet && state.sujets.some((x) => x.id === cible.sujet)
    && (cible.vue !== "suivi" || state.suivis.some((x) => x.id === cible.suivi));
  if (cible.sujet && !connu()) await charger({ silencieux: true });
  if (connu()) Object.assign(state, { courant: cible.sujet, vue: cible.vue, suivi: cible.suivi });
  else Object.assign(state, { courant: null, vue: "doc", suivi: null });
  state.draft = null;
  renderTree();
  renderMain();
});
document.addEventListener("input", memoriserBientot);
$("main").addEventListener("scroll", memoriserBientot, { passive: true });

// Bouton « remonter en haut », en bas à droite, visible dès qu'on a défilé.
const boutonHaut = h("button", { type: "button", class: "haut", title: "Remonter en haut de la page", onclick: () => $("main").scrollTo({ top: 0, behavior: "smooth" }) }, icon("up", 20));
boutonHaut.setAttribute("aria-label", boutonHaut.title);
document.body.append(boutonHaut);
const majBoutonHaut = () => boutonHaut.classList.toggle("visible", $("main").scrollTop > 400);
$("main").addEventListener("scroll", majBoutonHaut, { passive: true });

async function charger({ silencieux = false } = {}) {
  if (!silencieux) message("");
  try {
    const debut = ecritures;
    const data = await loadAll();
    if (silencieux && state.pret && (ecrituresEnCours || ecritures !== debut)) return;
    // Retour sur la page sans rien de nouveau en base : on ne redessine rien (un clic ou un glisser en cours serait coupé).
    const memes = (cle) => JSON.stringify(data[cle]) === JSON.stringify(state[cle]);
    if (silencieux && state.pret && !state.echecChargement && memes("domaines") && memes("sujets") && memes("suivis")) return;
    Object.assign(state, { domaines: data.domaines, sujets: data.sujets, suivis: data.suivis, echecChargement: false });
    // Cases cochées pas encore enregistrées : elles restent affichées (l'enregistrement en cours les enverra).
    for (const x of state.suivis) if (cochesLocales.has(x.id)) x.coches = cochesLocales.get(x.id);
    const s = sujetCourant();
    if (state.courant && !s) { state.courant = null; state.draft = null; }
    if (state.vue === "suivi" && !suiviCourant()) Object.assign(state, { vue: state.courant ? "suivis" : "doc", suivi: null });
    // Brouillon sans modification sur une version dépassée : on repart de la version de la base.
    if (state.draft && s && s.updated_at !== state.draft.updated_at && !modifie()) commencerEdition();
    if (s) deplierVers(s); // sujet ouvert par un lien : son domaine et ses sujets parents sont dépliés
  } catch (e) {
    // Rechargement raté : les notes déjà lues dans la base restent affichées.
    if (!state.domaines.length) state.echecChargement = true;
    if (!silencieux) message(e.message);
  }
  state.pret = true;
  majHorsLigne();
  if (!sujetGlisse && !domaineGlisse) renderTree(); // pas sous la souris pendant un glisser
  renderMain();
}

/** Recharge les données quand on revient sur la page (onglet ou fenêtre), sauf modifications en cours. */
let dernierRetour = 0;
function rechargerAuRetour() {
  if (!state.pret || !navigator.onLine || modifie() || Date.now() - dernierRetour < 3000) return;
  if (state.vue === "parametres") return; // réglage en cours (sélecteur de couleur ouvert)
  if (document.activeElement?.closest?.("dialog")) return; // fenêtre ouverte : on ne redessine pas dessous
  dernierRetour = Date.now();
  charger({ silencieux: true });
}

function rafraichirModeLecture() {
  majHorsLigne();
  renderTree();
  renderMain();
}

window.addEventListener("offline", rafraichirModeLecture);
window.addEventListener("online", () => {
  // Le brouillon (state.draft) n'est pas touché par le rechargement des données.
  charger();
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") { memoriserSession(); return; }
  if (document.visibilityState === "visible") rechargerAuRetour();
});
window.addEventListener("focus", rechargerAuRetour);

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch((e) => console.warn("Service worker non enregistré :", e));
}

restaurerSession();
appliquerTheme(themeCourant());
appliquerApparence();
renderThemes();
majHorsLigne();
renderMain();
charger();
