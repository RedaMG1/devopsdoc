import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizeEtapes, cleanCommand, normalizeText, searchNotes,
  moveItem, buildExport, exportFilename, texteBloc, trouverPartie, NIVEAUX_MAX, compterTaches, compterCommandes, basculerTache, changerStatut, STATUTS, grouperBlocs, cleEtape, cleTache, normalizeCoches, basculerCoche, progressionSuivi, normalizeIcone, retirerSudo, contientSudo, deplacerBloc, arbreSujets, ancetresSujet, decouperVariables, profondeurEtape, texteEtape, variablesEtapes, adapterTexte, valeursAdaptation, deplacerSujet, bornerLargeur, LARGEUR_BARRE,
  deplacerDomaine, supprimerPartie, decouperCouleurs, retirerCouleurs, estExtraitYaml, colorierTexte, normaliserApparence, variablesApparence, contraste,
} from "../js/model.js";

test("normalizeEtapes : entrées invalides", () => {
  assert.deepEqual(normalizeEtapes(null), []);
  assert.deepEqual(normalizeEtapes("x"), []);
  assert.deepEqual(normalizeEtapes([{}]), [{ titre: "", blocs: [], sousEtapes: [] }]);
});

test("normalizeEtapes : ignore les blocs de type inconnu", () => {
  const raw = [{ titre: "A", blocs: [{ type: "commande", contenu: "ls" }, { type: "video" }] }];
  assert.deepEqual(normalizeEtapes(raw), [{ titre: "A", blocs: [{ type: "commande", contenu: "ls" }], sousEtapes: [] }]);
});

test("cleanCommand", () => {
  assert.equal(cleanCommand("$ sudo swapoff -a"), "sudo swapoff -a");
  assert.equal(
    cleanCommand("\n$ kubeadm init \\\n  --pod-network-cidr=10.244.0.0/16\n"),
    "kubeadm init \\\n  --pod-network-cidr=10.244.0.0/16",
  );
  assert.equal(cleanCommand("echo $HOME"), "echo $HOME");
  assert.equal(cleanCommand("cat <<EOF\n# x\nEOF\n"), "cat <<EOF\n# x\nEOF");
  assert.equal(cleanCommand("# install docker\n$ apt install docker.io"), "# install docker\napt install docker.io");
  assert.equal(cleanCommand("$ ls -la\r\n$ pwd\r\n"), "ls -la\npwd");
});

test("cleanCommand : espaces parasites", () => {
  assert.equal(cleanCommand("ls -la\n  "), "ls -la");
  assert.equal(cleanCommand("\n   \n$ ls"), "ls");
  assert.equal(cleanCommand("kubeadm init \\ \n  --x"), "kubeadm init \\\n  --x");
  assert.equal(cleanCommand("   $ kubectl get pods"), "kubectl get pods");
  assert.equal(cleanCommand("a\n  b  \n\n  c"), "a\n  b\n\n  c");
});

test("normalizeText", () => {
  assert.equal(normalizeText("Étape Été"), "etape ete");
});

const domaines = [{ id: "d1", nom: "Kubernetes" }];
const sujets = [{
  id: "s1", domaine_id: "d1", titre: "Installation",
  etapes: [{ titre: "Étape 1", blocs: [{ type: "commande", contenu: "sudo apt install -y kubeadm" }] }],
}];

test("searchNotes", () => {
  const r = searchNotes(domaines, sujets, "etape install");
  assert.equal(r.length, 1);
  assert.equal(r[0].sujetId, "s1");
  const k = searchNotes(domaines, sujets, "KUBEADM");
  assert.equal(k.length, 1);
  assert.match(k[0].extrait, /kubeadm/);
  assert.deepEqual(searchNotes(domaines, sujets, "docker"), []);
  assert.deepEqual(searchNotes(domaines, sujets, ""), []);
});

test("moveItem", () => {
  const a = [1, 2, 3];
  assert.deepEqual(moveItem(a, 0, 1), [2, 1, 3]);
  assert.deepEqual(moveItem(a, 0, -1), [1, 2, 3]);
  assert.deepEqual(a, [1, 2, 3]);
});

test("buildExport trie par position", () => {
  const ds = [{ id: "a", nom: "A", position: 1 }, { id: "b", nom: "B", position: 0 }];
  const out = buildExport(ds, [], new Date(2026, 10, 30));
  assert.equal(out.version, 1);
  assert.deepEqual(out.domaines.map((d) => d.nom), ["B", "A"]);
});

test("exportFilename", () => {
  assert.equal(exportFilename(new Date(2026, 10, 30)), "ops-2026-11-30.json");
});

test("normalizeEtapes : sous-étapes et checklists", () => {
  const raw = [{
    titre: "VM",
    blocs: [{ type: "taches", items: [{ texte: "Créer", fait: true }, { texte: 3, fait: "oui" }, null] }],
    sousEtapes: [{ titre: "Réseau", blocs: [{ type: "commande", contenu: "ip a" }, { type: "video" }], sousEtapes: [{}] }, "x"],
  }];
  assert.deepEqual(normalizeEtapes(raw), [{
    titre: "VM",
    blocs: [{ type: "taches", items: [{ texte: "Créer", fait: true }, { texte: "", fait: false }] }],
    sousEtapes: [{ titre: "Réseau", blocs: [{ type: "commande", contenu: "ip a" }], sousEtapes: [{ titre: "", blocs: [], sousEtapes: [] }] }],
  }]);
  assert.deepEqual(normalizeEtapes([{ blocs: [{ type: "taches" }] }])[0].blocs, [{ type: "taches", items: [] }]);
});

