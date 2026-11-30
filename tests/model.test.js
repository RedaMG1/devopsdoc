import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizeEtapes, cleanCommand, normalizeText, searchNotes,
  moveItem, buildExport, exportFilename,
} from "../js/model.js";

test("normalizeEtapes : entrées invalides", () => {
  assert.deepEqual(normalizeEtapes(null), []);
  assert.deepEqual(normalizeEtapes("x"), []);
  assert.deepEqual(normalizeEtapes([{}]), [{ titre: "", blocs: [] }]);
});

test("normalizeEtapes : ignore les blocs de type inconnu", () => {
  const raw = [{ titre: "A", blocs: [{ type: "commande", contenu: "ls" }, { type: "video" }] }];
  assert.deepEqual(normalizeEtapes(raw), [{ titre: "A", blocs: [{ type: "commande", contenu: "ls" }] }]);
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
