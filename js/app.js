// Interface d'Ops : arbre, lecture, édition, recherche, export, thèmes.
import {
  normalizeEtapes, cleanCommand, searchNotes, moveItem, buildExport, exportFilename,
  compterTaches, compterCommandes, basculerTache, grouperBlocs, changerStatut, trouverPartie, NIVEAUX_MAX, STATUTS,
} from "./model.js";
import {
  loadAll, createDomaine, renameDomaine, deleteDomaine, createSujet, saveSujet, deleteSujet, uploadImage, imageUrl,
} from "./store.js";
import { h, icon } from "./dom.js";
import { demanderTexte, confirmer } from "./dialog.js";
import { THEMES, themeCourant, appliquerTheme } from "./theme.js";

const state = {
  domaines: [],
  sujets: [],
  ouverts: new Set(), // ids des domaines dépliés
  courant: null, // id du sujet affiché
  draft: null, // { id, titre, etapes } en mode édition
  original: "", // sérialisation du brouillon au début de l'édition
  focusChemin: null, // édition d'une seule étape (chemin d'index) ; null = tout le sujet
  requete: "",
  echecChargement: false,
  pret: false, // premier chargement terminé (évite d'afficher l'accueil vide trop tôt)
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
// Seul l'emplacement est mémorisé : le sujet ouvert (dans l'URL, #<id>), les domaines dépliés et le défilement.
// Le contenu, lui, vient toujours de Supabase.

const CLE_SESSION = "ops-session";
let scrollARestaurer = null; // position de défilement à remettre après le premier rendu complet

const idDansUrl = () => decodeURIComponent(location.hash.slice(1)) || null;

/** Mémorise où on en est (sujet dans l'URL, domaines dépliés, défilement). */
function memoriserSession() {
  if (!state.pret) return; // ne pas écraser l'emplacement mémorisé avant de l'avoir restauré
  const hash = state.courant ? "#" + encodeURIComponent(state.courant) : "";
  if (location.hash !== hash) history.replaceState(null, "", location.pathname + location.search + hash);
  try {
    localStorage.setItem(CLE_SESSION, JSON.stringify({
      courant: state.courant,
      ouverts: [...state.ouverts],
      scroll: $("main").scrollTop,
    }));
  } catch { /* stockage indisponible : pas de reprise */ }
}

function restaurerSession() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(CLE_SESSION) ?? "null"); } catch { /* illisible */ }
  if (!s || typeof s !== "object") s = {};
  const url = idDansUrl();
  state.courant = url ?? (typeof s.courant === "string" ? s.courant : null);
  state.ouverts = new Set(Array.isArray(s.ouverts) ? s.ouverts.filter((x) => typeof x === "string") : []);
  if (state.courant === s.courant && typeof s.scroll === "number" && s.scroll > 0) scrollARestaurer = s.scroll;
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
    tree.append(
      h("div", { class: `domaine-row${ouvert ? " open" : ""}` },
        h("button", {
          type: "button", class: "domaine-toggle", title: d.nom,
          onclick: () => {
            if (ouvert) state.ouverts.delete(d.id); else state.ouverts.add(d.id);
            renderTree();
            memoriserSession();
          },
        }, h("span", { class: "chev" }, icon("chevron", 14)), h("span", { class: "folder" }, icon("folder", 15)),
        h("span", { class: "domaine-nom", textContent: d.nom }), h("span", { class: "count", textContent: sujets.length })),
        h("div", { class: "row-actions" },
          bouton({ ico: "plus", onclick: () => actionNouveauSujet(d), title: "Ajouter un sujet", edit: true }),
          bouton({ ico: "pencil", onclick: () => actionRenommerDomaine(d), title: "Renommer le domaine", edit: true }),
          bouton({ ico: "trash", onclick: () => actionSupprimerDomaine(d), title: "Supprimer le domaine", cls: "danger", edit: true })),
      ),
    );
    if (!ouvert) continue;
    const liste = h("div", { class: "sujets" });
    if (!sujets.length) liste.append(h("div", { class: "empty", textContent: "Aucun sujet." }));
    for (const s of sujets) {
      liste.append(h("button", {
        type: "button", class: "sujet-link" + (s.id === state.courant ? " active" : ""),
        title: s.titre, onclick: () => ouvrirSujet(s.id),
      }, icon("file", 14), h("span", { textContent: s.titre })));
    }
    tree.append(liste);
  }
}

