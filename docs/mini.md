# BabyCare Mini

Installer BabyCare 0.9.0 ou supérieur avant de configurer le firmware 1.4.0. Les deux cibles sont le XIAO ESP32-C3 et le C3 SuperMini. Utiliser uniquement le fichier prévu pour la carte.

## Associer un appareil

1. Sélectionner le bébé dans BabyCare. Ouvrir **Famille → Réglages → Appareils associés**, saisir un nom, cocher **BabyCare Mini** et générer une clé.
2. Copier la clé privée `bm_` affichée une seule fois. Elle permet de consulter le résumé de ce bébé et de saisir ses biberons, ses couches et ses périodes de sommeil. Les clés des autres intégrations conservent leurs droits.
3. Sur le Mini, maintenir la molette 5 secondes, ouvrir **Wi-Fi / API** et se connecter au point d’accès avec le code affiché. Renseigner l’URL de BabyCare et mettre la clé dans le champ du mot de passe. Utiliser HTTPS avec le certificat racine configuré dans le firmware. En HTTP sur le réseau local, la clé circule en clair.
4. Après le redémarrage, revenir dans **Appareils associés**. La carte, la version du firmware et la dernière connexion permettent de vérifier l’association. Le serveur actualise cette date au maximum une fois par minute.
5. Ouvrir **Configurer le Mini** et envoyer les réglages. Le Mini les récupère au prochain échange, normalement sous dix secondes hors menus. Les changements effectués ensuite sur la molette restent actifs jusqu’au prochain envoi. Les réglages affichés sur le web correspondent au dernier envoi.

Pour changer de bébé, créer une nouvelle clé sur le bon profil et la saisir dans le portail. Révoquer l’ancienne clé avec la corbeille. Le mode historique par mot de passe familial reste disponible pour la saisie des biberons.

## Utilisation

- Depuis l’horloge, tourner ou cliquer pour choisir le volume du biberon puis cliquer pour enregistrer.
- Maintenir 2 à 4 secondes puis relâcher pour choisir une couche (pipi, selles ou mixte), une sieste, une nuit ou un réveil. Cliquer pour confirmer. Un appui de 2 secondes annule. Le réveil ne peut arrêter que la séance sélectionnée.
- L’écran alterne le total du jour avec l’heure estimée du prochain biberon quand les données le permettent. Cette estimation utilise les intervalles déjà enregistrés. Le temps de sommeil s’affiche pendant un chrono actif.
- Les saisies nécessitent une connexion. Si une confirmation manque, vérifier le journal depuis un autre appareil puis maintenir 3 secondes sur l’écran d’erreur avant toute nouvelle saisie. Aucun renvoi automatique.
