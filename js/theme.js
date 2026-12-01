// Thèmes de couleur : choix mémorisé dans le navigateur (localStorage).

export const THEMES = [
  { id: "sombre", nom: "Sombre", fond: "#0f1117", accent: "#7aa2ff" },
  { id: "ocean", nom: "Océan", fond: "#0b1620", accent: "#2dd4bf" },
  { id: "terminal", nom: "Terminal", fond: "#050805", accent: "#39ff88" },
  { id: "clair", nom: "Clair", fond: "#f6f7f9", accent: "#3b6ef5" },
  { id: "sable", nom: "Sable", fond: "#f5f1ea", accent: "#c2622d" },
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