const riche = normalizeEtapes([{
  titre: "VM",
  blocs: [{ type: "commande", contenu: "a" }, { type: "taches", items: [{ texte: "Créer la VM", fait: true }, { texte: "Ouvrir 6443", fait: false }] }],
  sousEtapes: [{
    titre: "Swap", blocs: [{ type: "commande", contenu: "sudo swapoff -a" }, { type: "taches", items: [{ texte: "Vérifier", fait: false }] }],
    sousEtapes: [{ titre: "Fstab", blocs: [{ type: "commande", contenu: "sudo sed -i '/ swap / s/^/#/' /etc/fstab" }, { type: "taches", items: [{ texte: "Redémarrer", fait: false }] }] }],
  }],
}]);

test("texteBloc, compterTaches, compterCommandes", () => {
  assert.equal(texteBloc({ type: "texte", contenu: "x" }), "x");
  assert.equal(texteBloc(riche[0].blocs[1]), "Créer la VM\nOuvrir 6443");
  assert.deepEqual(compterTaches(riche), { faites: 1, total: 4 });
  assert.equal(compterCommandes(riche), 3);
  assert.deepEqual(compterTaches([]), { faites: 0, total: 0 });
});

test("basculerTache : étape et sous-étape, sans muter l'original", () => {
  const a = basculerTache(riche, { chemin: [0], bloc: 1, item: 1 });
  assert.equal(a[0].blocs[1].items[1].fait, true);
  assert.equal(riche[0].blocs[1].items[1].fait, false);
  const b = basculerTache(riche, { chemin: [0, 0], bloc: 1, item: 0 });
  assert.equal(b[0].sousEtapes[0].blocs[1].items[0].fait, true);
  assert.equal(riche[0].sousEtapes[0].blocs[1].items[0].fait, false);
  // Chemin invalide ou bloc qui n'est pas une checklist : rien ne change.
  const c = basculerTache(riche, { chemin: [0, 0, 0], bloc: 1, item: 0 });
  assert.equal(c[0].sousEtapes[0].sousEtapes[0].blocs[1].items[0].fait, true);
  assert.equal(riche[0].sousEtapes[0].sousEtapes[0].blocs[1].items[0].fait, false);
  assert.deepEqual(basculerTache(riche, { chemin: [0], bloc: 0, item: 0 }), riche);
  assert.deepEqual(basculerTache(riche, { chemin: [5], bloc: 0, item: 0 }), riche);
  assert.deepEqual(basculerTache(riche, { chemin: [0, 3], bloc: 0, item: 0 }), riche);
  assert.deepEqual(basculerTache(riche, { chemin: [], bloc: 0, item: 0 }), riche);
});

test("searchNotes : sous-étapes et tâches", () => {
  const ss = [{ id: "s2", domaine_id: "d1", titre: "Setup", etapes: riche }];
  assert.equal(searchNotes(domaines, ss, "swapoff").length, 1);
  assert.equal(searchNotes(domaines, ss, "swap").length, 1);
  const r = searchNotes(domaines, ss, "6443");
  assert.equal(r.length, 1);
  assert.match(r[0].extrait, /6443/);
});

test("buildExport garde sous-étapes et checklists", () => {
  const out = buildExport(domaines, [{ id: "s2", domaine_id: "d1", titre: "Setup", position: 0, etapes: riche }], new Date(2026, 11, 1));
  assert.deepEqual(out.domaines[0].sujets[0].etapes, riche);
});

test("imbrication : trouverPartie et limite de profondeur", () => {
  assert.equal(trouverPartie(riche, [0, 0, 0]).titre, "Fstab");
  assert.equal(trouverPartie(riche, [0, 1]), undefined);
  assert.equal(trouverPartie(riche, []), undefined);
  let raw = [{ titre: "n1" }];
  let feuille = raw[0];
  for (let n = 2; n <= NIVEAUX_MAX + 2; n++) { feuille.sousEtapes = [{ titre: "n" + n }]; feuille = feuille.sousEtapes[0]; }
  const norm = normalizeEtapes(raw);
  assert.equal(trouverPartie(norm, Array(NIVEAUX_MAX).fill(0)).titre, "n" + NIVEAUX_MAX);
  assert.deepEqual(trouverPartie(norm, Array(NIVEAUX_MAX).fill(0)).sousEtapes, []);
});

test("searchNotes : trouve au 3e niveau", () => {
  const r = searchNotes(domaines, [{ id: "s3", domaine_id: "d1", titre: "T", etapes: riche }], "fstab redemarrer");
  assert.equal(r.length, 1);
});

test("normalizeEtapes : statut et blocs image", () => {
  const raw = [{
    titre: "A", statut: "encours",
    blocs: [{ type: "image", src: "s/a.webp", legende: "Capture" }, { type: "image", src: "" }, { type: "image", src: "s/b.webp" }],
    sousEtapes: [{ titre: "B", statut: "nimporte" }, { titre: "C", statut: "bloque" }],
  }];
  assert.deepEqual(normalizeEtapes(raw), [{
    titre: "A", statut: "encours",
    blocs: [{ type: "image", src: "s/a.webp", legende: "Capture" }, { type: "image", src: "s/b.webp", legende: "" }],
    sousEtapes: [{ titre: "B", blocs: [], sousEtapes: [] }, { titre: "C", blocs: [], sousEtapes: [], statut: "bloque" }],
  }]);
  assert.deepEqual(STATUTS.map((s) => s.id), ["afaire", "encours", "fait", "bloque", "alternative"]);
});

