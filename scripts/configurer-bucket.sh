#!/usr/bin/env bash
# Configure le bucket pour une lecture publique par POLITIQUE (et non par ACL).
# Usage : scripts/configurer-bucket.sh NOM-DU-BUCKET
#
#  1. Bloc de l'accès public : les ACL publiques restent bloquées, la politique publique est permise
#  2. Propriété des objets : « Propriétaire du bucket appliqué » (ACL désactivées)
#  3. Politique de bucket : lecture publique (s3:GetObject) de tous les objets
#
# Après ceci, chaque fichier publié (bock.json) ou déployé est lisible publiquement,
# sans jamais réappliquer d'ACL.
set -euo pipefail
BUCKET="${1:?Usage : scripts/configurer-bucket.sh NOM-DU-BUCKET}"
cd "$(dirname "$0")/.."

echo "1/3 Bloc de l'accès public (ACL bloquées, politique permise)…"
aws s3api put-public-access-block --bucket "$BUCKET" --public-access-block-configuration \
  BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=false,RestrictPublicBuckets=false

echo "2/3 Propriété des objets : ACL désactivées…"
aws s3api put-bucket-ownership-controls --bucket "$BUCKET" \
  --ownership-controls 'Rules=[{ObjectOwnership=BucketOwnerEnforced}]'

echo "3/3 Politique de lecture publique…"
# Politique passée en texte (pas de fichier temporaire : sous Git Bash, l'AWS CLI
# pour Windows ne trouve pas les chemins /tmp)
aws s3api put-bucket-policy --bucket "$BUCKET" --policy "$(sed "s/NOM-DU-BUCKET/$BUCKET/g" aws/politique-bucket.json)"

REGION="$(aws s3api get-bucket-location --bucket "$BUCKET" --query LocationConstraint --output text)"
[[ "$REGION" == "None" ]] && REGION="us-east-1"
echo "Terminé. Vérification (doit afficher 200) :"
curl -s -o /dev/null -w "%{http_code}\n" "https://$BUCKET.s3.$REGION.amazonaws.com/bock.json"
