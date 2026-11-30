// Interface du carnet : arbre, lecture, édition, recherche, export.
import {
  normalizeEtapes, cleanCommand, searchNotes, moveItem, buildExport, exportFilename,
} from "./model.js";
import {
  loadAll, saveCache, createDomaine, renameDomaine, deleteDomaine, createSujet, saveSujet, deleteSujet,
} from "./store.js";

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
};

const $ = (id) => document.getElementById(id);

/** Création d'éléments DOM (textContent uniquement : jamais d'innerHTML). */
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el[k] = v;
  }
  for (const c of children) if (c != null) el.append(c);
  return el;
}

function btn(label, onclick, cls = "", title = "") {
  return h("button", { type: "button", textContent: label, onclick, class: cls, title });
}

/** Lecture seule : données issues du cache ou navigateur hors ligne. */
const lectureSeule = () => state.fromCache || !navigator.onLine;

/** Bouton d'édition : désactivé en lecture seule. */
function btnEdit(label, onclick, cls = "", title = "") {
  const b = btn(label, onclick, cls, title);
  b.disabled = lectureSeule();
  return b;
}

/** Écrit l'état courant dans le cache local (après chaque modification réussie). */
const majCache = () => { saveCache(state.domaines, state.sujets); majHorsLigne(); };

function majHorsLigne() {
  const ro = lectureSeule();
  const banniere = $("offline-banner");
  banniere.hidden = !ro;
  banniere.replaceChildren();
  if (ro) {
    if (!navigator.onLine) {
      banniere.append("Hors ligne — lecture seule");
    } else if (state.fromCache) {
      banniere.append(
        "Base injoignable : notes du cache en lecture seule. Si le projet Supabase est en pause, réveille-le depuis supabase.com ",
        btn("Réessayer", () => charger(), "primary"));
    }
  }
  $("add-domaine").disabled = ro;
  $("export").disabled = state.echecChargement || (!state.domaines.length && !state.sujets.length);
}

function message(texte, info = false) {
  const s = $("status");
  s.textContent = texte;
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
const nextPosition = (list) => list.reduce((m, x) => Math.max(m, x.position ?? 0), 0) + 1;
const enEdition = () => state.draft !== null;
const modifie = () => enEdition() && JSON.stringify(state.draft) !== state.original;

/** Demande confirmation si des modifications non enregistrées seraient perdues. */
function peutQuitter() {
  return !modifie() || confirm("Des modifications ne sont pas enregistrées. Les abandonner ?");
}

// ---------- Barre latérale ----------

function renderTree() {
  const tree = $("tree");
  tree.replaceChildren();
  if (state.requete.trim()) {
    const res = searchNotes(state.domaines, state.sujets, state.requete);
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
    tree.append(btn("Réessayer", charger, "primary"));
    return;
  }
  const parPos = (a, b) => (a.position ?? 0) - (b.position ?? 0);
  if (!state.domaines.length) {
    tree.append(h("div", { class: "empty", textContent: "Aucun domaine. Créez-en un avec « + Domaine »." }));
  }
  for (const d of [...state.domaines].sort(parPos)) {
    const ouvert = state.ouverts.has(d.id);
    tree.append(
      h("div", { class: "domaine-row" },
        h("button", {
          type: "button", class: "domaine-toggle", textContent: `${ouvert ? "▾" : "▸"} ${d.nom}`,
          onclick: () => {
            if (ouvert) state.ouverts.delete(d.id); else state.ouverts.add(d.id);
            renderTree();
          },
        }),
        btnEdit("✏️", () => actionRenommerDomaine(d), "mini", "Renommer le domaine"),
        btnEdit("＋", () => actionNouveauSujet(d), "mini", "Ajouter un sujet"),
        btnEdit("🗑", () => actionSupprimerDomaine(d), "mini", "Supprimer le domaine"),
      ),
    );
    if (!ouvert) continue;
    const sujets = state.sujets.filter((s) => s.domaine_id === d.id).sort(parPos);
    if (!sujets.length) tree.append(h("div", { class: "empty", textContent: "Aucun sujet." }));
    for (const s of sujets) {
      tree.append(
        h("button", {
          type: "button", class: "sujet-link" + (s.id === state.courant ? " active" : ""),
          textContent: s.titre, onclick: () => ouvrirSujet(s.id),
        }),
      );
    }
  }
}

async function actionNouveauDomaine() {
  const nom = prompt("Nom du nouveau domaine :")?.trim();
  if (!nom) return;
  await run(async () => {
    const d = await createDomaine(nom, nextPosition(state.domaines));
    state.domaines.push(d);
    state.ouverts.add(d.id);
    majCache();
    renderTree();
  });
}

async function actionRenommerDomaine(d) {
  const nom = prompt("Nouveau nom du domaine :", d.nom)?.trim();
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
  if (!confirm(`Supprimer le domaine « ${d.nom} » et ses ${n} sujet(s) ? Cette action est définitive.`)) return;
  const contientCourant = sujetCourant()?.domaine_id === d.id;
  if (contientCourant && !peutQuitter()) return;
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
  if (!peutQuitter()) return;
  const titre = prompt(`Titre du nouveau sujet dans « ${d.nom} » :`)?.trim();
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

function ouvrirSujet(id) {
  if (id === state.courant && enEdition()) return; // déjà en cours d'édition
  if (!peutQuitter()) return;
  const s = state.sujets.find((x) => x.id === id);
  if (!s) return;
  state.courant = id;
  state.draft = null;
  state.ouverts.add(s.domaine_id);
  message("");
  renderTree();
  renderMain();
}

function fil(sujet, droite) {
  const d = state.domaines.find((x) => x.id === sujet.domaine_id);
  return h("div", { class: "crumb" },
    h("span", { textContent: `${d?.nom ?? ""} ›` }),
    h("h2", { textContent: sujet.titre }),
    h("div", { class: "toolbar" }, ...droite));
}

function renderBloc(bloc) {
  if (bloc.type === "commande") {
    const copier = h("button", { type: "button", textContent: "📋", title: "Copier la commande" });
    copier.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(cleanCommand(bloc.contenu));
        copier.textContent = "Copié ✓";
        setTimeout(() => { copier.textContent = "📋"; }, 1500);
      } catch {
        message("Copie impossible : autorisez l'accès au presse-papiers.");
      }
    });
    return h("div", { class: "bloc cmd" }, h("pre", { textContent: bloc.contenu }), copier);
  }
  return h("div", { class: "bloc texte", textContent: bloc.contenu });
}

