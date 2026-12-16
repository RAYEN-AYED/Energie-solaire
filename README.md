# Zénith — Le soleil, calculé au watt près.

Projet vitrine : l'application d'un installateur de panneaux solaires (clients, chantiers et chiffres fictifs). Simulateur de toiture au glisser-déposer, course du soleil heure par heure, ombres portées, flux d'énergie, devis instantané, suivi des chantiers et du parc photovoltaïque, réunis sur une seule page.

## Ouvrir
Double-cliquez sur `index.html`. Aucun serveur, aucune connexion ni clé API n'est nécessaire : les polices (Sora et Inter, licence SIL OFL) sont intégrées dans `fonts.css` et toutes les illustrations sont dessinées en SVG.

## Fonctions
- **Simulateur de toiture** : une maison dessinée en SVG avec 20 emplacements. Les panneaux 425 Wc se glissent du plateau vers le toit (souris, doigt, ou clavier) ; un emplacement occupé ou la cheminée refusent le panneau. Boutons « Remplir le toit » et « Vider ».
- **Course du soleil** : la position du soleil est calculée (latitude de Tunis, déclinaison du mois, angle horaire). Le ciel change de couleur de l'aube à la nuit, les étoiles apparaissent, les fenêtres s'allument. Bouton « Jouer la journée » pour faire défiler les heures.
- **Ombre portée** : la cheminée projette son ombre selon la hauteur et l'azimut du soleil ; un panneau à l'ombre est assombri et produit cinq fois moins.
- **Réglages** : mois, orientation (Est → Ouest), inclinaison, batterie 10 kWh. Puissance installée, production annuelle (calibrée à 1 650 kWh/kWc plein sud), économies, retour sur investissement, autoconsommation et CO₂ évité se recalculent en direct.
- **Flux d'énergie** : panneaux, maison, batterie et réseau reliés par des flux animés dont la vitesse suit la puissance ; la charge de la batterie est simulée au quart d'heure depuis minuit.
- **Journée type** : courbes de production et de consommation, curseur à l'heure choisie ; touchez la courbe pour changer l'heure.
- **Devis** : gouvernorat (ensoleillement), type de bâtiment, facture STEG bimestrielle, batterie en option. Puissance conseillée, nombre de panneaux, aide (démo), TVA, total TTC et durée d'amortissement. Contrôle du téléphone tunisien à 8 chiffres, brouillon conservé, bouton « Voir sur mon toit ».
- **Chantiers** : 4 étapes (Étude technique, Dossier STEG, Pose, Mise en service) au glisser-déposer — souris, appui long au doigt, flèches du clavier ou « Étape suivante ». Trois équipes de pose : quand elles sont toutes prises, le chantier est refusé. Une mise en service ajoute la centrale au parc.
- **Parc en direct** : chaque centrale affiche sa production à l'heure du simulateur, sa courbe du jour et son énergie produite ; recherche par client ou ville.
- **Chiffres** : production mensuelle du parc avec info-bulles (souris, toucher, clavier), répartition de la puissance par gouvernorat, indicateurs.
- **Confort** : thème sombre / clair mémorisé, menu mobile, lien d'évitement, modale accessible, animations réduites si le système le demande. Toit, réglages, chantiers, parc et brouillon de devis sont enregistrés dans le navigateur (`localStorage`), avec un bouton pour réinitialiser la démo.

## Structure
```
index.html   structure de la page
style.css    design, thèmes et responsive
app.js       logique (soleil, ombres, simulation, devis, chantiers, parc, graphiques)
fonts.css    polices intégrées en base64
tests/       tests de bout en bout Playwright et résultats
```

## Tests
```
pip install playwright
python -m playwright install chromium
python tests/test_e2e.py
```
21 scénarios lancés en desktop (1440×900) et en mobile (390×844). Résultats : `tests/RESULTATS.md`.

---
Conçu et développé par **Rayen Ayed** — @rayen_ayed_ranos
