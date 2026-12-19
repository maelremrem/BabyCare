# BabyCare · Démarrage rapide

[English instructions](#english)

Pour une **nouvelle installation** avec Docker Compose v2 disposant de `--wait`. Ce mode utilise le volume Docker `babycare-quick_data`, séparé de toute installation existante. Il ne migre aucune donnée. Il n’installe pas le service de mise à jour et ne monte pas le socket Docker.

## Mini-PC Linux et Raspberry Pi

1. Utiliser un Linux 64 bits, Docker Engine et le module Docker Compose. Vérifier avec `uname -m` (x86_64 ou aarch64), `docker info` et `docker compose version`. Sur Raspberry Pi, choisir Raspberry Pi OS **64 bits** et un stockage persistant. Une installation ARM 32 bits ne convient pas.
2. Télécharger le fichier dans un nouveau dossier. Si le dépôt est déjà extrait, ouvrir son dossier `quickstart` et commencer à la commande `docker compose`.

```sh
mkdir babycare-quick && cd babycare-quick
curl -fLO https://raw.githubusercontent.com/maelremrem/BabyCare/main/quickstart/compose.yaml
docker compose up -d --wait --wait-timeout 120
docker compose exec -T babycare cat /data/.auth-password
```

3. Ouvrir [BabyCare sur la machine](http://127.0.0.1:3000). Sur un serveur sans écran, depuis un ordinateur ouvrir un tunnel avec `ssh -L 3000:127.0.0.1:3000 utilisateur@IP_DU_SERVEUR`, puis ouvrir le même lien sur cet ordinateur.

## Windows

1. Démarrer Docker Desktop en mode conteneurs Linux.
2. [Télécharger le ZIP du projet](https://github.com/maelremrem/BabyCare/archive/refs/heads/main.zip), le décompresser, puis ouvrir le dossier `quickstart`.
3. Double-cliquer sur `Start-BabyCare.cmd`. Le premier téléchargement peut prendre quelques minutes. Appuyer sur **Y** pour voir le mot de passe dans la console privée. Le navigateur s’ouvre automatiquement en mode local. Garder Docker Desktop lancé.

## Connexion et accès depuis le téléphone

Un mot de passe aléatoire est créé dans le volume si le fichier est absent. Le modifier dans **Paramètres → Mot de passe**. Sa suppression dans l’application ouvre l’accès jusqu’au redémarrage, qui génère un nouveau mot de passe. Conserver la protection activée.

Par défaut, seule la machine locale peut se connecter. Pour le téléphone, réserver une adresse au serveur sur le routeur et créer un fichier `.env` à côté de `compose.yaml`. Remplacer l’adresse d’exemple par **l’adresse locale du serveur**. Sur Docker Desktop, si la liaison à cette adresse est indisponible, garder le mode local et utiliser un proxy HTTPS.

```dotenv
BABYCARE_BIND=192.168.1.50
BABYCARE_PORT=3000
BABYCARE_TZ=Europe/Paris
```

Relancer `docker compose up -d --wait` dans le même dossier. Ouvrir `http://192.168.1.50:3000` sur le Wi-Fi familial avec l’adresse choisie. Limiter le pare-feu au réseau privé. HTTP ne chiffre ni les identifiants ni les données. Ne pas rediriger le port sur Internet. Préférer un proxy HTTPS pour la confidentialité et les fonctions hors ligne.

## Exploitation

Exécuter les commandes depuis le dossier contenant le fichier rapide. Sur Windows, ouvrir PowerShell dans ce dossier.

| Besoin | Commande |
| --- | --- |
| Vérifier le service | `docker compose ps` |
| Diagnostiquer un échec | `docker compose logs --tail 60 babycare` |
| Sauvegarder la base | `docker compose exec -T babycare node server/backup-cli.js backup` |
| Copier les sauvegardes hors du volume | `docker compose cp babycare:/data/backups ./sauvegardes` |
| Arrêter sans effacer | `docker compose down` |
| Redémarrer | `docker compose up -d --wait` |
| Mettre à jour après sauvegarde | `docker compose pull` puis `docker compose up -d --wait` |

Si le port est occupé, définir seulement `BABYCARE_PORT=3001` dans `.env` et relancer. Si l’historique semble vide, vérifier le dossier et le projet Compose avant de saisir des données. **Ne pas utiliser `down -v`** car cette option supprime le volume. Conserver une copie privée sur un autre support. [Sauvegardes et restauration](../docs/operations.md).

## English

Use a **new installation** with Docker Compose v2 supporting `--wait`. This setup stores data in a separate named volume, `babycare-quick_data`. It does not import an existing installation, mount the Docker socket or install the updater.

### Linux mini PC or Raspberry Pi

Install Docker Engine and its Compose plugin on 64-bit Linux. Check `uname -m` for x86_64 or aarch64, then run `docker info` and `docker compose version`. Choose 64-bit Raspberry Pi OS on a Pi. Run the following in a terminal, or skip the first two lines from the extracted quickstart folder.

```sh
mkdir babycare-quick && cd babycare-quick
curl -fLO https://raw.githubusercontent.com/maelremrem/BabyCare/main/quickstart/compose.yaml
docker compose up -d --wait --wait-timeout 120
docker compose exec -T babycare cat /data/.auth-password
```

Open [the local app](http://127.0.0.1:3000). For a headless server, run `ssh -L 3000:127.0.0.1:3000 user@SERVER_IP` on your computer and use the same local link.

### Windows

Start Docker Desktop in Linux container mode. [Download the project ZIP](https://github.com/maelremrem/BabyCare/archive/refs/heads/main.zip), extract it and double-click `quickstart/Start-BabyCare.cmd`. Press **Y** to show the password privately. The launcher opens the browser for local installations. Keep Docker Desktop running.

### Access, backup and maintenance

The first launch generates a password. Change it in **Settings → Password**. Keep it enabled. Removing it allows access until the next container start generates a replacement.

Access defaults to localhost. To connect a phone on trusted Wi-Fi, reserve a LAN address for the host. Create a file named `.env` beside `compose.yaml` using the example above with the host's LAN IP and your time zone. Restart with `docker compose up -d --wait`. Open the selected address and port in your phone browser. Restrict firewall access to your private network. HTTP is unencrypted. Never forward the port to the internet. Prefer an HTTPS reverse proxy for privacy and offline support. If port 3000 is busy, set `BABYCARE_PORT=3001`.

From the same directory, check `docker compose ps` and `docker compose logs --tail 60 babycare` if startup fails. Before updates run `docker compose exec -T babycare node server/backup-cli.js backup` then `docker compose cp babycare:/data/backups ./backups`. Keep a private copy off the host. Run `docker compose pull` followed by `docker compose up -d --wait` to update. Stop with `docker compose down`. Never add `-v` unless you intend to delete the data.
