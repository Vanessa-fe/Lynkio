#!/bin/zsh
# Met Filonéa en ligne depuis ce Mac (builds automatiques coupés dans Netlify depuis le 18/11/2026).
#
#   scripts/mettre-en-ligne.sh              brouillon (adresse à part, filonea.fr ne change pas)
#   scripts/mettre-en-ligne.sh --prod       production (filonea.fr)
#   scripts/mettre-en-ligne.sh --verifier   contrôles de la production seulement, rien n'est publié
#
# Netlify construit le site avec le code de CE dossier. Avant la production, on vérifie donc qu'il contient
# exactement ce qui est fusionné sur GitHub (incident du 3/12/2026 : dossier resté sur la PR #204, dix-neuf PR
# fusionnées jamais publiées) :
#   - branche main ;
#   - aucun fichier suivi modifié (les fichiers hors de git, comme des CSV de test, sont permis) ;
#   - ni en retard ni en avance sur GitHub (origin/main) ;
#   - dépendances installées depuis la dernière mise à jour de package-lock.json (npm ci).
# Le commit publié est affiché avant la question de confirmation.
#
# Le .env.local de ce Mac sert au développement : il ouvre les inscriptions et contient des clés de test.
# Pendant la construction, il est mis de côté pour que seules les variables enregistrées dans Netlify
# soient utilisées (sinon il serait lu, et même copié dans les fonctions du site). Il est remis en place
# à la fin, même en cas d'erreur ou d'interruption.
set -euo pipefail
cd "${0:A:h}/.."

refuser() {
  print -u2 "Mise en ligne refusée : $1"
  [[ -n "${2:-}" ]] && print -u2 "→ $2"
  exit 1
}

verifier_version() {
  local branche
  branche=$(git symbolic-ref --quiet --short HEAD 2>/dev/null || print "(aucune branche)")
  [[ "$branche" == main ]] || refuser "ce dossier est sur « $branche », pas sur main." "git switch main, puis git pull --ff-only"

  local modifies
  modifies=$(git status --porcelain --untracked-files=no)
  [[ -z "$modifies" ]] || refuser "des fichiers suivis ont été modifiés dans ce dossier :
$modifies" "les enregistrer (commit, puis PR) ou les annuler avant de mettre en ligne"

  GIT_TERMINAL_PROMPT=0 git fetch --quiet origin main 2>/dev/null ||
    refuser "impossible de joindre GitHub pour vérifier la version." "vérifier la connexion, puis relancer"

  local retard avance
  retard=$(git rev-list --count HEAD..origin/main)
  avance=$(git rev-list --count origin/main..HEAD)
  (( retard == 0 )) || refuser "ce dossier a $retard commit(s) de retard sur GitHub." "git pull --ff-only, puis npm ci"
  (( avance == 0 )) || refuser "ce dossier a $avance commit(s) absents de GitHub : seul le code fusionné va en production." "les publier par une PR"

  [[ -f node_modules/.package-lock.json && ! package-lock.json -nt node_modules/.package-lock.json ]] ||
    refuser "les dépendances ne correspondent pas à package-lock.json." "npm ci"

  print "Version publiée : $(git log -1 --format='%h %s') (main, à jour avec GitHub)"
}

case "${1:-}" in
  --verifier)
    verifier_version
    print "Prêt pour la mise en ligne."
    exit 0
    ;;
  --prod)
    verifier_version
    print -n "Mettre en ligne sur filonea.fr ? (oui/non) "; read -r reponse
    [[ "$reponse" == oui ]] || { print "Annulé."; exit 1; }
    ;;
esac

remettre() {
  if [[ -f .env.local.de-cote ]]; then
    mv .env.local.de-cote .env.local
    print ".env.local remis en place."
  fi
}
if [[ -f .env.local ]]; then
  mv .env.local .env.local.de-cote
  trap remettre EXIT
  trap 'exit 130' INT TERM
fi

# Ancienne construction qui contiendrait encore une copie du .env.local
rm -rf .netlify/functions-internal

netlify deploy --build "$@"