test("changerStatut : copie, statut vide = retiré, chemin invalide = inchangé", () => {
  const e = normalizeEtapes([{ titre: "A", sousEtapes: [{ titre: "B" }] }]);
  const a = changerStatut(e, [0, 0], "fait");
  assert.equal(a[0].sousEtapes[0].statut, "fait");
  assert.equal(e[0].sousEtapes[0].statut, undefined);
  assert.equal("statut" in changerStatut(a, [0, 0], "")[0].sousEtapes[0], false);
  assert.deepEqual(changerStatut(e, [3], "fait"), e);
  assert.deepEqual(changerStatut(e, [0], "inconnu"), e);
});

test("searchNotes : légende d'image", () => {
  const ss = [{ id: "s4", domaine_id: "d1", titre: "T", etapes: [{ titre: "x", blocs: [{ type: "image", src: "a.webp", legende: "Gestion de l'impression" }] }] }];
  assert.equal(searchNotes(domaines, ss, "impression").length, 1);
  assert.equal(texteBloc({ type: "image", src: "a", legende: "L" }), "L");
});

test("normalizeEtapes : bloc facultatif (astuce) conservé sur tous les types, absent sinon", () => {
  const blocs = [
    { type: "texte", contenu: "a", facultatif: true },
    { type: "commande", contenu: "b", facultatif: true },
    { type: "taches", items: [], facultatif: true },
    { type: "image", src: "s/a.webp", legende: "", facultatif: true },
  ];
  assert.deepEqual(normalizeEtapes([{ titre: "A", blocs }])[0].blocs, blocs);
  assert.deepEqual(
    normalizeEtapes([{ titre: "A", blocs: [{ type: "texte", contenu: "a", facultatif: "oui" }, { type: "texte", contenu: "b", facultatif: false }] }])[0].blocs,
    [{ type: "texte", contenu: "a" }, { type: "texte", contenu: "b" }],
  );
});

test("grouperBlocs : les blocs facultatifs qui se suivent forment une seule astuce, les index sont gardés", () => {
  const b = (contenu, facultatif) => ({ type: "texte", contenu, ...(facultatif ? { facultatif: true } : {}) });
  const g = grouperBlocs([b("a"), b("b", true), b("c", true), b("d"), b("e", true)]);
  assert.deepEqual(g.map((x) => [x.facultatif, x.blocs.map((y) => y.index)]), [[false, [0]], [true, [1, 2]], [false, [3]], [true, [4]]]);
  assert.equal(g[1].blocs[1].bloc.contenu, "c");
  assert.deepEqual(grouperBlocs([]), []);
});

test("suivis : clés d'étape et de tâche", () => {
  assert.equal(cleEtape([0]), "0");
  assert.equal(cleEtape([2, 0, 1]), "2.0.1");
  assert.equal(cleTache([0, 1], 2, 3), "0.1:2:3");
});

test("suivis : normalizeCoches ne garde que les valeurs true", () => {
  assert.deepEqual(normalizeCoches({ "0": true, "1": false, "0.1": "oui", "2:0:1": true }), { "0": true, "2:0:1": true });
  assert.deepEqual(normalizeCoches(null), {});
  assert.deepEqual(normalizeCoches([true]), {});
});

test("suivis : basculerCoche renvoie une copie, décocher retire la clé", () => {
  const a = basculerCoche({}, "0.1");
  assert.deepEqual(a, { "0.1": true });
  const b = basculerCoche(a, "0.1");
  assert.deepEqual(b, {});
  assert.deepEqual(a, { "0.1": true });
});

test("suivis : progression sur toutes les étapes et sous-étapes", () => {
  const e = normalizeEtapes([{ titre: "A", sousEtapes: [{ titre: "A1" }, { titre: "A2", sousEtapes: [{ titre: "A2a" }] }] }, { titre: "B" }]);
  assert.deepEqual(progressionSuivi(e, {}), { faites: 0, total: 5 });
  assert.deepEqual(progressionSuivi(e, { "0": true, "0.1.0": true, "1": true, "9": true, "0:0:0": true }), { faites: 3, total: 5 });
  assert.deepEqual(progressionSuivi([], { "0": true }), { faites: 0, total: 0 });
});

test("normalizeIcone : emoji court, sinon null", () => {
  assert.equal(normalizeIcone(" 🐳 "), "🐳");
  assert.equal(normalizeIcone(""), null);
  assert.equal(normalizeIcone(null), null);
  assert.equal(normalizeIcone("x".repeat(40)), null);
});

test("buildExport : icônes et suivis", () => {
  const d = [{ id: "d1", nom: "K8s", position: 0, icone: "☸️" }];
  const s = [{ id: "s1", domaine_id: "d1", titre: "T", position: 0, icone: "🐳", etapes: [] }];
  const out = buildExport(d, s, new Date(2026, 11, 3), [{ id: "x", sujet_id: "s1", nom: "PC 1", coches: { "0": true }, created_at: "2026-12-03T10:00:00Z" }]);
  assert.equal(out.domaines[0].icone, "☸️");
  assert.equal(out.domaines[0].sujets[0].icone, "🐳");
  assert.deepEqual(out.domaines[0].sujets[0].suivis, [{ nom: "PC 1", coches: { "0": true }, cree_le: "2026-12-03T10:00:00Z" }]);
  const sansRien = buildExport([{ id: "d1", nom: "K", position: 0 }], [{ id: "s1", domaine_id: "d1", titre: "T", position: 0, etapes: [] }], new Date());
  assert.equal("icone" in sansRien.domaines[0], false);
  assert.equal("suivis" in sansRien.domaines[0].sujets[0], false);
});

test("retirerSudo : retire sudo en tête de commande", () => {
  assert.equal(retirerSudo("sudo apt update"), "apt update");
  assert.equal(retirerSudo("  sudo  systemctl restart kubelet"), "  systemctl restart kubelet");
  assert.equal(retirerSudo("$ sudo ls"), "$ ls");
  assert.equal(retirerSudo("sudo apt update\nsudo apt install -y curl"), "apt update\napt install -y curl");
  assert.equal(retirerSudo("sudo a && sudo b || sudo c; sudo d | sudo tee f"), "a && b || c; d | tee f");
  assert.equal(retirerSudo("echo $(sudo cat /etc/x)"), "echo $(cat /etc/x)");
});

