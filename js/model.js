// Logique pure du carnet (aucun import, aucun accès DOM).

/** Normalise des étapes potentiellement malformées. */
export function normalizeEtapes(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.filter((e) => e && typeof e === "object").map((e) => ({
    titre: typeof e.titre === "string" ? e.titre : "",
    blocs: (Array.isArray(e.blocs) ? e.blocs : [])
      .filter((b) => b && (b.type === "texte" || b.type === "commande"))
      .map((b) => ({ type: b.type, contenu: typeof b.contenu === "string" ? b.contenu : "" })),
  }));
}

/** Normalise les fins de ligne, retire par ligne les espaces de fin et un `$ ` initial (pas `# `, commentaire shell/YAML), puis les lignes vides aux extrémités. */
export function cleanCommand(text) {
  const lignes = String(text ?? "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.replace(/[ \t]+$/, "").replace(/^[ \t]*\$ /, ""));
  while (lignes.length && lignes[0] === "") lignes.shift();
  while (lignes.length && lignes[lignes.length - 1] === "") lignes.pop();
  return lignes.join("\n");
}

/** Minuscules sans accents. */
export function normalizeText(s) {
  return String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

/** Recherche plein texte ; tous les mots de la requête doivent être présents. */
export function searchNotes(domaines, sujets, query) {
  const mots = normalizeText(query).split(/\s+/).filter(Boolean);
  if (!mots.length) return [];
  const results = [];
  for (const s of sujets) {
    const domaineNom = domaines.find((d) => d.id === s.domaine_id)?.nom ?? "";
    const etapes = normalizeEtapes(s.etapes);
    const contenus = etapes.flatMap((e) => e.blocs.map((b) => b.contenu));
    const haystack = normalizeText(
      [domaineNom, s.titre, ...etapes.map((e) => e.titre), ...contenus].join("\n"),
    );
    if (!mots.every((m) => haystack.includes(m))) continue;
    const hit = contenus.find((c) => normalizeText(c).includes(mots[0]));
    results.push({
      sujetId: s.id, domaineNom, titre: s.titre,
      extrait: hit ? hit.slice(0, 80) : "",
    });
  }
  return results;
}

/** Déplace un élément de `delta` (-1|1) ; renvoie toujours un nouveau tableau. */
export function moveItem(arr, index, delta) {
  const out = [...arr];
  const j = index + delta;
  if (index < 0 || index >= out.length || j < 0 || j >= out.length) return out;
  [out[index], out[j]] = [out[j], out[index]];
  return out;
}

/** Construit l'objet d'export JSON, trié par position. */
export function buildExport(domaines, sujets, now) {
  const byPos = (a, b) => (a.position ?? 0) - (b.position ?? 0);
  return {
    version: 1,
    exporte_le: now.toISOString(),
    domaines: [...domaines].sort(byPos).map((d) => ({
      nom: d.nom,
      sujets: sujets.filter((s) => s.domaine_id === d.id).sort(byPos).map((s) => ({
        titre: s.titre,
        etapes: normalizeEtapes(s.etapes),
      })),
    })),
  };
}

/** Nom de fichier d'export (date locale). */
export function exportFilename(now) {
  const p = (n) => String(n).padStart(2, "0");
  return `carnet-devops-${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}.json`;
}
