import { LEGAL_ROUTES, PUBLIC_ROUTES } from '@/lib/constants/legal'
import { createServerClient } from '@supabase/ssr'
import { type NextRequest, NextResponse } from 'next/server'
import type { Database } from '@/types/database'
import { isOAuthClaims } from './oauth-claims'

/**
 * Client Supabase pour le middleware
 * Gère le rafraîchissement automatique de la session
 */
export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({
    request,
  })

  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          )
          supabaseResponse = NextResponse.next({
            request,
          })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
          Object.entries(headers).forEach(([name, value]) =>
            supabaseResponse.headers.set(name, value)
          )
        },
      },
    }
  )

  // IMPORTANT : aucune logique entre createServerClient et getClaims().
  // getClaims() rafraîchit la session si besoin, puis vérifie le jeton avec la clé
  // publique du projet (ES256), sans appel réseau à chaque page (contrairement à getUser()).
  const { data: claimsData } = await supabase.auth.getClaims()
  // Jeton OAuth d'un assistant placé dans un cookie : « pas connecté », il ne sert qu'au serveur MCP (étape O1)
  const user = claimsData?.claims && !isOAuthClaims(claimsData.claims) ? claimsData.claims : null

  // Compatibilité avec les anciens emails de récupération qui pointaient
  // directement vers une route inexistante.
  if (
    request.nextUrl.pathname === '/login' &&
    request.nextUrl.searchParams.has('code') &&
    request.nextUrl.searchParams.get('redirect') === '/auth/update-password'
  ) {
    const url = request.nextUrl.clone()
    url.pathname = '/auth/callback'
    url.searchParams.set('next', '/update-password')
    url.searchParams.delete('redirect')
    return NextResponse.redirect(url)
  }

  // Routes publiques
  const authRoutes = ['/login', '/signup', '/reset-password']
  const isAuthRoute = authRoutes.some((route) =>
    request.nextUrl.pathname.startsWith(route)
  )
  // Liens des e-mails : la personne n'est pas encore connectée en arrivant
  const isAuthCallback = ['/auth/callback', '/auth/confirm'].includes(request.nextUrl.pathname)
  // Pages légales : lisibles par tout le monde, connecté ou non
  const isLegalRoute = LEGAL_ROUTES.includes(request.nextUrl.pathname)
  // Formulaire d'aide : aussi pour les visiteurs et les personnes qui ne peuvent plus se connecter
  const isOpenRoute = PUBLIC_ROUTES.includes(request.nextUrl.pathname)
  // Lien « ne plus être contacté » des e-mails de prospection : ouvert par des personnes sans compte
  const isOptOutRoute = request.nextUrl.pathname.startsWith('/stop/')
  const isPublicRoute = isAuthRoute || isAuthCallback || isLegalRoute || isOpenRoute || isOptOutRoute

  // Redirection si non authentifié et accès à une route protégée
  if (!user && !isPublicRoute && request.nextUrl.pathname !== '/') {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    url.searchParams.set('redirect', request.nextUrl.pathname + request.nextUrl.search)
    return NextResponse.redirect(url)
  }

  // Redirection si authentifié et accès à une route publique
  if (user && isAuthRoute) {
    const url = request.nextUrl.clone()
    url.pathname = '/dashboard'
    return NextResponse.redirect(url)
  }

  return supabaseResponse
}