async function actionNouveauDomaine() {
  const nom = await demanderTexte({ titre: "Nouveau domaine", label: "Nom (ex. Kubernetes, Docker, Terraform)", ok: "Créer", placeholder: "Kubernetes" });
  if (!nom) return;
  await run(async () => {
    const d = await createDomaine(nom, nextPosition(state.domaines));
    state.domaines.push(d);
    state.ouverts.add(d.id);
    majHorsLigne();
    renderTree();
    renderMain();
  });
}

async function actionRenommerDomaine(d) {
  const nom = await demanderTexte({ titre: "Renommer le domaine", valeur: d.nom, ok: "Renommer" });
  if (!nom || nom === d.nom) return;
  await run(async () => {
    await renameDomaine(d.id, nom);
    d.nom = nom;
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
    state.sujets = state.sujets.filter((s) => s.domaine_id !== d.id);
    if (contientCourant) { state.courant = null; state.draft = null; }
    majHorsLigne();
    renderTree();
    renderMain();
  });
}

async function actionNouveauSujet(d) {
  if (!(await peutQuitter())) return;
  const titre = await demanderTexte({ titre: "Nouveau sujet", label: `Dans « ${d.nom} »`, ok: "Créer", placeholder: "Installation d'un environnement de base" });
  if (!titre) return;
  await run(async () => {
    const pos = nextPosition(state.sujets.filter((s) => s.domaine_id === d.id));
    const s = await createSujet(d.id, titre, pos);
    state.sujets.push(s);
    majHorsLigne();
    state.ouverts.add(d.id);
    state.courant = s.id;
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
  state.draft = null;
  state.ouverts.add(s.domaine_id);
  message("");
  renderTree();
  renderMain();
  $("main").scrollTop = 0;
}

function crumb(sujet) {
  return h("div", { class: "crumb" }, icon("folder", 14), h("span", { textContent: domaineDe(sujet)?.nom ?? "" }));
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

function renderTaches(bloc, chemin) {
  const compteur = h("span", { class: "taches-count", textContent: `${bloc.items.filter((t) => t.fait).length}/${bloc.items.length}` });
  const liste = h("ul", { class: "taches" });
  bloc.items.forEach((t, item) => {
    const li = h("li", { class: t.fait ? "fait" : "" });
    const cb = h("input", { type: "checkbox", checked: t.fait, disabled: lectureSeule() || enEdition() });
    cb.addEventListener("change", () => basculer({ ...chemin, item }, li, compteur));
    li.append(h("label", {}, cb, h("span", { textContent: t.texte || "(tâche sans texte)" })));
    liste.append(li);
  });
  return h("div", { class: "bloc checklist" },
    h("div", { class: "checklist-head" }, icon("list", 13), h("span", { textContent: "Checklist" }), compteur),
    bloc.items.length ? liste : h("div", { class: "empty", textContent: "Checklist vide." }));
}

function renderBloc(bloc, chemin) {
  if (bloc.type === "taches") return renderTaches(bloc, chemin);
  if (bloc.type === "commande") {
    const libelle = h("span", { textContent: "Copier" });
    const copier = h("button", { type: "button", class: "copy", title: "Copier la commande" }, icon("copy", 14), libelle);
    copier.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(cleanCommand(bloc.contenu));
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
        h("div", { class: "cmd-label" }, h("span", { class: "dots" }, h("i"), h("i"), h("i")), icon("terminal", 13), "shell"),
        copier),
      h("pre", {}, h("code", { textContent: bloc.contenu })));
  }
  if (bloc.type === "image") {
    const url = imageUrl(bloc.src);
    return h("figure", { class: "bloc image" },
      h("div", { class: "image-cadre" },
        h("button", { type: "button", class: "image-btn", title: "Agrandir", onclick: () => agrandir(url, bloc.legende) },
          h("img", { src: url, alt: bloc.legende || "Capture d'écran", loading: "lazy" })),
        bouton({ ico: "expand", title: "Voir l'image en plein écran", cls: "sm image-fs", onclick: () => agrandir(url, bloc.legende, true) })),
      bloc.legende ? h("figcaption", { textContent: bloc.legende }) : null);
  }
  return h("div", { class: "bloc texte", textContent: bloc.contenu });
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

function renderLecture(sujet) {
  const enCours = enEdition(); // édition d'une seule étape : le reste s'affiche en lecture, depuis le brouillon
  const etapes = enCours ? state.draft.etapes : normalizeEtapes(sujet.etapes);
  const nbCmd = compterCommandes(etapes);
  const taches = compterTaches(etapes);
  const modifieLe = dateFr(sujet.updated_at);
  const sep = () => h("span", { textContent: "·" });
  const root = h("div", {},
    h("header", { class: "page-head" },
      crumb(sujet),
      h("div", { class: "head-row" },
        h("h1", { textContent: sujet.titre }),
        h("div", { class: "toolbar" },
          boutonPleinEcran(),
          enCours ? null : bouton({ ico: "pencil", label: "Modifier", title: "Modifier tout le sujet", onclick: () => editer(), edit: true }))),
      h("div", { class: "meta" },
        h("span", { textContent: pluriel(etapes.length, "étape") }), sep(),
        h("span", { textContent: pluriel(nbCmd, "commande") }),
        taches.total ? sep() : null,
        taches.total ? h("span", { class: "meta-taches", textContent: texteTaches(taches) }) : null,
        modifieLe ? sep() : null,
        modifieLe ? h("span", { textContent: `modifié le ${modifieLe}` }) : null)));
  if (!etapes.length) {
    root.append(h("div", { class: "vide" },
      h("p", { textContent: "Ce sujet est vide." }),
      bouton({ ico: "plus", label: "Ajouter une étape", cls: "primary", onclick: ajouterEtape, edit: true })));
    return root;
  }
  const liste = h("ol", { class: "etapes" });
  etapes.forEach((e, i) => {
    liste.append(h("li", { class: "etape" }, h("div", { class: "num", textContent: i + 1 }), etapeLecture(e, [i])));
  });
  root.append(liste);
  if (!enCours) root.append(bouton({ ico: "plus", label: "Ajouter une étape", cls: "dashed add-etape", onclick: ajouterEtape, edit: true }));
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
  const corps = h("div", { class: racine ? "etape-body" : "sous-body" },
    h("div", { class: "titre-row" },
      h(racine ? "h3" : "h4", { textContent: etape.titre || (racine ? `Étape ${numero}` : `Sous-étape ${numero}`) }),
      enCours ? pastilleStatut(etape.statut) : menuStatut(etape.statut, (v) => changerStatutLecture(chemin, v), lectureSeule()),
      !enCours && chemin.length < NIVEAUX_MAX
        ? bouton({ ico: "sub", label: "Sous-étape", cls: "ghost sm add-sub", title: `Ajouter une sous-étape dans ${numero}`, onclick: () => ajouterSousEtape(chemin), edit: true })
        : null,
      enCours ? null : bouton({ ico: "pencil", label: "Modifier", cls: "ghost sm add-sub", title: `Modifier ${racine ? "l'étape" : "la sous-étape"} ${numero}`, onclick: () => editer(chemin), edit: true })),
    ...grouperBlocs(etape.blocs).flatMap((g) => {
      const rendus = g.blocs.map(({ bloc, index }) => renderBloc(bloc, { chemin, bloc: index }));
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

/** Ajoute une sous-étape dans l'étape `chemin` (passe en édition si besoin). */
async function ajouterSousEtape(chemin) {
  if (!enEdition()) {
    await fileTaches;
    if (!sujetCourant() || enEdition()) return;
    commencerEdition();
    const p = trouverPartie(state.draft.etapes, chemin);
    state.focusChemin = p ? [...chemin, p.sousEtapes.length] : null;
  }
  const parent = trouverPartie(state.draft.etapes, chemin);
  if (!parent || chemin.length >= NIVEAUX_MAX) return;
  parent.sousEtapes.push({ titre: "", blocs: [], sousEtapes: [] });
  focusApres = `${cleDe(chemin)}-s${parent.sousEtapes.length - 1}`;
  renderMain();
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
  commande: { ico: "terminal", nom: "Commande" },
  taches: { ico: "list", nom: "Checklist" },
  image: { ico: "image", nom: "Image" },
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

function editeurBlocs(blocs, cle) {
  return blocs.map((bloc, j) => {
    const type = TYPES_BLOC[bloc.type];
    const cleBloc = `${cle}-b${j}`;
    let contenu;
    if (bloc.type === "taches") {
      contenu = editeurTaches(bloc, cleBloc);
    } else if (bloc.type === "image") {
      contenu = h("div", { class: "image-edit" },
        h("img", { src: imageUrl(bloc.src), alt: "" }),
        champCle(h("input", { value: bloc.legende, placeholder: "Légende (facultatif)", oninput: (e) => { bloc.legende = e.target.value; } }), cleBloc));
    } else {
      const commande = bloc.type === "commande";
      contenu = champCle(autoTaille(h("textarea", {
        class: commande ? "mono" : "", value: bloc.contenu, spellcheck: !commande, rows: 2,
        placeholder: commande ? "kubectl get pods -A" : "Explication, remarque…",
        oninput: (e) => { bloc.contenu = e.target.value; },
      })), cleBloc);
    }
    const bascule = bouton({
      ico: "bulb", label: "Astuce", cls: `ghost sm astuce-btn${bloc.facultatif ? " actif" : ""}`,
      title: bloc.facultatif ? "Facultatif : cliquer pour le rendre obligatoire" : "Marquer comme astuce (facultatif)",
      onclick: () => { if (bloc.facultatif) delete bloc.facultatif; else bloc.facultatif = true; renderMain(); },
    });
    bascule.setAttribute("aria-pressed", String(bloc.facultatif === true));
    return h("div", { class: `bloc-edit${bloc.facultatif ? " facultatif" : ""}` },
      h("div", { class: "bloc-edit-head" },
        h("span", { class: `chip chip-${bloc.type}` }, icon(type.ico, 12), type.nom),
        h("div", { class: "spacer" }),
        bascule,
        actions(blocs, j, { titre: "Supprimer ce bloc ?" })),
      contenu);
  });
}

/** Boutons d'ajout de blocs (+ un bouton supplémentaire éventuel). */
function adders(blocs, cle, extra = null) {
  const ajouter = (bloc, suffixe = "") => { focusApres = `${cle}-b${blocs.length}${suffixe}`; blocs.push(bloc); renderMain(); };
  return h("div", { class: "adders" },
    bouton({ ico: "text", label: "Texte", cls: "dashed sm", onclick: () => ajouter({ type: "texte", contenu: "" }) }),
    bouton({ ico: "terminal", label: "Commande", cls: "dashed sm", onclick: () => ajouter({ type: "commande", contenu: "" }) }),
    bouton({ ico: "list", label: "Checklist", cls: "dashed sm", onclick: () => ajouter({ type: "taches", items: [{ texte: "", fait: false }] }, "-0") }),
    bouton({
      ico: "image", label: "Image", cls: "dashed sm", title: "Ajouter une image (ou Ctrl+V d'une capture)",
      onclick: () => {
        const choix = h("input", { type: "file", accept: "image/*", multiple: true, onchange: () => ajouterImages(choix.files, blocs) });
        choix.click();
      },
    }),
    extra);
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
      seule ? null : actions(liste, chemin.at(-1), {
        titre: racine ? "Supprimer cette étape ?" : "Supprimer cette sous-étape ?",
        message: `« ${etape.titre || "Sans titre"} » et tout son contenu (sous-étapes comprises) seront retirés du brouillon.`,
      })),
    ...editeurBlocs(etape.blocs, cle),
    adders(etape.blocs, cle, chemin.length < NIVEAUX_MAX
      ? bouton({ ico: "sub", label: "Sous-étape", cls: "dashed sm", onclick: () => ajouterSousEtape(chemin) })
      : null));
  if (etape.sousEtapes.length) {
    const ol = h("ol", { class: "sous-etapes" });
    etape.sousEtapes.forEach((se, k) => {
      const c = [...chemin, k];
      ol.append(h("li", { class: "sous-etape" }, h("div", { class: "sous-num", textContent: numeroDe(c) }), editeurEtape(se, c, etape.sousEtapes)));
    });
    corps.append(ol);
  }
  corps.dataset.chemin = chemin.join(",");
  corps.addEventListener("dragover", (e) => { if (e.dataTransfer?.types.includes("Files")) { e.preventDefault(); e.stopPropagation(); } });
  corps.addEventListener("drop", (e) => {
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
  root.append(bouton({ ico: "plus", label: "Ajouter une étape", cls: "dashed add-etape", onclick: ajouterEtape }));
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
  const ok = await confirmer({ titre: `Supprimer « ${s.titre} » ?`, message: "Le sujet et toutes ses étapes seront supprimés. Cette action est définitive.", ok: "Supprimer", danger: true });
  if (!ok) return;
  await run(async () => {
    await deleteSujet(s.id);
    state.sujets = state.sujets.filter((x) => x.id !== s.id);
    state.courant = null;
    state.draft = null;
    majHorsLigne();
    renderTree();
    renderMain();
  });
}

function renderMain() {
  const zone = $("content");
  const s = sujetCourant();
  zone.replaceChildren();
  if (!s) zone.append(state.echecChargement || !state.pret ? h("div") : renderAccueil());
  else {
    // Étape éditée seule devenue introuvable (déplacée, rechargement) : on passe à l'édition complète.
    if (cheminEdite() && !trouverPartie(state.draft.etapes, cheminEdite())) state.focusChemin = null;
    zone.append(enEdition() && !cheminEdite() ? renderEdition() : renderLecture(s));
  }
  if (focusApres) {
    zone.querySelector(`[data-cle="${focusApres}"]`)?.focus();
    focusApres = null;
  }
  memoriserSession();
}

// ---------- Thèmes ----------

function renderThemes() {
  const zone = $("themes");
  const actuel = themeCourant();
  zone.replaceChildren(h("span", { class: "themes-label", textContent: "Thème" }));
  for (const t of THEMES) {
    const pastille = h("button", {
      type: "button", class: "swatch", title: t.nom, role: "radio",
      onclick: () => { appliquerTheme(t.id); renderThemes(); },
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
  const json = JSON.stringify(buildExport(state.domaines, state.sujets, now), null, 2);
  const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  const a = h("a", { href: url, download: exportFilename(now) });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------- Démarrage ----------

$("search-ico").append(icon("search", 15));
$("add-domaine").append(icon("plus"), h("span", { textContent: "Nouveau domaine" }));
$("export").append(icon("download"));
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
  const id = idDansUrl();
  if (id === state.courant) return;
  if (!(await peutQuitter())) { memoriserSession(); return; }
  // Sujet pas encore chargé (créé ailleurs depuis) : on relit la base avant d'abandonner.
  if (id && !state.sujets.some((x) => x.id === id)) await charger({ silencieux: true });
  state.courant = id && state.sujets.some((x) => x.id === id) ? id : null;
  state.draft = null;
  renderTree();
  renderMain();
});
document.addEventListener("input", memoriserBientot);
$("main").addEventListener("scroll", memoriserBientot, { passive: true });

async function charger({ silencieux = false } = {}) {
  if (!silencieux) message("");
  try {
    const data = await loadAll();
    Object.assign(state, { domaines: data.domaines, sujets: data.sujets, echecChargement: false });
    const s = sujetCourant();
    if (state.courant && !s) { state.courant = null; state.draft = null; }
    // Brouillon sans modification sur une version dépassée : on repart de la version de la base.
    if (state.draft && s && s.updated_at !== state.draft.updated_at && !modifie()) commencerEdition();
    const dom = s && domaineDe(s);
    if (dom) state.ouverts.add(dom.id); // sujet ouvert par un lien : son domaine est déplié
  } catch (e) {
    // Rechargement raté : les notes déjà lues dans la base restent affichées.
    if (!state.domaines.length) state.echecChargement = true;
    if (!silencieux) message(e.message);
  }
  state.pret = true;
  majHorsLigne();
  renderTree();
  renderMain();
  if (scrollARestaurer !== null) {
    const y = scrollARestaurer;
    scrollARestaurer = null;
    // Après l'ajustement de hauteur des zones de texte (lui aussi en requestAnimationFrame).
    requestAnimationFrame(() => { $("main").scrollTop = y; });
  }
}

/** Recharge les données quand on revient sur la page (onglet ou fenêtre), sauf modifications en cours. */
let dernierRetour = 0;
function rechargerAuRetour() {
  if (!state.pret || !navigator.onLine || modifie() || Date.now() - dernierRetour < 3000) return;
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
renderThemes();
majHorsLigne();
renderMain();
charger();
