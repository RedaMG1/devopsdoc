# Carnet DevOps — conception

Date : 2026-11-30 · Taille : petit projet

## Intention
Un carnet de notes personnel pour documenter ce que j'apprends en DevOps
(Kubernetes, Docker, Terraform…), organisé en guides pas à pas, avec des
commandes copiables en un clic. Un seul utilisateur : moi.

## Objectifs
- Organiser : **Domaine** (ex. Kubernetes) → **Sujet** (ex. « Installation d'un
  environnement de base ») → **Étapes** ordonnées.
- Une étape = un titre + une suite de blocs **Texte** ou **Commande**.
- Chaque bloc Commande affiché façon terminal, avec un bouton 📋 qui copie
  uniquement la commande.
- Recherche sur tout (domaines, sujets, texte, commandes).
- PWA installable, pensée **PC d'abord** (barre latérale + contenu).
- Bouton « Exporter tout » (fichier JSON) pour garder une sauvegarde.
- Ouverture hors ligne en **lecture seule** sur les dernières notes chargées.

## Non-objectifs (v1)
- Pas de connexion / compte (choix assumé, voir Contraintes).
- Pas d'édition hors ligne, pas de synchronisation de conflits.
- Pas de Markdown, pas d'images, pas de partage.
- Pas d'import de sauvegarde (l'export suffit ; restauration faisable à la main).

## Anti-objectifs
- Perdre des notes sans prévenir → toute suppression demande confirmation.
- Une copie de commande qui embarque `$`, espaces ou texte parasite.

## Contraintes
- Gratuit : Supabase (offre gratuite) pour les données, GitHub Pages pour
  les pages. Supabase ne peut pas servir l'appli elle-même (HTML servi en texte).
- Sans connexion, la clé publique Supabase est dans la page : quiconque a
  l'adresse peut lire/modifier/supprimer. **Risque accepté** par l'utilisateur.
- Projet Supabase gratuit mis en pause après 7 jours sans activité (réveil en
  un clic, données conservées).
- Le compte Supabase (org « cars ») a déjà 2 projets, tous deux en pause.

## Approches considérées
- **A. HTML / CSS / JS sans build + supabase-js via CDN — retenue.** Le plus
  simple : quelques fichiers, rien à installer, modifiable à la main.
- B. React + Vite + plugin PWA — plus structuré mais demande Node et un build,
  sans gain réel pour un carnet perso.
- Écartée : tout héberger sur Supabase Storage (HTML servi en text/plain).

L'utilisateur a choisi « le plus simple » → A + Netlify + Supabase.

## Conception
**Projet Supabase :** un nouveau projet dédié `carnet-devops` (région Europe),
sans toucher aux 2 projets existants. *(Choix de Claude.)*

**Données (Supabase / Postgres) — 2 tables :**
- `domaines` : `id uuid pk`, `nom text`, `position int`, `created_at`.
- `sujets` : `id uuid pk`, `domaine_id uuid fk → domaines (on delete cascade)`,
  `titre text`, `position int`, `etapes jsonb`, `created_at`, `updated_at`.
  - `etapes` = `[{ "titre": "...", "blocs": [{ "type": "texte"|"commande",
    "contenu": "..." }] }]`. Un sujet s'enregistre d'un bloc.
- RLS activée avec des règles explicites autorisant tout au rôle `anon`
  (traduit le choix « pas de connexion », évite l'alerte « RLS désactivée »).

**Appli (fichiers statiques) :** `index.html`, `styles.css`, `app.js`,
`config.js` (URL + clé publique), `manifest.webmanifest`, `sw.js`, icônes.
- Au démarrage : charge tous les domaines et sujets (petit volume perso), les
  garde en mémoire et en `localStorage` pour le hors-ligne.
- Recherche côté navigateur sur les données chargées.
- Vue sujet en lecture ; ✏️ passe en mode édition (titres, + Texte,
  + Commande, flèches ↑↓ pour réordonner étapes et blocs, 🗑 avec
  confirmation) ; « Enregistrer » écrit le sujet.
- Service worker : met en cache les fichiers de l'appli et la librairie
  supabase-js ; hors ligne, bandeau « Hors ligne — lecture seule » et
  boutons d'édition désactivés.
- Export : télécharge `carnet-devops-AAAA-MM-JJ.json` avec tout le contenu.

**Mise en ligne :** GitHub Pages depuis le dépôt public
`https://github.com/RedaMG1/devopsdoc` (branche `main`, racine) →
`https://redamg1.github.io/devopsdoc/`. *(Remplace Netlify, à la demande de
l'utilisateur.)* Le dépôt étant public, la clé publique Supabase y est
visible : même risque que « pas de connexion », déjà accepté.

## Laissé au constructeur
Style visuel (sobre, sombre pour les blocs commande), libellés exacts,
génération des icônes, gestion d'erreurs réseau (message clair + réessayer).
