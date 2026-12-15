// Thèmes de couleur : choix mémorisé dans le navigateur (localStorage).

/** Familles de thèmes (onglets de la barre latérale et page Paramètres). */
export const GROUPES_THEMES = [
  { id: "confort", nom: "Confort", aide: "Reposants pour les yeux : ni noir ni blanc purs, couleurs adoucies. Clair en plein jour, sombre le soir." },
  { id: "sombre", nom: "Sombre", aide: "Fonds très sombres, couleurs vives." },
  { id: "clair", nom: "Clair", aide: "Fonds clairs, pour une pièce bien éclairée." },
];

export const THEMES = [
  { id: "everforest", nom: "Everforest", groupe: "confort", fond: "#2d353b", accent: "#a7c080" },
  { id: "gruvbox", nom: "Gruvbox doux", groupe: "confort", fond: "#32302f", accent: "#d8a657" },
  { id: "nord", nom: "Nord", groupe: "confort", fond: "#2e3440", accent: "#88c0d0" },
  { id: "solarized", nom: "Solarized sombre", groupe: "confort", fond: "#002b36", accent: "#5fb3a8" },
  { id: "kanagawa", nom: "Kanagawa", groupe: "confort", fond: "#1f1f28", accent: "#7e9cd8" },
  { id: "ardoise", nom: "Ardoise", groupe: "confort", fond: "#1d2127", accent: "#8fb3d9" },
  { id: "foret", nom: "Forêt", groupe: "confort", fond: "#1b201d", accent: "#9cc59a" },
  { id: "crepuscule", nom: "Crépuscule", groupe: "confort", fond: "#201d24", accent: "#c3a6d9" },
  { id: "cafe", nom: "Café", groupe: "confort", fond: "#211c18", accent: "#d6a66a" },
  { id: "brume", nom: "Brume", groupe: "confort", fond: "#23262b", accent: "#7fbfb8" },
  { id: "solarized-clair", nom: "Solarized clair", groupe: "confort", clair: true, fond: "#fdf6e3", accent: "#1f6fa8" },
  { id: "everforest-clair", nom: "Everforest clair", groupe: "confort", clair: true, fond: "#f3ead3", accent: "#5f7300" },
  { id: "papier", nom: "Papier", groupe: "confort", clair: true, fond: "#f4ecd8", accent: "#8a5a2b" },
  { id: "sombre", nom: "Sombre", groupe: "sombre", fond: "#0f1117", accent: "#7aa2ff" },
  { id: "ocean", nom: "Océan", groupe: "sombre", fond: "#0b1620", accent: "#2dd4bf" },
  { id: "terminal", nom: "Terminal", groupe: "sombre", fond: "#050805", accent: "#39ff88" },
  { id: "violet", nom: "Nuit violette", groupe: "sombre", fond: "#13101c", accent: "#b794ff" },
  { id: "braise", nom: "Braise", groupe: "sombre", fond: "#15100d", accent: "#ff8a4c" },
  { id: "minuit", nom: "Minuit", groupe: "sombre", fond: "#0a0e1f", accent: "#fbbf24" },
  { id: "graphite", nom: "Graphite", groupe: "sombre", fond: "#161618", accent: "#e8e8ec" },
  { id: "clair", nom: "Clair", groupe: "clair", clair: true, fond: "#f6f7f9", accent: "#3b6ef5" },
  { id: "sable", nom: "Sable", groupe: "clair", clair: true, fond: "#f5f1ea", accent: "#c2622d" },
  { id: "rose", nom: "Rose", groupe: "clair", clair: true, fond: "#fbf5f7", accent: "#d6336c" },
  { id: "menthe", nom: "Menthe", groupe: "clair", clair: true, fond: "#f2f8f5", accent: "#0f9d6e" },
  { id: "lavande", nom: "Lavande", groupe: "clair", clair: true, fond: "#f5f3fb", accent: "#6d4aff" },
];

const CLE = "ops-theme";
const DEFAUT = "sombre";

export function themeCourant() {
  const id = localStorage.getItem(CLE);
  return THEMES.some((t) => t.id === id) ? id : DEFAUT;
}

export function appliquerTheme(id) {
  const theme = THEMES.find((t) => t.id === id) ?? THEMES.find((t) => t.id === DEFAUT);
  document.documentElement.dataset.theme = theme.id;
  try { localStorage.setItem(CLE, theme.id); } catch { /* stockage indisponible : thème non mémorisé */ }
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme.fond);
}
