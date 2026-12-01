// Interface du carnet : arbre, lecture, édition, recherche, export, thèmes.
import {
  normalizeEtapes, cleanCommand, searchNotes, moveItem, buildExport, exportFilename,
} from "./model.js";
import {
  loadAll, saveCache, createDomaine, renameDomaine, deleteDomaine, createSujet, saveSujet, deleteSujet,
} from "./store.js";
import { h, icon } from "./dom.js";
import { demanderTexte, confirmer } from "./dialog.js";
import { THEMES, themeCourant, appliquerTheme } from "./theme.js";

const state = {
  domaines: [],
  sujets: [],
  fromCache: false,
  ouverts: new Set(), // ids des domaines dépliés
  courant: null, // id du sujet affiché
  draft: null, // { id, titre, etapes } en mode édition
  original: "", // sérialisation du brouillon au début de l'édition
  requete: "",
  echecChargement: false,
  chargeEnLigne: false, // vrai dès qu'un chargement distant a réussi pendant cette session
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

/** Lecture seule : données issues du cache ou navigateur hors ligne. */
const lectureSeule = () => state.fromCache || !navigator.onLine;

/** Écrit l'état courant dans le cache local (après chaque modification réussie). */
const majCache = () => { saveCache(state.domaines, state.sujets); majHorsLigne(); };

function majHorsLigne() {
  const ro = lectureSeule();
  const banniere = $("offline-banner");
  banniere.hidden = !ro;
  banniere.replaceChildren();
  if (ro) {
    banniere.append(icon("alert"));
    if (!navigator.onLine) {
      banniere.append("Hors ligne — lecture seule");
    } else if (state.fromCache) {
      banniere.append(
        h("span", { textContent: "Base injoignable : notes du cache en lecture seule. Si le projet Supabase est en pause, réveille-le depuis supabase.com" }),
        bouton({ ico: "refresh", label: "Réessayer", onclick: () => charger(), cls: "sm" }));
    }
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
const parPos = (a, b) => (a.position ?? 0) - (b.position ?? 0);
const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? "s" : ""}`;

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
    majCache();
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
    majCache();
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
    majCache();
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
    majCache();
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

function renderBloc(bloc) {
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
  return h("div", { class: "bloc texte", textContent: bloc.contenu });
}

function dateFr(iso) {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime())
    ? d.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }) : "";
}

function renderLecture(sujet) {
  const etapes = normalizeEtapes(sujet.etapes);
  const nbCmd = etapes.reduce((n, e) => n + e.blocs.filter((b) => b.type === "commande").length, 0);
  const modifieLe = dateFr(sujet.updated_at);
  const root = h("div", {},
    h("header", { class: "page-head" },
      crumb(sujet),
      h("div", { class: "head-row" },
        h("h1", { textContent: sujet.titre }),
        h("div", { class: "toolbar" },
          bouton({ ico: "pencil", label: "Modifier", onclick: () => { commencerEdition(); renderMain(); }, edit: true }))),
      h("div", { class: "meta" },
        h("span", { textContent: pluriel(etapes.length, "étape") }), h("span", { textContent: "·" }),
        h("span", { textContent: pluriel(nbCmd, "commande") }),
        modifieLe ? h("span", { textContent: "·" }) : null,
        modifieLe ? h("span", { textContent: `modifié le ${modifieLe}` }) : null)));
  if (!etapes.length) {
    root.append(h("div", { class: "vide" },
      h("p", { textContent: "Ce sujet est vide." }),
      bouton({ ico: "plus", label: "Ajouter des étapes", cls: "primary", onclick: () => { commencerEdition(); renderMain(); }, edit: true })));
    return root;
  }
  const liste = h("ol", { class: "etapes" });
  etapes.forEach((e, i) => {
    liste.append(h("li", { class: "etape" },
      h("div", { class: "num", textContent: i + 1 }),
      h("div", { class: "etape-body" },
        h("h3", { textContent: e.titre || `Étape ${i + 1}` }), ...e.blocs.map(renderBloc))));
  });
  root.append(liste);
  return root;
}

function renderAccueil() {
  const nbCmd = state.sujets.reduce((n, s) =>
    n + normalizeEtapes(s.etapes).reduce((m, e) => m + e.blocs.filter((b) => b.type === "commande").length, 0), 0);
  const vide = !state.domaines.length;
  return h("div", { class: "welcome" },
    h("div", { class: "welcome-logo", textContent: ">_" }),
    h("h1", { textContent: vide ? "Bienvenue dans ton carnet" : "Ton carnet DevOps" }),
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
    const corps = h("div", { class: "etape-body card" },
      h("div", { class: "etape-head" },
        h("input", { value: etape.titre, placeholder: `Titre de l'étape ${i + 1}`, oninput: (e) => { etape.titre = e.target.value; } }),
        actions(dr.etapes, i, { titre: "Supprimer cette étape ?", message: `« ${etape.titre || "Sans titre"} » et tout son contenu seront retirés du brouillon.` })));
    etape.blocs.forEach((bloc, j) => {
      const commande = bloc.type === "commande";
      const zone = autoTaille(h("textarea", {
        class: commande ? "mono" : "", value: bloc.contenu, spellcheck: !commande, rows: 2,
        placeholder: commande ? "kubectl get pods -A" : "Explication, remarque…",
        oninput: (e) => { bloc.contenu = e.target.value; },
      }));
      corps.append(h("div", { class: "bloc-edit" },
        h("div", { class: "bloc-edit-head" },
          h("span", { class: `chip${commande ? " cmd-chip" : ""}` }, icon(commande ? "terminal" : "text", 12), commande ? "Commande" : "Texte"),
          actions(etape.blocs, j, { titre: "Supprimer ce bloc ?" })),
        zone));
    });
    corps.append(h("div", { class: "adders" },
      bouton({ ico: "text", label: "Texte", cls: "dashed sm", onclick: () => { etape.blocs.push({ type: "texte", contenu: "" }); renderMain(); } }),
      bouton({ ico: "terminal", label: "Commande", cls: "dashed sm", onclick: () => { etape.blocs.push({ type: "commande", contenu: "" }); renderMain(); } })));
    liste.append(h("li", { class: "etape" }, h("div", { class: "num", textContent: i + 1 }), corps));
  });
  root.append(liste);
  root.append(bouton({ ico: "plus", label: "Ajouter une étape", cls: "dashed add-etape", onclick: () => { dr.etapes.push({ titre: "", blocs: [] }); renderMain(); } }));
  root.append(h("div", { class: "save-bar" },
    h("span", { class: "save-hint", textContent: "Mode édition" }),
    h("div", { class: "spacer" }),
    bouton({
      label: "Annuler", cls: "ghost",
      onclick: async () => {
        if (!(await peutQuitter())) return;
        state.draft = null;
        renderMain();
      },
    }),
    enregistrerBtn()));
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
    majCache();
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
    majCache();
    renderTree();
    renderMain();
  });
}

