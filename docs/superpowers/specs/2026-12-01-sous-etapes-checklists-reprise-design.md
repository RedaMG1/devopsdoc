# Sous-étapes, checklists et reprise après rafraîchissement — design court

## Intention
Le carnet doit pouvoir découper une étape en morceaux (1.1, 1.2…) **et** suivre une progression avec des
cases à cocher, au choix selon le besoin. Après un rafraîchissement (F5), l'appli doit revenir là où on était
(sujet ouvert, domaines dépliés, position dans la page, brouillon en cours d'édition).

## Approches envisagées
- **Sous-étapes seules** : documentation propre, mais pas de suivi de progression.
- **Checklist seule** : suivi, mais pas de place pour texte + commandes par morceau.
- **Les deux, combinables (retenu, choix de l'utilisateur)** : une étape peut contenir des blocs
  Texte / Commande / Checklist, et des sous-étapes qui contiennent elles-mêmes ces trois types de blocs.

## Données (rétro-compatibles, colonne `etapes` jsonb inchangée)
```
etape      = { titre, blocs: [bloc], sousEtapes: [{ titre, blocs: [bloc] }] }
bloc       = { type: "texte"|"commande", contenu } | { type: "taches", items: [{ texte, fait }] }
```
- Sous-étapes imbriquées sur 4 niveaux au plus (1 → 1.1 → 1.1.1 → 1.1.1.1). Bouton « Sous-étape » sur chaque titre, aussi en lecture (bascule en édition).
- Les anciennes notes (sans `sousEtapes`, sans bloc `taches`) restent valides : `normalizeEtapes` complète.
- Recherche et export couvrent les sous-étapes et le texte des tâches.

## Comportement
- **Lecture** : sous-étapes numérotées 1.1, 1.2 sous le contenu de l'étape. Checklist avec compteur `2/5`.
  Cocher une case **enregistre tout de suite** (pas besoin du mode édition) ; enregistrements en file
  (pas de conflit entre clics rapides) ; en cas d'échec la case revient à l'état enregistré et un message s'affiche.
  Cases désactivées en lecture seule (hors ligne / cache).
- **Édition** : ajout Texte / Commande / Checklist / Sous-étape ; ↑ ↓ 🗑 sur les sous-étapes et les blocs.
  Dans une checklist : Entrée ajoute une tâche en dessous, Retour arrière sur une tâche vide la supprime.
- **Méta** du sujet : nombre de tâches faites / total quand il y en a.

## Reprise après rafraîchissement
- `localStorage["carnet-session"]` = `{ courant, ouverts, draft, original, scroll }`, écrit après chaque rendu,
  à la saisie (anti-rebond) et à `pagehide`.
- Au démarrage : on rouvre le sujet, les domaines dépliés, le brouillon (mode édition) et la position de défilement.
- Si le sujet a changé en ligne depuis le brouillon restauré : message d'information, « Enregistrer » remplacera
  la version en ligne, « Annuler » la garde.
- Le brouillon étant conservé, l'alerte « quitter la page ? » du navigateur est retirée.

## Laissé au constructeur
Styles exacts, libellés secondaires.