test("retirerSudo : laisse le reste intact", () => {
  assert.equal(retirerSudo("sudo -i"), "sudo -i"); // option : on ne touche pas
  assert.equal(retirerSudo("sudo -E env"), "sudo -E env");
  assert.equal(retirerSudo("echo sudo apt"), "echo sudo apt"); // argument, pas une commande
  assert.equal(retirerSudo("sudoers"), "sudoers");
  assert.equal(retirerSudo("ls /etc/sudoers.d"), "ls /etc/sudoers.d");
  assert.equal(retirerSudo(""), "");
  assert.equal(retirerSudo(undefined), "");
});

test("contientSudo", () => {
  assert.equal(contientSudo("sudo apt update"), true);
  assert.equal(contientSudo("kubectl get pods\nsudo reboot"), true);
  assert.equal(contientSudo("sudo -i"), false);
  assert.equal(contientSudo("visudo"), false);
  assert.equal(contientSudo(""), false);
});

test("deplacerBloc : dans la même étape", () => {
  const b = (x) => ({ type: "texte", contenu: x });
  const etapes = normalizeEtapes([{ titre: "1", blocs: [b("a"), b("b"), b("c")] }]);
  const ordre = (e) => e[0].blocs.map((x) => x.contenu).join("");
  // position = index d'insertion dans la liste telle qu'affichée (avant de retirer le bloc)
  assert.equal(ordre(deplacerBloc(etapes, { chemin: [0], index: 0 }, { chemin: [0], position: 3 })), "bca");
  assert.equal(ordre(deplacerBloc(etapes, { chemin: [0], index: 0 }, { chemin: [0], position: 2 })), "bac");
  assert.equal(ordre(deplacerBloc(etapes, { chemin: [0], index: 2 }, { chemin: [0], position: 0 })), "cab");
  assert.equal(ordre(deplacerBloc(etapes, { chemin: [0], index: 1 }, { chemin: [0], position: 1 })), "abc");
  assert.equal(ordre(deplacerBloc(etapes, { chemin: [0], index: 1 }, { chemin: [0], position: 2 })), "abc");
  assert.equal(ordre(etapes), "abc"); // l'original n'est pas modifié
});

test("deplacerBloc : vers une autre étape ou sous-étape", () => {
  const b = (x) => ({ type: "texte", contenu: x });
  const etapes = normalizeEtapes([
    { titre: "1", blocs: [b("a"), b("b")], sousEtapes: [{ titre: "1.1", blocs: [] }] },
    { titre: "2", blocs: [b("c")] },
  ]);
  const r = deplacerBloc(etapes, { chemin: [0], index: 1 }, { chemin: [1], position: 0 });
  assert.deepEqual(r[0].blocs.map((x) => x.contenu), ["a"]);
  assert.deepEqual(r[1].blocs.map((x) => x.contenu), ["b", "c"]);
  const r2 = deplacerBloc(etapes, { chemin: [1], index: 0 }, { chemin: [0, 0], position: 0 });
  assert.deepEqual(r2[0].sousEtapes[0].blocs.map((x) => x.contenu), ["c"]);
  assert.deepEqual(r2[1].blocs, []);
});

test("deplacerBloc : chemins invalides = copie inchangée", () => {
  const etapes = normalizeEtapes([{ titre: "1", blocs: [{ type: "texte", contenu: "a" }] }]);
  assert.deepEqual(deplacerBloc(etapes, { chemin: [5], index: 0 }, { chemin: [0], position: 0 }), etapes);
  assert.deepEqual(deplacerBloc(etapes, { chemin: [0], index: 3 }, { chemin: [0], position: 0 }), etapes);
  assert.deepEqual(deplacerBloc(etapes, { chemin: [0], index: 0 }, { chemin: [9], position: 0 }), etapes);
});

// ---------- Sous-sujets ----------
const sj = (id, parent_id = null, position = 0, domaine_id = "d1") => ({ id, titre: id.toUpperCase(), domaine_id, parent_id, position, etapes: [] });
const forme = (arbre) => arbre.map((n) => (n.enfants.length ? { [n.sujet.id]: forme(n.enfants) } : n.sujet.id));

test("arbreSujets : sujets à la racine et sous-sujets, triés par position", () => {
  const sujets = [sj("a", null, 1), sj("b", null, 0), sj("a2", "a", 1), sj("a1", "a", 0), sj("a1x", "a1"), sj("z", null, 0, "d2")];
  assert.deepEqual(forme(arbreSujets(sujets, "d1")), ["b", { a: [{ a1: ["a1x"] }, "a2"] }]);
  assert.deepEqual(forme(arbreSujets(sujets, "d2")), ["z"]);
});

test("arbreSujets : parent introuvable, dans un autre domaine ou boucle = affiché à la racine", () => {
  const sujets = [sj("a", "inconnu"), sj("b", "z", 1), sj("z", null, 0, "d2"), sj("c", "d", 2), sj("d", "c", 3)];
  const ids = (arbre) => arbre.flatMap((n) => [n.sujet.id, ...ids(n.enfants)]);
  assert.deepEqual(ids(arbreSujets(sujets, "d1")).sort(), ["a", "b", "c", "d"]); // chacun une seule fois
  assert.deepEqual(forme(arbreSujets(sujets, "d1")).slice(0, 2), ["a", "b"]);
});

