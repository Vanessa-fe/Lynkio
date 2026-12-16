# syntax=docker/dockerfile:1
# Image de production de Filonea (filonea.fr), déployée par Coolify sur le VPS OVH.
# Même modèle que solynk : 3 étapes, sortie Next.js "standalone", utilisateur non-root.

# 1. Dépendances (étape mise en cache tant que package-lock.json ne change pas)
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# 2. Build
FROM node:22-alpine AS builder
WORKDIR /app
# Les variables NEXT_PUBLIC_* sont figées dans le JavaScript au moment du build :
# Coolify les transmet en "build args", Docker ne les expose au build que si elles sont déclarées ici.
# (Les secrets serveur comme SUPABASE_SERVICE_ROLE_KEY ou BREVO_API_KEY ne sont PAS déclarés :
# ils restent des variables d'exécution et n'entrent jamais dans l'image.)
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
ARG NEXT_PUBLIC_APP_URL
ARG NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN
ARG NEXT_PUBLIC_POSTHOG_HOST
ARG NEXT_PUBLIC_SIGNUPS_OPEN
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

# 3. Image finale
FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
RUN addgroup -S nodejs && adduser -S nextjs -G nodejs
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
# Pas de dossier public/ dans ce dépôt (icônes et images passent par src/app) : rien à copier.
USER nextjs
EXPOSE 3000
CMD ["node", "server.js"]
