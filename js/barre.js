// Barre latérale : largeur réglable (poignée à glisser) et bouton pour la masquer.
// Choix mémorisés dans le navigateur (comme le thème) ; appliqués avant l'affichage par index.html.
import { h, icon } from "./dom.js";
import { bornerLargeur, LARGEUR_BARRE } from "./model.js";

const CLE = "ops-barre"; // { largeur, repliee }
const racine = document.documentElement;

function lire() {
  try { return JSON.parse(localStorage.getItem(CLE) ?? "{}") ?? {}; } catch { return {}; }
}
function ecrire(changements) {
  try { localStorage.setItem(CLE, JSON.stringify({ ...lire(), ...changements })); } catch { /* stockage indisponible : non mémorisé */ }
}

let largeur = bornerLargeur(lire().largeur);
let poignee = null;

function appliquerLargeur(px) {
  largeur = bornerLargeur(px);
  racine.style.setProperty("--largeur-barre", `${largeur}px`);
  poignee?.setAttribute("aria-valuenow", String(largeur));
}

export const barreRepliee = () => racine.classList.contains("barre-repliee");

/** Masque (true) ou affiche (false) la barre latérale ; sans argument, inverse. */
export function basculerBarre(repliee = !barreRepliee()) {
  racine.classList.toggle("barre-repliee", repliee);
  ecrire({ repliee });
  (repliee ? document.getElementById("ouvrir-barre") : document.querySelector(".barre-btn"))?.focus({ preventScroll: true });
}

const boutonIcone = (attrs, titre) => {
  const b = h("button", { type: "button", ...attrs, title: titre }, icon("panel", 16));
  b.setAttribute("aria-label", titre);
  return b;
};

export function initBarre() {
  const sidebar = document.getElementById("sidebar");
  appliquerLargeur(largeur);

  sidebar.querySelector(".brand").append(boutonIcone(
    { class: "btn ghost icon-only barre-btn", onclick: () => basculerBarre(true) }, "Masquer la barre latérale (Ctrl+B)"));
  document.body.append(boutonIcone(
    { id: "ouvrir-barre", class: "btn icon-only", onclick: () => basculerBarre(false) }, "Afficher la barre latérale (Ctrl+B)"));

  // Poignée sur le bord droit : glisser pour régler la largeur, double-clic pour revenir à la largeur par défaut.
  poignee = h("div", { class: "poignee-barre", title: "Glisser pour élargir ou rétrécir la barre (double-clic : largeur par défaut)" });
  poignee.tabIndex = 0;
  for (const [k, v] of Object.entries({
    role: "separator", "aria-orientation": "vertical", "aria-label": "Largeur de la barre latérale",
    "aria-valuemin": LARGEUR_BARRE.min, "aria-valuemax": LARGEUR_BARRE.max, "aria-valuenow": largeur,
  })) poignee.setAttribute(k, String(v));
  sidebar.append(poignee);

  let depart = null; // { x, largeur } pendant le glisser
  poignee.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    poignee.setPointerCapture(e.pointerId);
    depart = { x: e.clientX, largeur };
    document.body.classList.add("redim-barre");
  });
  poignee.addEventListener("pointermove", (e) => {
    if (depart) appliquerLargeur(depart.largeur + e.clientX - depart.x);
  });
  const finir = () => {
    if (!depart) return;
    depart = null;
    document.body.classList.remove("redim-barre");
    ecrire({ largeur });
  };
  poignee.addEventListener("pointerup", finir);
  poignee.addEventListener("pointercancel", finir);
  poignee.addEventListener("dblclick", () => { appliquerLargeur(LARGEUR_BARRE.defaut); ecrire({ largeur }); });
  poignee.addEventListener("keydown", (e) => {
    const pas = e.shiftKey ? 64 : 16;
    const cible = { ArrowLeft: largeur - pas, ArrowRight: largeur + pas, Home: LARGEUR_BARRE.min, End: LARGEUR_BARRE.max }[e.key];
    if (cible === undefined) return;
    e.preventDefault();
    appliquerLargeur(cible);
    ecrire({ largeur });
  });

  // Ctrl+B : masquer / afficher (pas pendant la saisie dans un champ).
  document.addEventListener("keydown", (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "b") return;
    if (e.target.closest?.("input, textarea, select, [contenteditable]") || document.querySelector("dialog[open]")) return;
    e.preventDefault();
    basculerBarre();
  });
}