test("ancetresSujet : du plus haut au parent direct", () => {
  const sujets = [sj("a"), sj("b", "a"), sj("c", "b"), sj("x", "y"), sj("y", "x"), sj("o", "z"), sj("z", null, 0, "d2")];
  assert.deepEqual(ancetresSujet(sujets, "c").map((s) => s.id), ["a", "b"]);
  assert.deepEqual(ancetresSujet(sujets, "a"), []);
  assert.deepEqual(ancetresSujet(sujets, "inconnu"), []);
  assert.ok(ancetresSujet(sujets, "x").length <= 1); // boucle : s'arrête
  assert.deepEqual(ancetresSujet(sujets, "o"), []); // parent dans un autre domaine : ignoré
});

test("buildExport : sous-sujets imbriqués", () => {
  const out = buildExport([{ id: "d1", nom: "D", position: 0 }], [sj("a"), sj("b", "a")], new Date(2026, 11, 8));
  assert.equal(out.domaines[0].sujets.length, 1);
  assert.equal(out.domaines[0].sujets[0].titre, "A");
  assert.deepEqual(out.domaines[0].sujets[0].sous_sujets.map((s) => s.titre), ["B"]);
});

// ---------- Noms à remplacer (nom-appli, nom-cluster…) ----------
const segs = (t) => decouperVariables(t).map((s) => (s.variable ? `[${s.texte}]` : s.texte)).join("");

test("decouperVariables : repère les noms à remplacer", () => {
  assert.equal(segs("kubectl get svc nom-appli -n nom-namespace"), "kubectl get svc [nom-appli] -n [nom-namespace]");
  assert.equal(segs("kubectl config use-context kind-nom-cluster"), "kubectl config use-context kind-[nom-cluster]");
  assert.equal(segs("kubectl label nodes nom-cluster-worker nom-cluster-worker2"), "kubectl label nodes [nom-cluster]-worker [nom-cluster]-worker2");
  assert.equal(segs("image: nom-appli:v1\ncd /home/it_rha/nom-dossier/nom-appli"), "image: [nom-appli]:v1\ncd /home/it_rha/[nom-dossier]/[nom-appli]");
  assert.equal(segs("kind create cluster --name ici-nom"), "kind create cluster --name [ici-nom]");
});

test("decouperVariables : ip-… est une variable, avec tous ses mots", () => {
  assert.equal(segs("address ip-vm/24\ngateway ip-passerelle"), "address [ip-vm]/24\ngateway [ip-passerelle]");
  assert.equal(segs("ssh nom-utilisateur@ip-vm-dns"), "ssh [nom-utilisateur]@[ip-vm-dns]");
  assert.equal(segs("ip -br a ; skip-x ; --ip-family ; strip-y"), "ip -br a ; skip-x ; --ip-family ; strip-y");
  assert.equal(adapterTexte("ip-vm et ip-vm-dns", { "ip-vm": "10.0.0.5" }), "10.0.0.5 et ip-vm-dns");
});

test("decouperVariables : laisse le reste intact", () => {
  assert.equal(segs("prenom-x renom-y nom- nom"), "prenom-x renom-y nom- nom");
  assert.equal(segs("Nom-Appli"), "Nom-Appli");
  assert.deepEqual(decouperVariables(""), []);
  assert.deepEqual(decouperVariables("ls -la"), [{ texte: "ls -la", variable: false }]);
  assert.equal(decouperVariables("a nom-x b").map((s) => s.texte).join(""), "a nom-x b"); // texte reconstitué à l'identique
});

test("decouperVariables : mon-… et <…> sont aussi à remplacer", () => {
  assert.equal(segs("host: nom-appli.mon-domaine"), "host: [nom-appli].[mon-domaine]");
  assert.equal(segs("ssh -p 22 <utilisateur>@10.22.47.253"), "ssh -p 22 [<utilisateur>]@10.22.47.253");
  assert.equal(segs("vlan <n°VLAN> untagged 12"), "vlan [<n°VLAN>] untagged 12");
  assert.equal(segs("show mac-address <MAC> : sur quel port"), "show mac-address [<MAC>] : sur quel port");
  // heredocs, redirections et comparaisons : rien
  assert.equal(segs("cat > f <<'YAML'\nx\nYAML"), "cat > f <<'YAML'\nx\nYAML");
  assert.equal(segs("sudo tee f >/dev/null <<'EOF'"), "sudo tee f >/dev/null <<'EOF'");
  assert.equal(segs("if [ a < b ] && c > d"), "if [ a < b ] && c > d");
  assert.equal(segs("simon-x amon-y"), "simon-x amon-y");
});

test("bloc lien : garde l'id du sujet visé, ignore un lien vide", () => {
  const raw = [{ titre: "A", blocs: [
    { type: "lien", sujet: "abc-123" },
    { type: "lien", sujet: "" },
    { type: "lien" },
    { type: "lien", sujet: "x", facultatif: true },
  ] }];
  assert.deepEqual(normalizeEtapes(raw)[0].blocs, [{ type: "lien", sujet: "abc-123" }, { type: "lien", sujet: "x", facultatif: true }]);
  assert.equal(texteBloc({ type: "lien", sujet: "abc" }), "");
});

// ---------- Copier une étape ----------
const etapeCopie = normalizeEtapes([{
  titre: "Fichier hosts",
  blocs: [
    { type: "texte", contenu: "Ajoute la ligne :" },
    { type: "commande", contenu: "echo '10.0.0.5 nom-appli.local' | sudo tee -a /etc/hosts\nping nom-appli.local" },
    { type: "taches", items: [{ texte: "Ping OK", fait: true }, { texte: "Page OK", fait: false }] },
    { type: "image", src: "x/1.png", legende: "Le fichier hosts" },
    { type: "lien", sujet: "abc" },
    { type: "texte", contenu: "Astuce", facultatif: true },
  ],
  sousEtapes: [{ titre: "Windows", blocs: [{ type: "commande", contenu: "notepad C:\Windows\System32\drivers\etc\hosts" }], sousEtapes: [{ titre: "Admin" }] }],
}])[0];

