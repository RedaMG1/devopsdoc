// Réglages d'apparence (page Paramètres) : police, taille et couleurs des blocs.
// Mémorisés dans le navigateur, comme le thème ; appliqués par des variables CSS sur <html>.
import { normaliserApparence, variablesApparence } from "./model.js";
import { THEMES, themeCourant } from "./theme.js";

const CLE = "ops-apparence";

function lire() {
  try { return normaliserApparence(JSON.parse(localStorage.getItem(CLE) ?? "null")); } catch { return normaliserApparence(null); }
}

let apparence = lire();
let posees = []; // variables CSS posées par la dernière application

/** Le thème affiché est-il clair ? (les couleurs des blocs sont réglées à part pour les thèmes clairs et sombres) */
export const themeClair = () => THEMES.find((t) => t.id === themeCourant())?.clair === true;

export const apparenceCourante = () => apparence;

/** Pose les variables CSS des réglages pour le thème affiché. */
export function appliquerApparence() {
  const style = document.documentElement.style;
  for (const v of posees) style.removeProperty(v);
  const vars = variablesApparence(apparence, themeClair());
  for (const [k, v] of Object.entries(vars)) style.setProperty(k, v);
  posees = Object.keys(vars);
}

/** Modifie une copie des réglages avec `fn`, l'applique et la mémorise. */
export function changerApparence(fn) {
  const copie = structuredClone(apparence);
  fn(copie);
  apparence = normaliserApparence(copie);
  appliquerApparence();
  try { localStorage.setItem(CLE, JSON.stringify(apparence)); } catch { /* stockage indisponible : réglages non mémorisés */ }
}