function renderMain() {
  const zone = $("content");
  const s = sujetCourant();
  zone.replaceChildren();
  if (!s) zone.append(state.echecChargement || !state.pret ? h("div") : renderAccueil());
  else zone.append(enEdition() ? renderEdition() : renderLecture(s));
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
});
$("add-domaine").addEventListener("click", actionNouveauDomaine);
$("export").addEventListener("click", exporter);
window.addEventListener("beforeunload", (e) => { if (modifie()) e.preventDefault(); });

async function charger({ silencieux = false } = {}) {
  if (!silencieux) message("");
  try {
    const data = await loadAll();
    if (data.fromCache && state.chargeEnLigne) {
      // Une lecture distante a déjà réussi : on garde les données vivantes, seule l'erreur est signalée.
      if (!silencieux) message("Impossible de recharger les données : base injoignable. Les données affichées sont conservées.");
    } else {
      Object.assign(state, { domaines: data.domaines, sujets: data.sujets, fromCache: data.fromCache, echecChargement: false });
      if (!data.fromCache) state.chargeEnLigne = true;
      if (state.courant && !sujetCourant()) { state.courant = null; state.draft = null; }
    }
  } catch (e) {
    if (!state.domaines.length) state.echecChargement = true;
    if (!silencieux) {
      const pause = e.reseau && !state.domaines.length;
      message(pause
        ? "Impossible de joindre la base. Si le projet Supabase est en pause, réveille-le depuis supabase.com"
        : e.message);
    }
  }
  state.pret = true;
  majHorsLigne();
  renderTree();
  renderMain();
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
  if (document.visibilityState === "visible" && navigator.onLine && !enEdition()) charger({ silencieux: true });
});

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch((e) => console.warn("Service worker non enregistré :", e));
}

appliquerTheme(themeCourant());
renderThemes();
majHorsLigne();
renderMain();
charger();