test("profondeurEtape : nombre de niveaux, l'étape comprise", () => {
  assert.equal(profondeurEtape(etapeCopie), 3);
  assert.equal(profondeurEtape(normalizeEtapes([{ titre: "seule" }])[0]), 1);
});

test("texteEtape : version texte d'une étape et de ses sous-étapes", () => {
  const t = texteEtape(etapeCopie, "6.4", (id) => (id === "abc" ? "Sujet lié" : null));
  assert.equal(t, [
    "6.4 Fichier hosts",
    "Ajoute la ligne :",
    "",
    "echo '10.0.0.5 nom-appli.local' | sudo tee -a /etc/hosts",
    "ping nom-appli.local",
    "",
    "[x] Ping OK",
    "[ ] Page OK",
    "[Image : Le fichier hosts]",
    "→ Voir le sujet « Sujet lié »",
    "(Facultatif) Astuce",
    "",
    "6.4.1 Windows",
    "",
    "notepad C:\Windows\System32\drivers\etc\hosts",
    "",
    "",
    "6.4.1.1 Admin",
  ].join("\n"));
});

test("étape optionnelle : gardée par normalizeEtapes, seulement si true", () => {
  const e = normalizeEtapes([{ titre: "A", optionnel: true, sousEtapes: [{ titre: "B", optionnel: "oui" }] }]);
  assert.equal(e[0].optionnel, true);
  assert.equal("optionnel" in e[0].sousEtapes[0], false);
});

test("étape optionnelle : marquée dans le texte copié", () => {
  const e = normalizeEtapes([{ titre: "A", sousEtapes: [{ titre: "Astuce", optionnel: true, blocs: [{ type: "texte", contenu: "x" }] }] }]);
  assert.equal(texteEtape(e[0], "1"), "1 A\n\n1.1 Astuce (optionnel)\nx");
});

test("suivi : les étapes optionnelles (et leur contenu) ne comptent pas dans la progression", () => {
  const e = normalizeEtapes([{ titre: "A", sousEtapes: [{ titre: "Astuce", optionnel: true, sousEtapes: [{ titre: "x" }] }, { titre: "A2" }] }]);
  assert.deepEqual(progressionSuivi(e, { "0": true, "0.0": true }), { faites: 1, total: 2 });
});

test("statut « Alternative » : gardé par normalizeEtapes et changerStatut", () => {
  assert.equal(normalizeEtapes([{ titre: "A", statut: "alternative" }])[0].statut, "alternative");
  assert.equal(changerStatut(normalizeEtapes([{ titre: "A" }]), [0], "alternative")[0].statut, "alternative");
});

test("variablesEtapes : noms à remplacer du sujet, sans doublon, dans l'ordre d'apparition", () => {
  const e = normalizeEtapes([
    { titre: "Créer nom-cluster", blocs: [{ type: "commande", contenu: "kind create cluster --name nom-cluster\ncd /home/mon-dossier" }],
      sousEtapes: [{ titre: "B", blocs: [{ type: "texte", contenu: "Connecte-toi avec <utilisateur> sur nom-appli" }] }] },
    { titre: "C", blocs: [{ type: "commande", contenu: "kubectl get pods -n nom-namespace -l app=nom-appli" }, { type: "taches", items: [{ texte: "nom-ignore", fait: false }] }] },
  ]);
  assert.deepEqual(variablesEtapes(e), ["nom-cluster", "mon-dossier", "<utilisateur>", "nom-appli", "nom-namespace"]);
  assert.deepEqual(variablesEtapes([]), []);
});

test("adapterTexte : remplace seulement les noms qui ont une valeur (espaces retirés)", () => {
  const v = { "nom-appli": " web ", "nom-cluster": "", "<utilisateur>": "reda" };
  assert.equal(adapterTexte("kubectl get deploy nom-appli --context kind-nom-cluster", v), "kubectl get deploy web --context kind-nom-cluster");
  assert.equal(adapterTexte("ssh <utilisateur>@10.0.0.1 && echo nom-appli-v2", v), "ssh reda@10.0.0.1 && echo web-v2");
  assert.equal(adapterTexte("docker exec nom-cluster-control-plane", { "nom-cluster": "dev" }), "docker exec dev-control-plane");
  assert.equal(adapterTexte("rien à changer", v), "rien à changer");
  assert.equal(adapterTexte("nom-appli", {}), "nom-appli");
});

test("valeursAdaptation : sujet, puis étapes parentes, puis l'étape (la plus proche gagne)", () => {
  const a = { "": { "nom-appli": "web", "nom-cluster": "dev" }, "0": { "nom-appli": "api" }, "0.1": { "nom-cluster": "prod" }, "1": { "nom-dossier": "x" } };
  assert.deepEqual(valeursAdaptation(a, []), { "nom-appli": "web", "nom-cluster": "dev" });
  assert.deepEqual(valeursAdaptation(a, [0]), { "nom-appli": "api", "nom-cluster": "dev" });
  assert.deepEqual(valeursAdaptation(a, [0, 1]), { "nom-appli": "api", "nom-cluster": "prod" });
  assert.deepEqual(valeursAdaptation(a, [0, 1, 2]), { "nom-appli": "api", "nom-cluster": "prod" });
  assert.deepEqual(valeursAdaptation(a, [2]), { "nom-appli": "web", "nom-cluster": "dev" });
  assert.deepEqual(valeursAdaptation(undefined, [0]), {});
});

