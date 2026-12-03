# Icônes, suivis, consoles noires et défilement par page

Demande du 2026-12-03.

## Consoles toujours noires
Les blocs commande (et leur éditeur) gardent un fond noir fixe dans tous les thèmes. Seule la couleur du texte suit le thème : elle est claire dans tous les thèmes.

## Icônes
- Chaque domaine et chaque sujet peut avoir une icône : un emoji, stocké dans la colonne `icone` (texte, facultatif).
- On la choisit dans une grille d'emoji proposés, ou on colle n'importe quel emoji.
- Où la choisir :
  - à la création d'un domaine ou d'un sujet ;
  - avec « Modifier le domaine » (nom + icône) ;
  - en cliquant sur l'icône à gauche du titre d'un sujet (enregistrée tout de suite).
- L'icône remplace le dossier ou la feuille dans l'arbre, et s'affiche dans le fil d'Ariane et l'en-tête.

## Suivis (copie à cocher d'un sujet)
- **But :** séparer la documentation (le sujet) de son exécution. Un suivi est une instance du sujet où chaque étape et sous-étape devient une case à valider.
- **Table `suivis`.** Colonnes : `id`, `sujet_id` (supprimé avec le sujet), `nom`, `coches`, `created_at`, `updated_at`.
- **Format de `coches` :** `{ "<clé>": true }`.
  - Clé d'étape : index séparés par des points (`"0"`, `"0.1"`).
  - Clé de tâche de checklist : `"<étape>:<bloc>:<tâche>"`.
  - Les checklists de la doc ont donc leurs propres cases dans chaque suivi. La doc n'est jamais modifiée par un suivi.
- **Interface :**
  - Sur un sujet, deux onglets : « Documentation » et « Suivis (n) ».
  - La liste montre chaque suivi avec sa barre de progression (étapes et sous-étapes validées sur le total).
  - Un suivi ouvert affiche le contenu de la doc en lecture seule, avec une case devant chaque titre.
  - Les astuces facultatives restent affichées comme dans la doc.
- **Enregistrement :**
  - Chaque case s'enregistre tout de suite, en file d'attente ; la dernière écriture gagne.
  - Les cases pas encore confirmées restent affichées même si les données sont rechargées.
- **URL :** `#<sujet>` (doc), `#<sujet>/suivis` (liste), `#<sujet>/suivi/<suivi>`.
- **Arbre :** une pastille montre le nombre de suivis en cours (pas terminés) d'un sujet.
- **Limite connue :** les clés reposent sur la position des étapes. Si on insère, déplace ou supprime une étape après avoir créé un suivi, les cases de ce suivi peuvent se décaler.

## Défilement mémorisé par page
- La position de défilement de chaque page (doc, liste des suivis, suivi) est gardée dans `localStorage["ops-defilement"]` : les 100 pages les plus récentes.
- En revenant sur une page (clic dans l'arbre, F5, lien), on reprend à la même position.
- Les images au-dessus de la position sont chargées tout de suite, et la position est réajustée pendant quelques secondes, tant qu'on n'a pas défilé soi-même.

## Fenêtres de dialogue
`dlg.close(valeur)` termine la fenêtre tout de suite, sans attendre l'événement `close` : certains navigateurs l'envoient en retard.
