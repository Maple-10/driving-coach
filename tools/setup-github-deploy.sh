#!/usr/bin/env bash
# One-time setup (run in Cloud Shell as the project owner): lets GitHub Actions on
# Maple-10/driving-coach's main branch deploy Firebase Hosting for dryv-ca, with no
# stored key or password (Workload Identity Federation). Safe to re-run.
set -euo pipefail
P=dryv-ca
N=$(gcloud projects describe "$P" --format='value(projectNumber)')
SA=dryv-deployer@$P.iam.gserviceaccount.com
REPO=Maple-10/driving-coach

gcloud iam service-accounts describe "$SA" --project="$P" >/dev/null 2>&1 ||
  gcloud iam service-accounts create dryv-deployer --display-name="Dryv monthly deploy from GitHub" --project="$P"
for role in roles/firebasehosting.admin roles/serviceusage.serviceUsageConsumer; do
  gcloud projects add-iam-policy-binding "$P" --member="serviceAccount:$SA" --role="$role" --condition=None -q --format=none
done
gcloud iam workload-identity-pools describe github --location=global --project="$P" >/dev/null 2>&1 ||
  gcloud iam workload-identity-pools create github --location=global --display-name="GitHub" --project="$P"
gcloud iam workload-identity-pools providers describe github --location=global --workload-identity-pool=github --project="$P" >/dev/null 2>&1 ||
  gcloud iam workload-identity-pools providers create-oidc github --location=global --workload-identity-pool=github \
    --issuer-uri=https://token.actions.githubusercontent.com \
    --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref" \
    --attribute-condition="assertion.repository=='$REPO' && assertion.ref=='refs/heads/main'" --project="$P"
gcloud iam service-accounts add-iam-policy-binding "$SA" --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/$N/locations/global/workloadIdentityPools/github/attribute.repository/$REPO" \
  --project="$P" --format=none
echo "SETUP-DONE provider=projects/$N/locations/global/workloadIdentityPools/github/providers/github sa=$SA"
