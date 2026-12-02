// Fenêtres intégrées à l'appli (remplacent prompt() et confirm() du navigateur).
import { h, icon } from "./dom.js";

function ouvrir(contenu, auFermer) {
  const dlg = h("dialog", { class: "dlg" }, contenu);
  // Clic sur le fond (hors de la boîte) = annuler.
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(""); });
  dlg.addEventListener("close", () => { auFermer(dlg.returnValue); dlg.remove(); });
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

/** Demande une confirmation. Résout avec true (confirmé) ou false. */
export function confirmer({ titre, message = "", ok = "Confirmer", annuler = "Annuler", danger = false, focusAnnuler = false }) {
  return new Promise((resolve) => {
    let dlg;
    const valider = h("button", { type: "button", class: `btn ${danger ? "danger-solid" : "primary"}`, textContent: ok, onclick: () => dlg.close("ok") });
    const renoncer = h("button", { type: "button", class: "btn ghost", textContent: annuler, onclick: () => dlg.close("") });
    const box = h("div", { class: "dlg-box" },
      h("div", { class: `dlg-icon${danger ? " danger" : ""}` }, icon(danger ? "trash" : "alert", 18)),
      h("h3", { textContent: titre }),
      message ? h("p", { class: "dlg-msg", textContent: message }) : null,
      h("div", { class: "dlg-actions" },
        renoncer,
        valider));
    dlg = ouvrir(box, (rv) => resolve(rv === "ok"));
    (focusAnnuler ? renoncer : valider).focus();
  });
}
