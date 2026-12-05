# Casamall Livraison — Railway

Commandes, stock Atlas, équipe, commissions et profit en français, anglais et arabe. Cette branche `railway` fonctionne sous Node.js 24 avec une base SQLite sur volume persistant. Aucun compte Cloudflare ou Cloudflare Access n’est nécessaire.

## Déployer

1. Dans Railway : New Project → Deploy from GitHub Repo → RADI14/Casamalllivraison. Sélectionner la branche **railway** dans les paramètres Source. Le Dockerfile et railway.json configurent la construction et le démarrage.
2. Ajouter un **Volume** à ce service, chemin de montage **/data**. Garder **une seule instance** ; ne pas lancer plusieurs réplicas de cette base SQLite.
3. Ajouter ces variables au service :

| Variable | Valeur |
| --- | --- |
| OWNER_EMAIL | Votre email administrateur, en minuscules |
| ADMIN_PASSWORD | Votre mot de passe administrateur privé, entre 12 et 128 caractères |
| APP_URL | Le lien HTTPS public généré par Railway, sans slash final |
| SQLITE_PATH | `/data/casamall.sqlite` |
| ATLAS_API_KEY | Votre clé Atlas privée |

Ne jamais mettre les mots de passe ou clés dans GitHub, les logs ou un message public. Les variables doivent être renseignées dans Railway, pas dans le Dockerfile.

4. Déployer puis Settings → Networking → Generate Domain. Le port est fourni par Railway. Le healthcheck `/api/health` vérifie la base et ses migrations ; il ne valide pas la configuration Atlas ou le mot de passe.
5. Ouvrir le domaine généré et se connecter avec OWNER_EMAIL et ADMIN_PASSWORD. Dans **Équipe**, créer chaque collaboratrice avec son nom, son email et un mot de passe d’au moins 12 caractères. Elle ne voit que ses commandes et sa commission. Le propriétaire peut changer son mot de passe ou suspendre son compte. Aucun email d’invitation n’est envoyé.

Les migrations s’appliquent automatiquement au démarrage sur le volume, jamais pendant le build. Activer les sauvegardes de volume dans Railway. Les coûts et limites dépendent de votre offre Railway ; ne choisissez pas d’abonnement payant sans vérifier son prix.

## Données et sécurité

Cette nouvelle installation n’importe pas automatiquement les commandes, comptes ou paiements de Sites ou Cloudflare D1. Le stock est récupéré dans Atlas avec la clé configurée. Les anciennes données peuvent être migrées séparément avant la bascule.

Les mots de passe des agents sont salés et hachés avec scrypt ; les sessions opaques sont stockées sous forme de hash, expirent après 12 heures et utilisent un cookie HttpOnly, Secure en production, SameSite=Lax. Les changements d’email, de mot de passe ou d’état révoquent les sessions de l’agent. Chaque requête vérifie encore son compte actif et son périmètre. Les mutations contrôlent l’origine ; la connexion limite les tentatives par email et globalement. Le mot de passe propriétaire se change dans les variables Railway. Pour une révocation immédiate de toutes ses sessions, supprimer celles du propriétaire en base lors d’une intervention administrateur.

## Développement

Node.js 24 requis.

```
pnpm install --frozen-lockfile
node --experimental-strip-types --test tests/*.test.mjs
pnpm exec tsc --noEmit
pnpm run build
```

Pour lancer localement, définir OWNER_EMAIL, ADMIN_PASSWORD et SQLITE_PATH sur un fichier local durable, puis `pnpm dev` ou `pnpm start`. Ne pas utiliser une copie de la base de production pour les tests.

La branche main conserve la version Cloudflare. Les corrections de conservation du prix sont incluses dans cette branche Railway.

## Alertes WhatsApp pour le stock Atlas sur Railway

Dans les variables du service Railway, renseigner `STOCK_WHATSAPP_TOKEN`
(secret), `STOCK_WHATSAPP_PHONE_ID` (ID du numéro expéditeur Cloud API),
`STOCK_WHATSAPP_RECIPIENT` (numéro destinataire au format international) et
`STOCK_WHATSAPP_TEMPLATE` (nom d’un modèle WhatsApp approuvé). Le modèle
doit utiliser quatre paramètres de corps positionnels. Exemple à soumettre
dans WhatsApp Manager avec le français (`fr`) comme langue :

> FastLivraison – Mise à jour du stock Atlas. Produit : {{1}}. Quantité précédente : {{2}}. Quantité disponible : {{3}}. État : {{4}}. Consultez le stock dans FastLivraison.

Si le modèle utilise une autre langue, configurer également
`STOCK_WHATSAPP_LANGUAGE`. Le premier relevé établit le stock initial.
Chaque changement observé à la synchronisation Atlas produit ensuite une
alerte. Les quantités de 1 à 5 sont signalées comme stock faible et 0
comme rupture. Les changements intermédiaires entre deux relevés peuvent
ne pas être visibles dans le stock transmis par Atlas.