test("deplacerSujet : réordonne parmi les frères (positions renumérotées 1..n)", () => {
  const s = [
    { id: "a", domaine_id: "D", parent_id: null, position: 1 },
    { id: "b", domaine_id: "D", parent_id: null, position: 2 },
    { id: "c", domaine_id: "D", parent_id: null, position: 3 },
  ];
  // c avant a → c, a, b
  assert.deepEqual(deplacerSujet(s, "c", { domaineId: "D", parentId: null, avant: "a" }),
    [{ id: "c", position: 1 }, { id: "a", position: 2 }, { id: "b", position: 3 }]);
  // a à la fin → b, c, a
  assert.deepEqual(deplacerSujet(s, "a", { domaineId: "D", parentId: null, avant: null }),
    [{ id: "b", position: 1 }, { id: "c", position: 2 }, { id: "a", position: 3 }]);
  // déjà à sa place → rien à changer
  assert.deepEqual(deplacerSujet(s, "b", { domaineId: "D", parentId: null, avant: "c" }), []);
});

test("deplacerSujet : devient sous-sujet ou change de domaine (avec ses sous-sujets)", () => {
  const s = [
    { id: "a", domaine_id: "D", parent_id: null, position: 1 },
    { id: "b", domaine_id: "D", parent_id: null, position: 2 },
    { id: "b1", domaine_id: "D", parent_id: "b", position: 1 },
    { id: "x", domaine_id: "E", parent_id: null, position: 1 },
  ];
  assert.deepEqual(deplacerSujet(s, "a", { domaineId: "D", parentId: "b", avant: null }),
    [{ id: "b1", position: 1 }, { id: "a", parent_id: "b", position: 2 }].filter((c) => c.id !== "b1"));
  assert.deepEqual(deplacerSujet(s, "b", { domaineId: "E", parentId: null, avant: "x" }),
    [{ id: "b", domaine_id: "E", position: 1 }, { id: "x", position: 2 }, { id: "b1", domaine_id: "E" }]);
});

test("deplacerSujet : refuse de mettre un sujet dans lui-même ou dans ses sous-sujets", () => {
  const s = [
    { id: "b", domaine_id: "D", parent_id: null, position: 1 },
    { id: "b1", domaine_id: "D", parent_id: "b", position: 1 },
  ];
  assert.equal(deplacerSujet(s, "b", { domaineId: "D", parentId: "b", avant: null }), null);
  assert.equal(deplacerSujet(s, "b", { domaineId: "D", parentId: "b1", avant: null }), null);
  assert.equal(deplacerSujet(s, "zz", { domaineId: "D", parentId: null, avant: null }), null);
});

test("bornerLargeur : largeur de la barre latérale entre le min et le max, arrondie", () => {
  assert.equal(bornerLargeur(320.6), 321);
  assert.equal(bornerLargeur(50), LARGEUR_BARRE.min);
  assert.equal(bornerLargeur(5000), LARGEUR_BARRE.max);
  assert.equal(bornerLargeur("abc"), LARGEUR_BARRE.defaut);
  assert.equal(bornerLargeur(undefined), LARGEUR_BARRE.defaut);
});

test("bloc convention : gardé, cherchable, copié avec son nom", () => {
  const e = normalizeEtapes([{ titre: "E", blocs: [{ type: "convention", contenu: "dans {vert|/opt/nom-dossier}" }] }]);
  assert.deepEqual(e[0].blocs, [{ type: "convention", contenu: "dans {vert|/opt/nom-dossier}" }]);
  assert.deepEqual(variablesEtapes(e), ["nom-dossier"]);
  assert.ok(texteEtape(e[0], "1").includes("Convention (en entreprise) : dans /opt/nom-dossier"));
  const r = searchNotes([{ id: "D", nom: "D" }], [{ id: "a", domaine_id: "D", titre: "A", etapes: e }], "dans /opt");
  assert.equal(r[0].extrait, "dans /opt/nom-dossier");
});

test("extrait YAML : repéré sauf s'il est écrit par un heredoc", () => {
  assert.equal(estExtraitYaml("apiVersion: v1\nkind: Namespace"), true);
  assert.equal(estExtraitYaml("# fichier\n  serviceAccountName: nom-appli"), true);
  assert.equal(estExtraitYaml("- host: x"), true);
  assert.equal(estExtraitYaml("cat > a.yaml <<'YAML'\napiVersion: v1\nYAML"), false);
  assert.equal(estExtraitYaml("kubectl get pods"), false);
  assert.equal(estExtraitYaml("show mac-address A16"), false);
});

test("bloc erreur : gardé, cherchable, copié avec « Attention : »", () => {
  const e = normalizeEtapes([{ titre: "E", blocs: [{ type: "erreur", contenu: "Pas de {rouge|--set} sur nom-appli" }] }]);
  assert.deepEqual(e[0].blocs, [{ type: "erreur", contenu: "Pas de {rouge|--set} sur nom-appli" }]);
  assert.deepEqual(variablesEtapes(e), ["nom-appli"]);
  assert.ok(texteEtape(e[0], "1").includes("Attention : Pas de --set sur nom-appli"));
  const r = searchNotes([{ id: "D", nom: "D" }], [{ id: "a", domaine_id: "D", titre: "A", etapes: e }], "pas de --set");
  assert.equal(r[0].extrait, "Pas de --set sur nom-appli");
});

test("mots en couleur : découpés, et marques retirées ; accolades ordinaires intactes", () => {
  assert.deepEqual(decouperCouleurs("a {vert|b c} d"), [{ texte: "a ", couleur: null }, { texte: "b c", couleur: "vert" }, { texte: " d", couleur: null }]);
  assert.equal(retirerCouleurs("{rouge|x}{bleu|y} {z} {mauve|w}"), "xy {z} {mauve|w}");
});

