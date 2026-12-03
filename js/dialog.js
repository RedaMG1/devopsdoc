// Fenêtres intégrées à l'appli (remplacent prompt() et confirm() du navigateur).
import { h, icon } from "./dom.js";

/**
 * Ouvre une fenêtre modale. `dlg.close(valeur)` la ferme et appelle `auFermer(valeur)` tout de suite,
 * une seule fois (sans attendre l'événement « close », que certains navigateurs envoient en retard).
 */
function ouvrir(contenu, auFermer) {
  const dlg = h("dialog", { class: "dlg" }, contenu);
  let fini = false;
  const terminer = (valeur) => {
    if (fini) return;
    fini = true;
    auFermer(valeur);
    dlg.remove();
  };
  const fermer = dlg.close.bind(dlg);
  dlg.close = (valeur = "") => { if (dlg.open) fermer(valeur); terminer(valeur); };
  // Clic sur le fond (hors de la boîte) = annuler.
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(""); });
  // Échap : annuler.
  dlg.addEventListener("cancel", (e) => { e.preventDefault(); dlg.close(""); });
  dlg.addEventListener("close", () => terminer(dlg.returnValue));
  document.body.append(dlg);
  dlg.showModal();
  return dlg;
}

/** Demande un texte. Résout avec la valeur saisie (non vide) ou null si annulé. */
export function demanderTexte({ titre, label = "", valeur = "", ok = "Valider", placeholder = "" }) {
  return new Promise((resolve) => {
    const input = h("input", { class: "dlg-input", value: valeur, placeholder, autocomplete: "off" });
    let dlg;
    const form = h("form", { method: "dialog", class: "dlg-box" },
      h("h3", { textContent: titre }),
      label ? h("label", { class: "dlg-label", textContent: label }) : null,
      input,
      h("div", { class: "dlg-actions" },
        h("button", { type: "button", class: "btn ghost", textContent: "Annuler", onclick: () => dlg.close("") }),
        h("button", { type: "submit", class: "btn primary", textContent: ok })));
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (!input.value.trim()) { input.focus(); return; }
      dlg.close("ok");
    });
    dlg = ouvrir(form, (rv) => resolve(rv === "ok" ? input.value.trim() : null));
    input.focus();
    input.select();
  });
}

/** Icônes proposées (emoji) ; on peut aussi coller n'importe quel emoji. */
export const ICONES = [
  "🐳", "☸️", "🐧", "🪟", "🍎", "🖥️", "💻", "🖨️", "🌐", "🛜", "📡", "🔌",
  "🔒", "🔑", "🛡️", "🔥", "☁️", "🗄️", "💾", "📦", "🚀", "⚙️", "🔧", "🛠️",
  "🧰", "🐍", "☕", "📜", "📝", "📚", "📊", "📈", "🧪", "🐛", "🔍", "🔔",
  "🧱", "🗂️", "📁", "🏭", "🏢", "👤", "👥", "✉️", "📞", "⏱️", "✅", "⚠️",
  "💡", "🎯", "🧩", "🔄", "🧭", "📋", "🗺️", "🤖", "🧠", "🔐", "🧾", "⭐",
];

/**
 * Demande un nom (facultatif : `nom: false`) et une icône.
 * Résout avec { nom, icone } (icone = null si aucune) ou null si annulé.
 */
export function demanderNomIcone({ titre, label = "", valeur = "", icone = null, ok = "Valider", placeholder = "", nom = true }) {
  return new Promise((resolve) => {
    let choisie = icone || null;
    const input = nom ? h("input", { class: "dlg-input", value: valeur, placeholder, autocomplete: "off" }) : null;
    const apercu = h("span", { class: "icone-apercu" });
    const libre = h("input", { class: "icone-libre", placeholder: "ou colle un emoji", autocomplete: "off", maxLength: 16 });
    const grille = h("div", { class: "icone-grille" });
    grille.setAttribute("role", "radiogroup");
    grille.setAttribute("aria-label", "Icône");
    const maj = () => {
      apercu.textContent = choisie || "—";
      for (const b of grille.children) b.setAttribute("aria-checked", String(b.dataset.icone === (choisie ?? "")));
    };
    const choisir = (x) => { choisie = x || null; maj(); };
    grille.append(h("button", { type: "button", class: "icone-choix aucune", title: "Aucune icône", textContent: "∅", onclick: () => { libre.value = ""; choisir(null); } }));
    grille.lastChild.dataset.icone = "";
    grille.lastChild.setAttribute("role", "radio");
    for (const e of ICONES) {
      const b = h("button", { type: "button", class: "icone-choix", title: e, textContent: e, onclick: () => { libre.value = ""; choisir(choisie === e ? null : e); } });
      b.dataset.icone = e;
      b.setAttribute("role", "radio");
      grille.append(b);
    }
    if (choisie && !ICONES.includes(choisie)) libre.value = choisie;
    libre.addEventListener("input", () => choisir(libre.value.trim()));
    let dlg;
    const form = h("form", { method: "dialog", class: "dlg-box dlg-icone" },
      h("h3", { textContent: titre }),
      label ? h("label", { class: "dlg-label", textContent: label }) : null,
      input,
      h("div", { class: "icone-tete" }, h("span", { class: "dlg-label", textContent: "Icône" }), apercu, libre),
      grille,
      h("div", { class: "dlg-actions" },
        h("button", { type: "button", class: "btn ghost", textContent: "Annuler", onclick: () => dlg.close("") }),
        h("button", { type: "submit", class: "btn primary", textContent: ok })));
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (input && !input.value.trim()) { input.focus(); return; }
      dlg.close("ok");
    });
    maj();
    dlg = ouvrir(form, (rv) => resolve(rv === "ok" ? { nom: input ? input.value.trim() : "", icone: choisie } : null));
    if (input) { input.focus(); input.select(); } else grille.querySelector('[aria-checked="true"]')?.focus();
  });
}

/** Demande une confirmation. Résout avec true (confirmé) ou false. */
export function confirmer({ titre, message = "", ok = "Confirmer", danger = false }) {
  return new Promise((resolve) => {
    let dlg;
    const valider = h("button", { type: "button", class: `btn ${danger ? "danger-solid" : "primary"}`, textContent: ok, onclick: () => dlg.close("ok") });
    const box = h("div", { class: "dlg-box" },
      h("div", { class: `dlg-icon${danger ? " danger" : ""}` }, icon(danger ? "trash" : "alert", 18)),
      h("h3", { textContent: titre }),
      message ? h("p", { class: "dlg-msg", textContent: message }) : null,
      h("div", { class: "dlg-actions" },
        h("button", { type: "button", class: "btn ghost", textContent: "Annuler", onclick: () => dlg.close("") }),
        valider));
    dlg = ouvrir(box, (rv) => resolve(rv === "ok"));
    valider.focus();
  });
}
