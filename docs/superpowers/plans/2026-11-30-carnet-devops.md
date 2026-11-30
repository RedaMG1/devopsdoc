# Carnet DevOps — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** Une PWA perso (PC d'abord) pour noter des guides DevOps pas à pas avec commandes copiables, données dans Supabase, hébergée sur GitHub Pages.

**Architecture :** Fichiers statiques sans build (modules ES). `js/model.js` = logique pure testée sous Node ; `js/store.js` = accès Supabase + cache `localStorage` ; `js/app.js` = rendu et événements. Un service worker met l'appli en cache pour la lecture hors ligne.

**Tech Stack :** HTML/CSS/JS (ES modules), supabase-js v2 via `https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm`, Postgres Supabase, `node --test` (Node 22), GitHub Pages.

**Spec :** `docs/superpowers/specs/2026-11-30-carnet-devops-design.md`

## Global Constraints
- Aucune dépendance npm ; `package.json` sert seulement à `"type": "module"` et `"test": "node --test tests/"`.
- Pas de connexion : la clé **publishable/anon** dans `js/config.js`, jamais une clé `service_role`/secret.
- Tables exactement : `domaines(id, nom, position, created_at)` et `sujets(id, domaine_id → domaines on delete cascade, titre, position, etapes jsonb, created_at, updated_at)`.
- `etapes` = `[{ titre: string, blocs: [{ type: "texte"|"commande", contenu: string }] }]`.
- RLS activée sur les 2 tables + une règle « tout autoriser » pour `anon`.
- Toute suppression (domaine, sujet, étape, bloc) passe par `confirm()`.
- Hors ligne : lecture seule, bandeau « Hors ligne — lecture seule », boutons d'édition désactivés.
- Export : fichier `carnet-devops-AAAA-MM-JJ.json`.
- Interface en français ; blocs commande sur fond sombre en police monospace.
- Chemins relatifs partout (le site vit sous `/devopsdoc/`).

