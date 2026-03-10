# TP1 – Serverless & Object Storage : Azure Functions vs AWS Lambda

## Architecture mise en place

Ce projet implémente une architecture événementielle serverless sur deux plateformes cloud en local, avec des émulateurs (**Azurite** pour Azure, **LocalStack** pour AWS).

### Schéma global

```
┌─────────────────────────────────────────────────────────────┐
│                        AZURE (Azurite)                      │
│                                                             │
│  HTTP POST ──► httpUpload ──► Blob Storage (uploads/)       │
│                                      │                      │
│                                      ▼ (Blob Trigger)       │
│                               blobProcessor ──► Table Storage│
└─────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────┐
│                       AWS (LocalStack)                      │
│                                                             │
│  CLI invoke ──► upload-function ──► S3 (mon-bucket-tp)      │
│                                         │                   │
│                                         ▼ (S3 Event)        │
│                                  process-function ──► DynamoDB│
└─────────────────────────────────────────────────────────────┘
```

---

## Rôle de chaque fonction

### Azure

| Fonction | Déclencheur | Rôle |
|---|---|---|
| `httpUpload` | HTTP POST | Reçoit un JSON `{ name, content }` et écrit un blob dans le container `uploads` |
| `blobProcessor` | Blob Trigger sur `uploads/{name}` | Détecte l'arrivée d'un blob et enregistre ses métadonnées (nom, date, taille, extrait) dans Table Storage |

### AWS

| Fonction | Déclencheur | Rôle |
|---|---|---|
| `upload-function` | Invocation CLI (event JSON) | Reçoit un event `{ name, content }` et upload le fichier dans le bucket S3 |
| `process-function` | S3 Event `ObjectCreated:*` | Détecte l'ajout d'un objet S3, lit son contenu et enregistre ses métadonnées dans DynamoDB |

---

## Procédure pour lancer en local

### Prérequis

- Node.js >= 18
- Azure Functions Core Tools v4 (`brew install azure-functions-core-tools@4`)
- Docker
- AWS CLI (`brew install awscli`)

### Partie A — Azure

#### 1. Démarrer Azurite

Dans VS Code : `Cmd+Shift+P` → **Azurite: Start**

Ou en ligne de commande :
```bash
npx azurite --location /tmp/azurite --skipApiVersionCheck --debug /tmp/azurite/debug.log
```

#### 2. Lancer les fonctions Azure

```bash
cd azure
func start
```

Les fonctions sont disponibles :
- `httpUpload` : POST http://localhost:7071/api/httpUpload
- `blobProcessor` : BlobTrigger sur `uploads/{name}`

#### 3. Tester

```bash
curl -X POST http://localhost:7071/api/httpUpload \
  -H "Content-Type: application/json" \
  -d '{"name": "test.txt", "content": "Hello Azure Serverless!"}'
```

---

### Partie B — AWS

#### 1. Démarrer LocalStack

```bash
cd aws
docker compose up -d
```

#### 2. Configurer AWS CLI

```bash
aws configure set aws_access_key_id test
aws configure set aws_secret_access_key test
aws configure set region eu-west-1
```

#### 3. Créer les ressources

```bash
aws --endpoint-url=http://localhost:4566 s3 mb s3://mon-bucket-tp

aws --endpoint-url=http://localhost:4566 dynamodb create-table \
  --table-name tp-results \
  --attribute-definitions AttributeName=id,AttributeType=S \
  --key-schema AttributeName=id,KeyType=HASH \
  --billing-mode PAY_PER_REQUEST
```

#### 4. Déployer les fonctions Lambda

```bash
# Packager
cd functions/upload && npm install && zip -r ../../upload.zip . && cd ../..
cd functions/processor && npm install && zip -r ../../processor.zip . && cd ../..

# Déployer
aws --endpoint-url=http://localhost:4566 lambda create-function \
  --function-name upload-function \
  --runtime nodejs18.x \
  --handler index.handler \
  --role arn:aws:iam::000000000000:role/lambda-role \
  --zip-file fileb://upload.zip

aws --endpoint-url=http://localhost:4566 lambda create-function \
  --function-name process-function \
  --runtime nodejs18.x \
  --handler index.handler \
  --role arn:aws:iam::000000000000:role/lambda-role \
  --zip-file fileb://processor.zip

# Configurer le trigger S3
aws --endpoint-url=http://localhost:4566 s3api put-bucket-notification-configuration \
  --bucket mon-bucket-tp \
  --notification-configuration '{
    "LambdaFunctionConfigurations": [{
      "LambdaFunctionArn": "arn:aws:lambda:eu-west-1:000000000000:function:process-function",
      "Events": ["s3:ObjectCreated:*"]
    }]
  }'
```

#### 5. Tester

```bash
aws --endpoint-url=http://localhost:4566 lambda invoke \
  --function-name upload-function \
  --cli-binary-format raw-in-base64-out \
  --payload '{"name": "test.txt", "content": "Hello AWS Serverless!"}' \
  output.json

# Vérifier S3
aws --endpoint-url=http://localhost:4566 s3 ls s3://mon-bucket-tp/

# Vérifier DynamoDB
aws --endpoint-url=http://localhost:4566 dynamodb scan --table-name tp-results
```

