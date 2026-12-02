// Thèmes de couleur : choix mémorisé dans le navigateur (localStorage).

export const THEMES = [
  { id: "sombre", nom: "Sombre", fond: "#0f1117", accent: "#7aa2ff" },
  { id: "ardoise", nom: "Ardoise (doux)", fond: "#1d2127", accent: "#8fb3d9" },
  { id: "foret", nom: "Forêt (doux)", fond: "#1b201d", accent: "#9cc59a" },
  { id: "crepuscule", nom: "Crépuscule (doux)", fond: "#201d24", accent: "#c3a6d9" },
  { id: "cafe", nom: "Café (doux)", fond: "#211c18", accent: "#d6a66a" },
  { id: "brume", nom: "Brume (doux)", fond: "#23262b", accent: "#7fbfb8" },
  { id: "ocean", nom: "Océan", fond: "#0b1620", accent: "#2dd4bf" },
  { id: "terminal", nom: "Terminal", fond: "#050805", accent: "#39ff88" },
  { id: "violet", nom: "Nuit violette", fond: "#13101c", accent: "#b794ff" },
  { id: "braise", nom: "Braise", fond: "#15100d", accent: "#ff8a4c" },
  { id: "minuit", nom: "Minuit", fond: "#0a0e1f", accent: "#fbbf24" },
  { id: "graphite", nom: "Graphite", fond: "#161618", accent: "#e8e8ec" },
  { id: "clair", nom: "Clair", fond: "#f6f7f9", accent: "#3b6ef5" },
  { id: "sable", nom: "Sable", fond: "#f5f1ea", accent: "#c2622d" },
  { id: "rose", nom: "Rose", fond: "#fbf5f7", accent: "#d6336c" },
  { id: "menthe", nom: "Menthe", fond: "#f2f8f5", accent: "#0f9d6e" },
  { id: "lavande", nom: "Lavande", fond: "#f5f3fb", accent: "#6d4aff" },
];

const CLE = "carnet-theme";

export function themeCourant() {
  const id = localStorage.getItem(CLE);
  return THEMES.some((t) => t.id === id) ? id : THEMES[0].id;
}

export function appliquerTheme(id) {
  const theme = THEMES.find((t) => t.id === id) ?? THEMES[0];
  document.documentElement.dataset.theme = theme.id;
  try { localStorage.setItem(CLE, theme.id); } catch { /* stockage indisponible : thème non mémorisé */ }
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme.fond);
}
