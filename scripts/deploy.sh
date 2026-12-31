#!/usr/bin/env bash
# Manual deploy to https://tawrida.cloud.run — uses YOUR Google login, no keys.
# One-time: install gcloud (https://cloud.google.com/sdk/docs/install) and run:
#   gcloud auth login
# Then from the repo root:  ./scripts/deploy.sh
set -euo pipefail
PROJECT=impressive-toolbox-3lcf1
REGION=europe-west1

git pull origin main
npm ci
npm test
npm run build
npm prune --omit=dev
gcloud alpha run deploy twarda \
  --project=$PROJECT --billing-project=$PROJECT \
  --source . --no-build --base-image=nodejs22 --run-upload \
  --region=$REGION --allow-unauthenticated \
  --labels=managed-by=antigravity --max=1 --no-cpu-boost --quiet
npm ci  # restore dev dependencies
echo "Deployed: https://tawrida.cloud.run/admin"
