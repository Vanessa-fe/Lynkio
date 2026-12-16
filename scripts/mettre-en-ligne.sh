#!/bin/zsh
# Met Filonea en ligne : Coolify (VPS OVH) construit et déploie la branche main de GitHub.
# Depuis le 16/12/2026, filonea.fr n'est plus servi par Netlify.
#
#   scripts/mettre-en-ligne.sh --verifier   montre ce qui partirait en ligne, rien n'est publié
#   scripts/mettre-en-ligne.sh --prod       met en ligne sur filonea.fr (demande « oui » avant)
#
# Ce qui part en ligne, c'est main sur GitHub, pas le contenu de ce dossier : on n'a donc plus besoin de vérifier
# le dossier local (l'incident du 3/12/2026, des PR fusionnées jamais publiées, ne peut plus arriver ainsi).
# Le déploiement automatique à chaque fusion est coupé dans Coolify : c'est ce script qui le lance.
#
# Garde-fous :
#   - le commit à publier (origin/main) et celui en ligne sont affichés avant la question ;
#   - refus si un déploiement est déjà en cours ;
#   - après le déploiement, contrôle de filonea.fr (accueil, connexion, MCP) ; en cas d'échec, Coolify garde
#     l'ancienne version (bouton « Rollback » de l'app filonea).
# Les migrations Supabase et les fonctions Edge ne sont PAS concernées : elles se mettent en ligne à part, avec
# l'accord de Vanessa (voir CLAUDE.md).
#
# Le jeton de l'API Coolify (droits read + write + deploy) est lu dans ~/.config/coolify-token (chmod 600),
# jamais affiché ni écrit dans le dépôt.
set -euo pipefail
cd "${0:A:h}/.."

COOLIFY=https://coolify.solynk.fr/api/v1
APP=eoghbwdy2shbcw1dspzgtu58   # app « filonea », projet « Filonea »
SITE=https://filonea.fr
JETON_FICHIER=~/.config/coolify-token

refuser() {
  print -u2 "Mise en ligne refusée : $1"
  [[ -n "${2:-}" ]] && print -u2 "→ $2"
  exit 1
}

[[ -r $JETON_FICHIER ]] || refuser "jeton Coolify introuvable ($JETON_FICHIER)." \
  "en créer un dans Coolify → Security → API Tokens (read, write, deploy) et l'enregistrer dans ce fichier"
JETON=$(tr -d '\n\r ' < $JETON_FICHIER)

# Appel à l'API Coolify ; s'arrête avec un message clair si elle ne répond pas
api() {
  local methode=$1 chemin=$2 corps=${3:-}
  local args=(-sS --fail-with-body --max-time 30 -X "$methode" -H "Authorization: Bearer $JETON" -H "Accept: application/json")
  [[ -n "$corps" ]] && args+=(-H "Content-Type: application/json" -d "$corps")
  curl "${args[@]}" "$COOLIFY$chemin" || refuser "l'API Coolify ne répond pas ($methode $chemin)." \
    "vérifier https://coolify.solynk.fr et le jeton"
}

# Lit un champ dans le JSON reçu sur l'entrée standard (node est déjà là pour le projet)
champ() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{let v=JSON.parse(s);for(const k of process.argv[1].split("."))v=v?.[k];console.log(v??"")})' "$1"; }

verifier() {
  GIT_TERMINAL_PROMPT=0 git fetch --quiet origin main 2>/dev/null ||
    refuser "impossible de joindre GitHub pour lire main." "vérifier la connexion, puis relancer"

  A_PUBLIER=$(git rev-parse origin/main)
  local derniers en_cours
  derniers=$(api GET "/deployments/applications/$APP?take=10")
  EN_LIGNE=$(print -r -- "$derniers" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const d=(JSON.parse(s).deployments||[]).find(x=>x.status==="finished");console.log(d?d.commit:"")})')
  en_cours=$(print -r -- "$derniers" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{console.log((JSON.parse(s).deployments||[]).filter(x=>["queued","in_progress"].includes(x.status)).length)})')
  (( en_cours == 0 )) || refuser "un déploiement est déjà en cours dans Coolify." "attendre qu'il finisse, puis relancer"

  print "À publier : $(git log -1 --format='%h %s' $A_PUBLIER) (main sur GitHub)"
  if [[ -z "$EN_LIGNE" ]]; then
    print "En ligne   : inconnu"
  elif [[ "$EN_LIGNE" == "$A_PUBLIER" ]]; then
    print "En ligne   : la même version, rien de nouveau à publier"
  else
    print "En ligne   : $(git log -1 --format='%h %s' $EN_LIGNE 2>/dev/null || print ${EN_LIGNE:0:7})"
    print "Nouveau    : $(git rev-list --count $EN_LIGNE..$A_PUBLIER 2>/dev/null || print '?') commit(s)"
  fi
}

# Après le déploiement : les pages qui doivent répondre (code attendu)
controler_site() {
  local ok=1 chemin attendu recu
  for chemin attendu in / 200 /login 200 /api/mcp 401; do
    recu=$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 "$SITE$chemin" || print 000)
    if [[ "$recu" == "$attendu" ]]; then print "  ✓ $chemin ($recu)"; else print -u2 "  ✗ $chemin : $recu au lieu de $attendu"; ok=0; fi
  done
  (( ok )) || refuser "filonea.fr ne répond pas comme prévu après le déploiement." \
    "Coolify → projet Filonea → app filonea → Deployments → « Rollback » vers la version précédente"
}

case "${1:-}" in
  --verifier)
    verifier
    print "Prêt pour la mise en ligne."
    ;;
  --prod)
    verifier
    print -n "Mettre en ligne sur filonea.fr ? (oui/non) "; read -r reponse
    [[ "$reponse" == oui ]] || { print "Annulé."; exit 1; }

    deploiement=$(api POST /deploy "{\"uuid\":\"$APP\"}" | champ deployments.0.deployment_uuid)
    [[ -n "$deploiement" ]] || refuser "Coolify n'a pas accepté le déploiement."
    print "Déploiement lancé ($deploiement), compter 2 à 5 minutes…"

    statut=""
    for i in {1..60}; do   # 60 × 10 s = 10 minutes au plus
      sleep 10
      statut=$(api GET "/deployments/$deploiement" | champ status)
      [[ "$statut" == finished || "$statut" == failed || "$statut" == cancelled* ]] && break
    done
    [[ "$statut" == finished ]] || refuser "le déploiement s'est terminé en « ${statut:-délai dépassé} » ; filonea.fr garde la version précédente." \
      "lire le journal dans Coolify → app filonea → Deployments"

    print "Déploiement terminé. Contrôle de filonea.fr :"
    sleep 5
    controler_site
    print "En ligne : $(git log -1 --format='%h %s' $A_PUBLIER)"
    ;;
  *)
    print -u2 "Usage : scripts/mettre-en-ligne.sh --verifier | --prod"
    print -u2 "(Il n'y a plus de brouillon Netlify : pour essayer une branche, demander une copie de test dans Coolify.)"
    exit 1
    ;;
esac
