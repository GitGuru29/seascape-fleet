#!/bin/bash
set -eu
IFS= read -r -s -p "Choose a temporary password for the synthetic local admin: " temporary
printf '\n'
printf '%s' "$temporary" | node scripts/local-fixture.mjs
unset temporary
