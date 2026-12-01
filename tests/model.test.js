import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizeEtapes, cleanCommand, normalizeText, searchNotes,
  moveItem, buildExport, exportFilename, texteBloc, compterTaches, compterCommandes, basculerTache,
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
  assert.equal(exportFilename(new Date(2026, 10, 30)), "carnet-devops-2026-11-30.json");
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
    sousEtapes: [{ titre: "Réseau", blocs: [{ type: "commande", contenu: "ip a" }] }],
  }]);
  assert.deepEqual(normalizeEtapes([{ blocs: [{ type: "taches" }] }])[0].blocs, [{ type: "taches", items: [] }]);
});

const riche = normalizeEtapes([{
  titre: "VM",
  blocs: [{ type: "commande", contenu: "a" }, { type: "taches", items: [{ texte: "Créer la VM", fait: true }, { texte: "Ouvrir 6443", fait: false }] }],
  sousEtapes: [{ titre: "Swap", blocs: [{ type: "commande", contenu: "sudo swapoff -a" }, { type: "taches", items: [{ texte: "Vérifier", fait: false }] }] }],
}]);

test("texteBloc, compterTaches, compterCommandes", () => {
  assert.equal(texteBloc({ type: "texte", contenu: "x" }), "x");
  assert.equal(texteBloc(riche[0].blocs[1]), "Créer la VM\nOuvrir 6443");
  assert.deepEqual(compterTaches(riche), { faites: 1, total: 3 });
  assert.equal(compterCommandes(riche), 2);
  assert.deepEqual(compterTaches([]), { faites: 0, total: 0 });
});

test("basculerTache : étape et sous-étape, sans muter l'original", () => {
  const a = basculerTache(riche, { etape: 0, sous: null, bloc: 1, item: 1 });
  assert.equal(a[0].blocs[1].items[1].fait, true);
  assert.equal(riche[0].blocs[1].items[1].fait, false);
  const b = basculerTache(riche, { etape: 0, sous: 0, bloc: 1, item: 0 });
  assert.equal(b[0].sousEtapes[0].blocs[1].items[0].fait, true);
  assert.equal(riche[0].sousEtapes[0].blocs[1].items[0].fait, false);
  // Chemin invalide ou bloc qui n'est pas une checklist : rien ne change.
  assert.deepEqual(basculerTache(riche, { etape: 0, sous: null, bloc: 0, item: 0 }), riche);
  assert.deepEqual(basculerTache(riche, { etape: 5, sous: null, bloc: 0, item: 0 }), riche);
  assert.deepEqual(basculerTache(riche, { etape: 0, sous: 3, bloc: 0, item: 0 }), riche);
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
