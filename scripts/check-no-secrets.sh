#!/usr/bin/env bash
# Fails if the working tree contains credential-shaped strings or credential-shaped file names.
# Run before every commit: bash scripts/check-no-secrets.sh
# This is a safety net, not a guarantee. Never put real secrets in the repo in the first place.

set -u
cd "$(dirname "$0")/.." || exit 2

patterns=(
  'sk-[A-Za-z0-9_-]{20,}'                 # AI provider style keys
  'sk_(live|test)_[A-Za-z0-9]{10,}'       # payment provider secret keys
  'whsec_[A-Za-z0-9]{10,}'                # webhook signing secrets
  'rk_(live|test)_[A-Za-z0-9]{10,}'
  'AKIA[0-9A-Z]{16}'                      # cloud access key ids
  'gh[pousr]_[A-Za-z0-9]{30,}'            # GitHub tokens
  'github_pat_[A-Za-z0-9_]{30,}'
  'xox[baprs]-[A-Za-z0-9-]{10,}'          # chat app tokens
  'secret_[A-Za-z0-9]{30,}'               # Notion integration tokens
  'ntn_[A-Za-z0-9]{30,}'
  're_[A-Za-z0-9]{24,}'                   # Resend keys
  '-----BEGIN [A-Z ]*PRIVATE KEY-----'
  '(api[_-]?key|secret|token|password)[[:space:]]*[:=][[:space:]]*["'\'']?[A-Za-z0-9/+_-]{24,}'
)

fail=0

# 1. Credential-shaped file names
while IFS= read -r f; do
  echo 'A credential-shaped filename matched.'
  fail=1
done < <(find . -path ./.git -prune -o -path ./node_modules -prune -o -type f \
  \( -name '.env' -o -name '.env.*' -o -name '*.pem' -o -name '*.key' -o -name '*.p12' \
     -o -name '*_api_key*' -o -name '*_secret*' -o -name '*_password*' -o -name '*_token*' \) -print \
  | grep -v '\.env\.example$')

# 2. Credential-shaped content (this script is excluded so its own patterns do not match)
for p in "${patterns[@]}"; do
  hits=$(grep -RIlE --exclude-dir=.git --exclude-dir=node_modules \
           --exclude='check-no-secrets.sh' -e "$p" .)
  status=$?
  if [ "$status" -gt 1 ]; then
    echo 'check-no-secrets: unable to scan the working tree'
    exit 2
  fi
  if [ -n "$hits" ]; then
    echo 'A credential pattern matched in the working tree.'
    fail=1
  fi
done

if [ "$fail" -eq 0 ]; then
  echo "check-no-secrets: clean"
else
  echo "check-no-secrets: FAILED. Remove the values, rotate anything real, and add a note to BLOCKERS.md without copying the value."
fi
exit "$fail"
