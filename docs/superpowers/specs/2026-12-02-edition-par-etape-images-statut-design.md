# Édition par étape, images et statut — design court (approuvé le 2026-12-02)

## Intention
Corriger ou compléter une étape sans basculer toute la page en édition ; illustrer une procédure avec des
captures d'écran ; marquer, si on le souhaite, où en est une étape.

## Approches envisagées
- **Images dans la colonne `etapes` (base64)** : rien à configurer, mais chaque capture alourdit la note
  (chargements lents, limite de taille). Écarté.
- **Images dans Supabase Storage (retenu)** : bucket public `images`, la note ne garde que le chemin du fichier.
- **Édition en place « à la Notion »** (clic dans le texte) : fragile avec commandes/checklists. Écarté au profit
  d'un bouton ✎ Modifier par étape.

## Données (rétro-compatibles)
```
etape = { titre, blocs, sousEtapes, statut? }   statut ∈ "afaire" | "encours" | "fait" | "bloque" (absent = aucun)
bloc  = … | { type: "image", src, legende }      src = chemin dans le bucket « images »
```
- Valeur de statut inconnue → ignorée. Bloc image sans `src` → ignoré.
- La recherche couvre la légende des images.

## Comportement
- **✎ Modifier** à côté de « Sous-étape » sur chaque étape et sous-étape : seule cette partie passe en
  formulaire (avec ses sous-étapes), avec ses boutons Annuler / Enregistrer ; le reste de la page reste en lecture
  (boutons de lecture masqués, cases désactivées le temps de l'édition). « Modifier » en haut = tout le sujet.
- « Ajouter une étape » / « Sous-étape » depuis la lecture : n'ouvre en édition que la nouvelle partie.
- **Images** : bloc « Image » (bouton qui ouvre le sélecteur de fichier), **Ctrl+V** d'une capture ou glisser-déposer
  dans une étape en édition. Compression dans le navigateur (≤ 1600 px de large, WebP, sinon JPEG), envoi dans le
  bucket. En lecture : image + légende, clic = agrandie dans une fenêtre.
- **Statut** : pastille à côté du titre (À faire gris, En cours bleu, Fait vert, Bloqué rouge). En lecture, la
  pastille est un menu ; changer enregistre tout de suite (même file que les cases à cocher). Sans statut, seul un
  petit « Statut » discret apparaît au survol.

## Contraintes
- Base sans connexion : les images sont lisibles par quiconque a le lien (comme les notes). Pas de suppression
  des fichiers depuis l'appli (droit d'effacement non accordé à la clé publique) ; fichiers orphelins acceptés.
- Offre gratuite : 1 Go de stockage, limite 5 Mo par fichier.

## Laissé au constructeur
Styles exacts, libellés secondaires, nommage des fichiers dans le bucket.
