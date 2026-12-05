import Link from 'next/link'
import { Logo } from '@/components/brand/logo'
import { FadeIn } from '@/components/motion/reveal'
import { SIGNUPS_OPEN } from '@/lib/constants/signup'
import { CookieSettingsButton } from '@/components/analytics/cookie-banner'

export function Footer() {
  return (
    <footer className="overflow-hidden border-t border-ink/[0.07]">
      <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-5 px-4 py-10 text-sm text-ink/60 sm:flex-row md:px-6">
        <div className="flex flex-col items-center gap-2 sm:items-start">
          <Logo className="text-ink" />
          <p>L&apos;outil de prospection des freelances.</p>
        </div>
        <div className="flex gap-5">
          <Link href="/connecter-assistant-ia" className="hover:text-ink">
            Assistant IA (MCP)
          </Link>
          <Link href="/contact" className="hover:text-ink">
            Contact
          </Link>
          <Link href="/login" className="hover:text-ink">
            Se connecter
          </Link>
          {SIGNUPS_OPEN && (
            <Link href="/signup" className="hover:text-ink">
              Créer un compte
            </Link>
          )}
        </div>
      </div>
      <FadeIn y={60} className="pointer-events-none select-none px-4 md:px-6">
        <p
          aria-hidden
          className="pb-[0.12em] text-center font-display text-[22vw] font-bold leading-[0.95] tracking-[-0.07em] text-brand-100 lg:text-[17rem]"
        >
          filonea
        </p>
      </FadeIn>
      <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 border-t border-ink/[0.07] px-4 py-6 text-xs text-ink/60 sm:flex-row md:px-6">
        <p>© {new Date().getFullYear()} Filonea</p>
        <p className="flex flex-wrap justify-center gap-x-3 gap-y-1">
          <Link href="/mentions-legales" className="hover:text-ink">
            Mentions légales
          </Link>
          <Link href="/conditions" className="hover:text-ink">
            Conditions générales
          </Link>
          <Link href="/confidentialite" className="hover:text-ink">
            Confidentialité
          </Link>
          <CookieSettingsButton className="hover:text-ink" />
        </p>
      </div>
    </footer>
  )
}
