// Page Paramètres : thème, police de l'appli, et apparence de chaque type de bloc (avec aperçu en direct).
import { h, icon } from "./dom.js";
import { BLOCS_APPARENCE, POLICES, TAILLE_BLOC, contraste } from "./model.js";
import { THEMES, GROUPES_THEMES, themeCourant } from "./theme.js";
import { apparenceCourante, changerApparence, themeClair } from "./apparence.js";

const NOM_COULEUR = { texte: "Texte", fond: "Fond", bord: "Trait de couleur" };
// Où lire, dans l'aperçu, la couleur réellement affichée : [sélecteur, propriété CSS].
const LECTURE = {
  texte: { texte: [".texte", "color"], fond: [".texte", "backgroundColor"], bord: [".texte", "borderLeftColor"] },
  commande: { texte: [".cmd pre", "color"], fond: [".cmd", "backgroundColor"], bord: [".cmd", "borderTopColor"] },
  convention: { texte: [".convention-texte", "color"], fond: [".convention", "backgroundColor"], bord: [".convention", "borderLeftColor"] },
  taches: { texte: [".checklist label", "color"], fond: [".checklist", "backgroundColor"], bord: [".checklist-head .ico", "color"] },
  nom: { texte: [".var", "color"] },
};

/** Couleur CSS quelconque (rgb, color-mix…) → #rrggbb, posée sur le fond de la page si elle est transparente. */
function enHex(couleur) {
  const c = document.createElement("canvas");
  c.width = c.height = 1;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.fillStyle = getComputedStyle(document.body).backgroundColor;
  ctx.fillRect(0, 0, 1, 1);
  ctx.fillStyle = couleur;
  ctx.fillRect(0, 0, 1, 1);
  return `#${[...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3).map((n) => n.toString(16).padStart(2, "0")).join("")}`;
}

function choixPolice(valeur, defaut, libelle, onchange) {
  const sel = h("select", { class: "reglage-select" });
  sel.setAttribute("aria-label", libelle);
  sel.append(h("option", { value: "", textContent: defaut }));
  for (const p of POLICES) {
    const o = h("option", { value: p.id, textContent: p.nom });
    o.style.fontFamily = p.css;
    sel.append(o);
  }
  sel.value = valeur ?? "";
  sel.addEventListener("change", () => onchange(sel.value || undefined));
  return sel;
}

/** Carte d'un type de bloc : aperçu + réglages. `bouton` et `apercu` viennent de l'appli. */
function carteBloc(def, { bouton, apercu }) {
  const mode = themeClair() ? "clair" : "sombre";
  const reglages = () => apparenceCourante().blocs[def.id];
  const changer = (fn) => { changerApparence((a) => fn(a.blocs[def.id])); actualiser(); };
  const vue = h("div", { class: "reglage-apercu" }, ...[apercu(def.id)].flat());
  const couleurs = [];
  const controles = h("div", { class: "reglage-grille" });

  let police = null;
  let taille = null;
  let tailleTexte = null;
  if (def.police !== false) {
    police = choixPolice(reglages().police, "Par défaut", `Police du bloc ${def.nom}`, (v) => changer((b) => { b.police = v; }));
    tailleTexte = h("output", { class: "reglage-valeur" });
    taille = h("input", {
      type: "range", min: TAILLE_BLOC.min, max: TAILLE_BLOC.max, step: 0.5,
      oninput: (e) => changer((b) => { b.taille = Number(e.target.value); }),
    });
    taille.setAttribute("aria-label", `Taille du texte du bloc ${def.nom}`);
    controles.append(
      h("label", { class: "reglage" }, h("span", { textContent: "Police" }), police),
      h("label", { class: "reglage" }, h("span", { textContent: "Taille" }), taille, tailleTexte));
  }
  for (const c of def.couleurs) {
    const champ = h("input", { type: "color", class: "reglage-couleur", oninput: (e) => changer((b) => { b[mode][c] = e.target.value; }) });
    champ.setAttribute("aria-label", `${NOM_COULEUR[c]} (bloc ${def.nom})`);
    const defaut = bouton({ ico: "x", cls: "ghost sm", title: "Revenir à la couleur du thème", onclick: () => changer((b) => { delete b[mode][c]; }) });
    couleurs.push({ c, champ, defaut });
    controles.append(h("div", { class: "reglage" }, h("label", {}, h("span", { textContent: NOM_COULEUR[c] }), champ), defaut));
  }
  const alerte = h("p", { class: "reglage-alerte" }, icon("alert", 14), "Texte et fond trop proches : ce sera fatigant à lire.");
  const raz = bouton({
    ico: "refresh", label: "Par défaut", cls: "ghost sm", title: `Remettre le bloc ${def.nom} comme avant`,
    onclick: () => { changer((b) => { for (const k of Object.keys(b)) delete b[k]; }); },
  });

  /** Remet les champs d'accord avec ce qui est affiché dans l'aperçu. */
  function actualiser() {
    const r = reglages();
    if (police) police.value = r.police ?? "";
    if (taille) { taille.value = r.taille ?? def.taille; tailleTexte.textContent = `${String(r.taille ?? def.taille).replace(".", ",")} px`; }
    const vues = {};
    for (const { c, champ, defaut } of couleurs) {
      const [sel, prop] = LECTURE[def.id][c];
      const el = vue.querySelector(sel);
      vues[c] = r[mode][c] ?? (el ? enHex(getComputedStyle(el)[prop]) : "#888888");
      if (champ.value !== vues[c]) champ.value = vues[c];
      defaut.style.visibility = r[mode][c] ? "visible" : "hidden";
    }
    alerte.hidden = !(vues.texte && vues.fond && contraste(vues.texte, vues.fond) < 4.5);
    raz.disabled = !(r.police || r.taille || Object.keys(r.sombre).length || Object.keys(r.clair).length);
  }

  const carte = h("section", { class: "reglage-carte" },
    h("div", { class: "reglage-tete" }, h("h3", { textContent: def.nom }), raz),
    vue, controles, alerte);
  // Les couleurs affichées ne se lisent qu'une fois la carte dans la page.
  requestAnimationFrame(actualiser);
  return carte;
}