test("colorierTexte : colore, change, retire ; mot sous le curseur si rien n'est sélectionné", () => {
  assert.deepEqual(colorierTexte("un mot ici", 3, 6, "vert"), { texte: "un {vert|mot} ici", debut: 9, fin: 12 });
  assert.equal(colorierTexte("un mot ici", 4, 4, "vert").texte, "un {vert|mot} ici");
  // déjà coloré : autre couleur = change, même couleur ou null = retire
  assert.equal(colorierTexte("un {vert|mot} ici", 10, 10, "bleu").texte, "un {bleu|mot} ici");
  assert.equal(colorierTexte("un {vert|mot} ici", 9, 12, "vert").texte, "un mot ici");
  assert.equal(colorierTexte("un {vert|mot} ici", 0, 17, null).texte, "un mot ici");
  // sélection qui déborde d'un mot coloré
  assert.equal(colorierTexte("un {vert|mot} ici", 0, 17, "rose").texte, "{rose|un mot ici}");
  assert.equal(colorierTexte("   ", 1, 1, "vert"), null);
  // les espaces autour ne sont pas colorés, les accolades non plus
  assert.equal(colorierTexte("a b c", 1, 4, "vert").texte, "a {vert|b} c");
  assert.equal(colorierTexte("x{y}z", 0, 5, "vert").texte, "{vert|x}{{vert|y}}{vert|z}");
});

test("deplacerDomaine : change l'ordre des domaines", () => {
  const d = [{ id: "a", position: 1 }, { id: "b", position: 2 }, { id: "c", position: 3 }];
  assert.deepEqual(deplacerDomaine(d, "c", "a"), [{ id: "c", position: 1 }, { id: "a", position: 2 }, { id: "b", position: 3 }]);
  assert.deepEqual(deplacerDomaine(d, "a", null), [{ id: "b", position: 1 }, { id: "c", position: 2 }, { id: "a", position: 3 }]);
  assert.deepEqual(deplacerDomaine(d, "b", "c"), []);
  assert.deepEqual(deplacerDomaine(d, "b", "b"), []);
  assert.equal(deplacerDomaine(d, "zz"), null);
});

test("apparence : réglages invalides ignorés, variables CSS selon le mode", () => {
  const a = normaliserApparence({ police: "georgia", blocs: {
    texte: { police: "inconnue", taille: 99, sombre: { texte: "#AABBCC", fond: "url(x)" }, clair: { texte: "#112233" } },
    nom: { police: "georgia", taille: 12, sombre: { texte: "#ff0000", fond: "#000000" } }, inconnu: {},
  } });
  assert.deepEqual(a.blocs.texte, { sombre: { texte: "#aabbcc" }, clair: { texte: "#112233" }, taille: 22 });
  assert.deepEqual(a.blocs.nom, { sombre: { texte: "#ff0000" }, clair: {} });
  assert.deepEqual(variablesApparence(a, true), { "--font": "Georgia, serif", "--texte-taille": "22px", "--texte-texte": "#112233" });
  assert.equal(variablesApparence(a, false)["--nom-texte"], "#ff0000");
  assert.deepEqual(variablesApparence(normaliserApparence(null), false), {});
});

test("contraste WCAG", () => {
  assert.equal(Math.round(contraste("#000000", "#ffffff")), 21);
  assert.equal(contraste("#777777", "#777777"), 1);
});

test("thèmes Confort : contraste lisible mais pas violent (texte, texte discret, accent)", async () => {
  const { readFileSync } = await import("node:fs");
  const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
  const { THEMES } = await import("../js/theme.js");
  for (const t of THEMES) {
    const regles = css.split(`[data-theme="${t.id}"] {`)[1]?.split("}")[0];
    assert.ok(regles, `thème ${t.id} absent de styles.css`);
    const v = (nom) => regles.match(new RegExp(`--${nom}: (#[0-9a-f]{6})`))?.[1];
    assert.equal(v("bg"), t.fond, t.id);
    assert.equal(v("accent"), t.accent, t.id);
    if (t.groupe !== "confort") continue;
    for (const fond of [v("bg"), v("panel")]) {
      const c = contraste(v("text"), fond);
      assert.ok(c >= 5 && c <= 13, `${t.id} texte : ${c.toFixed(1)}`);
      assert.ok(contraste(v("muted"), fond) >= 3.9, `${t.id} texte discret : ${contraste(v("muted"), fond).toFixed(1)}`);
      assert.ok(contraste(v("accent"), fond) >= 4, `${t.id} accent : ${contraste(v("accent"), fond).toFixed(1)}`);
    }
  }
});

test("supprimerPartie : une étape, une sous-étape ou un seul bloc", () => {
  const e = normalizeEtapes([
    { titre: "1", blocs: [{ type: "texte", contenu: "a" }, { type: "commande", contenu: "b" }], sousEtapes: [{ titre: "1.1" }, { titre: "1.2" }] },
    { titre: "2" },
  ]);
  assert.deepEqual(supprimerPartie(e, [0]).map((x) => x.titre), ["2"]);
  assert.deepEqual(supprimerPartie(e, [0, 0])[0].sousEtapes.map((x) => x.titre), ["1.2"]);
  const b = supprimerPartie(e, [0], 0);
  assert.deepEqual(b[0].blocs, [{ type: "commande", contenu: "b" }]);
  assert.equal(b[0].sousEtapes.length, 2);
  assert.deepEqual(supprimerPartie(e, [5]), e);
  assert.deepEqual(supprimerPartie(e, [0], 9), e);
  assert.deepEqual(supprimerPartie(e, []), e);
  assert.equal(e.length, 2);
});
