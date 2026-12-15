// Petits utilitaires DOM : création d'éléments (jamais d'innerHTML) et icônes SVG.

/** Création d'éléments DOM (textContent uniquement : jamais d'innerHTML). */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el[k] = v;
  }
  for (const c of children) if (c != null && c !== false) el.append(c);
  return el;
}

const SVG = "http://www.w3.org/2000/svg";

// Tracés d'icônes (grille 24×24, trait). Chaîne = <path d>, objet = autre forme.
const ICONES = {
  search: [{ t: "circle", cx: 11, cy: 11, r: 7 }, "m20 20-3.6-3.6"],
  chevron: ["m9 6 6 6-6 6"],
  up: ["m6 15 6-6 6 6"],
  down: ["m6 9 6 6 6-6"],
  plus: ["M12 5v14", "M5 12h14"],
  pencil: ["M16.9 3.6a2.1 2.1 0 0 1 3 3L8 18.5 4 20l1.5-4Z"],
  trash: ["M4 7h16", "M10 11v6", "M14 11v6", "M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12", "M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"],
  copy: [{ t: "rect", x: 9, y: 9, width: 12, height: 12, rx: 2 }, "M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"],
  check: ["m5 12 5 5L20 7"],
  download: ["M12 4v11", "m7 10 5 5 5-5", "M5 20h14"],
  folder: ["M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"],
  file: ["M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z", "M14 3v5h5", "M9 13h6", "M9 17h4"],
  terminal: ["m5 8 4 4-4 4", "M12 17h7"],
  text: ["M5 6h14", "M5 11h14", "M5 16h9"],
  list: ["m4 6 1.5 1.5L8 5", "m4 12 1.5 1.5L8 11", "m4 18 1.5 1.5L8 17", "M11 6h9", "M11 12h9", "M11 18h9"],
  sub: ["M6 4v10a2 2 0 0 0 2 2h11", "m15 12 4 4-4 4"],
  image: ["M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z", "m4 16 5-5 4 4 2-2 5 5", "M15 9h.01"],
  x: ["M6 6l12 12", "M18 6 6 18"],
  bulb: ["M9 18h6", "M10 21h4", "M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.2h5c0-.9.4-1.6 1.1-2.2A6 6 0 0 0 12 3Z"],
  grip: [{ t: "circle", cx: 9, cy: 6, r: 1 }, { t: "circle", cx: 15, cy: 6, r: 1 }, { t: "circle", cx: 9, cy: 12, r: 1 }, { t: "circle", cx: 15, cy: 12, r: 1 }, { t: "circle", cx: 9, cy: 18, r: 1 }, { t: "circle", cx: 15, cy: 18, r: 1 }],
  link: ["M10 14a4.5 4.5 0 0 0 6.4 0l3.2-3.2a4.5 4.5 0 0 0-6.4-6.4L12 5.6", "M14 10a4.5 4.5 0 0 0-6.4 0l-3.2 3.2a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2"],
  sliders: ["M4 6h9", "M17 6h3", { t: "circle", cx: 15, cy: 6, r: 2 }, "M4 12h3", "M11 12h9", { t: "circle", cx: 9, cy: 12, r: 2 }, "M4 18h11", "M19 18h1", { t: "circle", cx: 17, cy: 18, r: 2 }],
  panel: [{ t: "rect", x: 3, y: 4, width: 18, height: 16, rx: 2 }, "M9 4v16"],
  building: ["M5 21V5a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v16", "M15 10h3a1 1 0 0 1 1 1v10", "M3 21h18", "M8.5 8h3", "M8.5 12h3", "M8.5 16h3"],
  gear: [{ t: "circle", cx: 12, cy: 12, r: 3 }, "M12 2.5v3", "M12 18.5v3", "M2.5 12h3", "M18.5 12h3", "m5.3 5.3 2.1 2.1", "m16.6 16.6 2.1 2.1", "m5.3 18.7 2.1-2.1", "m16.6 7.4 2.1-2.1", { t: "circle", cx: 12, cy: 12, r: 6.5 }],
  paste: ["M9 4h6v3H9z", "M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"],
  expand: ["M4 9V4h5", "M20 9V4h-5", "M4 15v5h5", "M20 15v5h-5"],
  shrink: ["M9 4v5H4", "M15 4v5h5", "M9 20v-5H4", "M15 20v-5h5"],
  alert: ["M12 9v4", "M12 17h.01", "M10.3 3.9 2.5 17.5A2 2 0 0 0 4.2 20.5h15.6a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"],
  refresh: ["M20 11a8 8 0 0 0-14.6-4.5L4 8", "M4 4v4h4", "M4 13a8 8 0 0 0 14.6 4.5L20 16", "M20 20v-4h-4"],
  save: ["M5 4h11l3 3v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z", "M8 4v5h7V4", "M8 20v-6h8v6"],
};

/** Icône SVG décorative (aria-hidden). */
export function icon(nom, taille = 16) {
  const svg = document.createElementNS(SVG, "svg");
  for (const [k, v] of Object.entries({
    viewBox: "0 0 24 24", width: taille, height: taille, fill: "none", stroke: "currentColor",
    "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true", class: "ico",
  })) svg.setAttribute(k, v);
  for (const forme of ICONES[nom] ?? []) {
    const el = document.createElementNS(SVG, typeof forme === "string" ? "path" : forme.t);
    if (typeof forme === "string") el.setAttribute("d", forme);
    else for (const [k, v] of Object.entries(forme)) if (k !== "t") el.setAttribute(k, v);
    svg.append(el);
  }
  return svg;
}