function renderLecture(sujet) {
  const root = h("div", {}, fil(sujet, [
    btnEdit("✏️ Modifier", () => { commencerEdition(); renderMain(); }, "", "Modifier ce sujet"),
  ]));
  const etapes = normalizeEtapes(sujet.etapes);
  if (!etapes.length) root.append(h("p", { class: "placeholder", textContent: "Ce sujet est vide. Cliquez sur « Modifier » pour ajouter des étapes." }));
  etapes.forEach((e, i) => {
    root.append(h("section", { class: "etape" },
      h("h3", { textContent: `${i + 1}. ${e.titre}` }), ...e.blocs.map(renderBloc)));
  });
  return root;
}

// ---------- Zone principale : édition ----------

function commencerEdition() {
  const s = sujetCourant();
  state.draft = { id: s.id, updated_at: s.updated_at, titre: s.titre, etapes: structuredClone(normalizeEtapes(s.etapes)) };
  state.original = JSON.stringify(state.draft);
}

function remplacer(arr, nouveau) { arr.splice(0, arr.length, ...nouveau); }

/** Ligne éditable : champ + boutons ↑ ↓ 🗑 (liste = tableau parent, i = index). */
function ligne(champ, liste, i, confirmation) {
  return h("div", { class: "edit-row" },
    champ,
    btnEdit("↑", () => { remplacer(liste, moveItem(liste, i, -1)); renderMain(); }, "", "Monter"),
    btnEdit("↓", () => { remplacer(liste, moveItem(liste, i, 1)); renderMain(); }, "", "Descendre"),
    btnEdit("🗑", () => {
      if (confirm(confirmation)) { liste.splice(i, 1); renderMain(); }
    }, "danger", "Supprimer"),
  );
}

function renderEdition() {
  const dr = state.draft;
  const s = sujetCourant();
  const root = h("div", {});
  root.append(h("div", { class: "crumb" },
    h("span", { textContent: `${state.domaines.find((x) => x.id === s.domaine_id)?.nom ?? ""} ›` }),
    h("div", { class: "toolbar" }, btnEdit("🗑 Supprimer le sujet", actionSupprimerSujet, "danger"))));
  root.append(h("input", {
    class: "titre-input", value: dr.titre, placeholder: "Titre du sujet",
    oninput: (e) => { dr.titre = e.target.value; },
  }));
  dr.etapes.forEach((etape, i) => {
    const sec = h("section", { class: "etape" });
    sec.append(ligne(
      h("input", { value: etape.titre, placeholder: "Titre de l'étape", oninput: (e) => { etape.titre = e.target.value; } }),
      dr.etapes, i, `Supprimer l'étape « ${etape.titre || "sans titre"} » et son contenu ?`));
    etape.blocs.forEach((bloc, j) => {
      const commande = bloc.type === "commande";
      const zone = h("textarea", {
        class: commande ? "mono" : "", value: bloc.contenu, spellcheck: !commande,
        placeholder: commande ? "Commande(s) à copier" : "Texte",
        oninput: (e) => { bloc.contenu = e.target.value; },
      });
      sec.append(ligne(zone, etape.blocs, j, "Supprimer ce bloc ?"));
    });
    sec.append(h("div", { class: "adders" },
      btnEdit("+ Texte", () => { etape.blocs.push({ type: "texte", contenu: "" }); renderMain(); }),
      btnEdit("+ Commande", () => { etape.blocs.push({ type: "commande", contenu: "" }); renderMain(); })));
    root.append(sec);
  });
  root.append(btnEdit("+ Étape", () => { dr.etapes.push({ titre: "", blocs: [] }); renderMain(); }));
  root.append(h("div", { class: "save-bar" },
    enregistrerBtn(),
    btn("Annuler", () => {
      if (!peutQuitter()) return;
      state.draft = null;
      renderMain();
    })));
  return root;
}

/** Reste actif tant que le navigateur est en ligne : l'échec éventuel s'affiche à l'enregistrement (brouillon conservé). */
function enregistrerBtn() {
  const b = btn("Enregistrer", actionEnregistrer, "primary");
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
  if (!confirm(`Supprimer le sujet « ${s.titre} » ? Cette action est définitive.`)) return;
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
  if (!s) {
    zone.append(h("p", { class: "placeholder", textContent: "Choisissez un sujet dans la barre latérale ou créez-en un." }));
  } else {
    zone.append(enEdition() ? renderEdition() : renderLecture(s));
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

$("search").addEventListener("input", (e) => { state.requete = e.target.value; renderTree(); });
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

majHorsLigne();
renderMain();
charger();