---

## Analyse comparative

### 1. Modèle de triggers

**Azure Functions** utilise un système de **bindings déclaratifs** : le trigger est défini directement dans le code via `app.storageBlob(...)` avec un paramètre `path` et `connection`. Azure Functions Core Tools gère automatiquement l'abonnement aux événements du storage. Il n'y a aucune configuration externe à faire : tout est colocalisé dans le code de la fonction.

**AWS Lambda** repose sur une **configuration explicite et impérative** : le trigger S3 doit être enregistré séparément via `s3api put-bucket-notification-configuration`. Le code de la fonction ne "sait" pas d'où vient son déclenchement — il reçoit simplement un event JSON avec les infos S3. Cette séparation offre plus de flexibilité (même Lambda déclenchable depuis plusieurs sources) mais ajoute une étape de configuration manuelle.

> **Résumé** : Azure est plus "magique" et rapide à mettre en place. AWS est plus explicite et modulaire, au prix d'une configuration supplémentaire.

---

### 2. Developer Experience (DX)

**Azure** propose une expérience très intégrée grâce à VS Code + l'extension Azure Functions. La commande `func new` génère automatiquement les templates, `func start` lance le runtime avec hot-reload, et les logs sont clairs et immédiats. Le principal obstacle rencontré : la compatibilité de version entre le SDK `@azure/storage-blob` (version récente) et Azurite, résolue avec `--skipApiVersionCheck`.

**AWS** demande plus de configuration initiale : installer Docker, démarrer LocalStack, configurer AWS CLI, packager les fonctions en ZIP, les déployer manuellement. Il n'existe pas d'équivalent à `func start` pour un workflow local complet. En revanche, les logs LocalStack via Docker sont détaillés et le comportement est très fidèle à AWS réel.

> **Résumé** : Azure offre une meilleure DX out-of-the-box pour le développement local. AWS demande plus de setup mais offre un environnement très proche de la production.

---

### 3. Configuration

**Azure** : la configuration est majoritairement **déclarative et centralisée** dans `local.settings.json` (variables d'environnement) et dans le code des fonctions (bindings). Très peu de boilerplate : une fonction = un fichier, le trigger est déclaré inline.

**AWS** : la configuration est **impérative et dispersée** : variables d'environnement dans le code, création des ressources via CLI, configuration des triggers via `s3api`, packaging en ZIP. Le boilerplate est plus important, notamment la gestion des credentials et de l'endpoint LocalStack dans chaque fonction.

> **Résumé** : Azure centralise mieux la configuration pour un usage local. AWS est plus verbeux mais reflète mieux la réalité d'un déploiement cloud.

---

### 4. Émulateurs locaux

**Azurite** est léger, intégré à VS Code, et démarre en quelques secondes. Il émule Blob, Queue et Table Storage fidèlement. La limitation principale rencontrée : les versions d'API récentes du SDK ne sont pas toujours supportées, ce qui nécessite `--skipApiVersionCheck`. Pas besoin de Docker.

**LocalStack** est plus complet (émule une large partie d'AWS) mais nécessite Docker et est plus lourd. Le démarrage prend 10-15 secondes. La fidélité est bonne pour S3, Lambda et DynamoDB. Les logs Docker donnent une bonne visibilité sur ce qui se passe en interne.

> **Résumé** : Azurite est plus simple et rapide pour Azure. LocalStack est plus puissant mais plus lourd pour AWS.

---

### 5. Portabilité

**Azure Functions** : le code est fortement couplé au SDK Azure (`@azure/storage-blob`, `@azure/data-tables`) et aux concepts propres à Azure (bindings, `context`). Migrer vers AWS demanderait de réécrire la logique de trigger et de remplacer tous les appels SDK.

**AWS Lambda** : le code est découplé du mécanisme de trigger (la fonction reçoit un event JSON générique), mais couplé au SDK AWS (`@aws-sdk/client-s3`, `@aws-sdk/client-dynamodb`). La logique métier est plus facilement extractible, mais les appels au storage restent spécifiques à AWS.

> **Résumé** : dans les deux cas, le code est lié au cloud provider. AWS offre une légère meilleure séparation entre la logique métier et le mécanisme de déclenchement grâce aux events JSON génériques.

---

### Tableau récapitulatif

| Axe | Azure Functions | AWS Lambda |
|---|---|---|
| **Triggers** | Déclaratifs, inline dans le code | Explicites, configuration séparée |
| **DX locale** | Excellente (func start, VS Code) | Correcte mais setup plus long |
| **Configuration** | Centralisée, peu de boilerplate | Dispersée, plus verbeux |
| **Émulateur** | Azurite — léger, rapide | LocalStack — complet, plus lourd |
| **Portabilité** | Faible (couplage fort SDK) | Faible (couplage SDK, meilleure séparation logique) |