/**
 * Page Paramètres. Outils fournis par l'appli : `bouton`, `apercu(idBloc)` (exemple de bloc rendu),
 * `choisirTheme(id)`, `fermer()`, `redessiner()`.
 */
export function pageParametres(outils) {
  const { bouton, choisirTheme, fermer, redessiner } = outils;
  const actuel = themeCourant();
  const clair = themeClair();
  return h("div", { class: "parametres" },
    h("header", { class: "page-head" },
      h("div", { class: "head-row" },
        h("h1", { textContent: "Paramètres" }),
        h("div", { class: "toolbar" },
          bouton({
            ico: "refresh", label: "Tout remettre par défaut", cls: "ghost", title: "Police, tailles et couleurs d'origine (le thème ne change pas)",
            onclick: () => { changerApparence((a) => { delete a.police; a.blocs = {}; }); redessiner(); },
          }),
          bouton({ ico: "x", label: "Fermer", onclick: fermer }))),
      h("div", { class: "meta", textContent: "Enregistré tout de suite, dans ce navigateur." })),

    h("h2", { textContent: "Thème" }),
    ...GROUPES_THEMES.map((g) => h("div", { class: "theme-groupe" },
      h("h3", { textContent: g.nom }),
      h("p", { class: "reglage-aide", textContent: g.aide }),
      h("div", { class: "theme-cartes" }, ...THEMES.filter((t) => t.groupe === g.id).map((t) => {
        const b = h("button", { type: "button", class: "theme-carte", onclick: () => choisirTheme(t.id) },
          h("span", { class: "theme-rond" }), h("span", { textContent: t.nom }));
        b.firstChild.style.background = `linear-gradient(135deg, ${t.fond} 50%, ${t.accent} 50%)`;
        b.setAttribute("aria-pressed", String(t.id === actuel));
        return b;
      })))),

    h("h2", { textContent: "Police de l'appli" }),
    h("p", { class: "reglage-aide", textContent: "Menus, titres et textes. Un bloc peut avoir sa propre police, plus bas." }),
    choixPolice(apparenceCourante().police, "Par défaut", "Police de l'appli", (v) => changerApparence((a) => { a.police = v; })),

    h("h2", { textContent: "Blocs" }),
    h("p", {
      class: "reglage-aide",
      textContent: `Les couleurs choisies ici valent pour les thèmes ${clair ? "clairs" : "sombres"}. Passe sur un thème ${clair ? "sombre" : "clair"} pour régler les autres.`,
    }),
    ...BLOCS_APPARENCE.map((def) => carteBloc(def, outils)));
}