## Review Focus
1. Commande multi-lignes (continuation `\`, heredoc) → copiée avec ses retours à la ligne intacts. *(test Task 2)*
2. Commande collée depuis un tuto avec `$ ` en début de ligne → copiée sans le `$ `. *(test Task 2)*
3. Recherche « etape install » doit trouver « Étape — Installation » (casse + accents, tous les mots). *(test Task 2)*
4. `etapes` null ou mal formé en base → le sujet s'affiche vide, pas de plantage. *(test Task 2)*
5. Projet Supabase en pause / réseau coupé au démarrage → notes du cache affichées + message clair, pas d'écran blanc. *(vérif Task 4)*

---

### Task 1 : Dépôt Git + base Supabase

**Files :**
- Create : `supabase/migrations/001_init.sql`, `js/config.js`, `package.json`, `.nojekyll`, `.gitignore`

**Interfaces :**
- Produces : `js/config.js` exporte `SUPABASE_URL: string`, `SUPABASE_KEY: string`.

- [ ] **Step 1 :** Brancher le dossier sur le dépôt : `git init -b main ; git remote add origin https://github.com/RedaMG1/devopsdoc.git ; git fetch origin ; git reset origin/main` (garde les fichiers locaux, récupère l'historique distant). Vérif : `git status` montre `docs/` en non suivi, aucune erreur.
- [ ] **Step 2 :** Créer le projet Supabase `carnet-devops` dans l'org `ffbrxvdtheufqgxntluu`, région `eu-west-3` (get_cost → confirm_cost → create_project). Attendre le statut `ACTIVE_HEALTHY`.
- [ ] **Step 3 :** Écrire `001_init.sql` (tables + index `sujets(domaine_id)` + trigger `updated_at` + RLS + règles `anon` select/insert/update/delete) et l'appliquer via `apply_migration` nommée `init`.
- [ ] **Step 4 :** Vérif : `list_tables` montre les 2 tables avec RLS activée ; `get_advisors security` ne contient aucune alerte `rls_disabled` (l'alerte « règle toujours vraie » est attendue et assumée).
- [ ] **Step 5 :** `get_project_url` + `get_publishable_keys` → écrire `js/config.js`.

### Task 2 : Logique pure `js/model.js` (TDD)

**Files :**
- Create : `js/model.js`, `tests/model.test.js`

**Interfaces (exports de `js/model.js`, aucun import) :**
- `normalizeEtapes(raw: unknown) -> Etape[]` — toute entrée invalide → `[]`; blocs de type inconnu ignorés ; `titre`/`contenu` manquants → `""`.
- `cleanCommand(text: string) -> string` — retire `$ ` ou `# ` en début de chaque ligne, retire les lignes vides en début/fin, garde les retours à la ligne internes.
- `normalizeText(s: string) -> string` — minuscules, sans accents (NFD + suppression des diacritiques).
- `searchNotes(domaines, sujets, query: string) -> Resultat[]`, `Resultat = { sujetId, domaineNom, titre, extrait }` ; tous les mots de la requête doivent apparaître dans (nom du domaine + titre du sujet + titres d'étapes + contenus des blocs) ; `extrait` = premier contenu de bloc contenant le premier mot (≤ 80 car.), sinon `""`. Requête vide → `[]`.
- `moveItem(arr: T[], index: number, delta: -1|1) -> T[]` — nouveau tableau ; hors bornes → copie inchangée.
- `buildExport(domaines, sujets, now: Date) -> { version: 1, exporte_le: ISOString, domaines: [{ nom, sujets: [{ titre, etapes }] }] }` — triés par `position`.
- `exportFilename(now: Date) -> string` — `carnet-devops-AAAA-MM-JJ.json` (date locale).

- [ ] **Step 1 : Écrire les tests** (`node:test` + `node:assert/strict`) :
  - `normalizeEtapes(null)` → `[]` ; `normalizeEtapes("x")` → `[]` ; `normalizeEtapes([{ titre: "A", blocs: [{ type: "commande", contenu: "ls" }, { type: "video" }] }])` → `[{ titre: "A", blocs: [{ type: "commande", contenu: "ls" }] }]` ; `normalizeEtapes([{}])` → `[{ titre: "", blocs: [] }]`.
  - `cleanCommand("$ sudo swapoff -a")` → `"sudo swapoff -a"` ; `cleanCommand("\n$ kubeadm init \\\n  --pod-network-cidr=10.244.0.0/16\n")` → `"kubeadm init \\\n  --pod-network-cidr=10.244.0.0/16"` ; `cleanCommand("echo $HOME")` → `"echo $HOME"`.
  - `searchNotes` avec domaine `{ id: "d1", nom: "Kubernetes" }` et sujet `{ id: "s1", domaine_id: "d1", titre: "Installation", etapes: [{ titre: "Étape 1", blocs: [{ type: "commande", contenu: "sudo apt install -y kubeadm" }] }] }` : `"etape install"` → 1 résultat `sujetId "s1"` ; `"KUBEADM"` → 1 résultat dont `extrait` contient `kubeadm` ; `"docker"` → `[]` ; `""` → `[]`.
  - `moveItem([1,2,3], 0, 1)` → `[2,1,3]` ; `moveItem([1,2,3], 0, -1)` → `[1,2,3]` ; l'original n'est pas modifié.
  - `buildExport` : 2 domaines position 1 et 0 → ordre inversé dans `domaines` ; `version === 1`.
  - `exportFilename(new Date(2026, 10, 30))` → `"carnet-devops-2026-11-30.json"`.
- [ ] **Step 2 :** `npm test` → échoue (module introuvable).
- [ ] **Step 3 :** Implémenter `js/model.js`.
- [ ] **Step 4 :** `npm test` → tous verts.

### Task 3 : Données `js/store.js` + interface

**Files :**
- Create : `js/store.js`, `js/app.js`, `index.html`, `styles.css`, `tools/serve.mjs`

**Interfaces :**
- Consumes : `config.js`, tous les exports de `model.js`.
- Produces (`js/store.js`) :
  - `loadAll() -> Promise<{ domaines, sujets, fromCache: boolean }>` — essaie Supabase, met en cache dans `localStorage["carnet-devops-cache"]` ; en cas d'échec renvoie le cache avec `fromCache: true` (ou lève une erreur s'il n'y a pas de cache).
  - `createDomaine(nom) / renameDomaine(id, nom) / deleteDomaine(id)`
  - `createSujet(domaineId, titre) -> Promise<Sujet>` / `saveSujet(sujet) -> Promise<Sujet>` / `deleteSujet(id)`
  - Toutes lèvent une `Error` au message en français en cas d'échec.
- `tools/serve.mjs` : petit serveur statique `node:http` sur le port 5173 (dev uniquement).

- [ ] **Step 1 :** `store.js` (supabase-js via l'URL CDN ESM).
- [ ] **Step 2 :** `index.html` + `styles.css` : barre latérale (recherche, arbre domaines ▾/▸ → sujets, « + Domaine », « ⬇ Exporter tout ») + zone principale (fil d'Ariane « Domaine › Sujet », bouton ✏️).
- [ ] **Step 3 :** `app.js` en lecture : arbre, ouverture d'un sujet, étapes, blocs texte (retours à la ligne conservés) et blocs commande avec 📋 → `navigator.clipboard.writeText(cleanCommand(contenu))`, retour visuel « Copié ✓ » pendant 1,5 s ; résultats de recherche cliquables à la place de l'arbre quand la recherche n'est pas vide.
- [ ] **Step 4 :** `app.js` en édition : renommer domaine, + Sujet, titres, + Étape, + Texte, + Commande (textarea monospace), ↑↓ via `moveItem`, 🗑 avec `confirm()`, « Enregistrer » / « Annuler » ; quitter ou changer de sujet avec modifications non enregistrées → `confirm()`.
- [ ] **Step 5 :** Export → `buildExport` + `exportFilename`, téléchargement via `Blob`.
- [ ] **Step 6 : Vérif dans le navigateur** (`node tools/serve.mjs`, http://localhost:5173) : créer « Kubernetes » → « Installation » → 2 étapes avec une commande multi-lignes, enregistrer, recharger → tout est là ; 📋 copie le texte attendu ; recherche « etape install » trouve le sujet ; ↑↓ réordonne ; suppression demande confirmation ; export télécharge un JSON lisible. Console sans erreur.

### Task 4 : PWA + hors ligne

**Files :**
- Create : `manifest.webmanifest`, `sw.js`, `icons/icon.svg`, `icons/icon-192.png`, `icons/icon-512.png`
- Modify : `index.html` (lien manifest, theme-color), `js/app.js` (enregistrement SW, bandeau hors ligne)

- [ ] **Step 1 :** Manifest (`name` « Carnet DevOps », `short_name` « Carnet », `start_url` `./`, `scope` `./`, `display` `standalone`, icônes 192/512). Icônes générées (PNG via PowerShell `System.Drawing` à partir du même motif que le SVG).
- [ ] **Step 2 :** `sw.js` : précache des fichiers de l'appli + URL supabase-js ; stratégie « réseau d'abord, cache en secours » pour les fichiers de l'appli ; ne jamais mettre en cache les appels `*.supabase.co`. Nom de cache versionné `carnet-v1`.
- [ ] **Step 3 :** `app.js` : si `!navigator.onLine` ou `loadAll().fromCache` → bandeau « Hors ligne — lecture seule » et boutons d'édition désactivés ; écoute `online`/`offline`. Aucune donnée et aucun cache → message « Impossible de joindre la base. Si le projet Supabase est en pause, réveille-le depuis supabase.com » + bouton « Réessayer ».
- [ ] **Step 4 : Vérif :** service worker actif et manifest valide (onglet Application / `navigator.serviceWorker.controller` non nul après rechargement) ; arrêter le serveur, recharger → l'appli s'affiche avec les notes du cache et le bandeau ; `npm test` toujours vert.

### Task 5 : Mise en ligne GitHub Pages

- [ ] **Step 1 :** Commit de tout le projet (message en français, avec la ligne Co-Authored-By) — **après accord de l'utilisateur** pour commit + push.
- [ ] **Step 2 :** `git push origin main`.
- [ ] **Step 3 :** L'utilisateur active Pages : dépôt → Settings → Pages → Source « Deploy from a branch », branche `main`, dossier `/ (root)`.
- [ ] **Step 4 : Vérif :** `https://redamg1.github.io/devopsdoc/` charge, lit/écrit dans Supabase, bouton d'installation de la PWA proposé par Chrome/Edge.
