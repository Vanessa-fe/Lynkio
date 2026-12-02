/**
 * Angle d'approche suggéré pour une fiche, sans IA : des règles simples à partir des faits du
 * registre et des signaux observés. C'est toujours une hypothèse (présentée comme telle à l'écran),
 * jamais un besoin constaté. Valable pour tous les métiers : les phrases parlent du client, pas
 * de la prestation.
 */

export type ApproachAngle = {
  // Ce qu'on propose de mettre en avant dans le premier message
  angle: string
  // Les faits sur lesquels repose la suggestion (affichés pour qu'on puisse en juger)
  because: string
}

type AngleInput = {
  approach: 'profile' | 'partner' | null
  sizeCategory: string | null
  foundedOn: string | null
  signalTypes: string[]
  hasDecisionMaker: boolean
  now?: Date
}

// Signaux observés → angle. Le premier présent dans cet ordre l'emporte (du plus parlant au moins).
const SIGNAL_ANGLES: { types: string[]; angle: string; because: string }[] = [
  {
    // Les signaux tirés des offres d'emploi (France Travail) ont été retirés le 13/11/2026 (00065)
    types: ['linkedin_post_request'],
    angle: 'Répondez à leur demande : montrez en une phrase que vous avez déjà fait ce qu’ils cherchent, et proposez un échange court.',
    because: 'ils ont publié une demande de prestataire',
  },
  {
    types: ['funding_round'],
    angle: 'Ils viennent de lever des fonds : parlez de ce qui les aidera à grandir vite, avec un exemple chiffré si vous en avez un.',
    because: 'levée de fonds observée',
  },
  {
    types: ['public_contract_won'],
    angle: 'Ils viennent de remporter un marché : proposez-vous en renfort pour les aider à le livrer, avec vos disponibilités.',
    because: 'marché public remporté (BOAMP)',
  },
  {
    types: ['business_takeover'],
    angle: 'Ils viennent de reprendre ce commerce : félicitez-les et proposez votre aide pour le remettre à leur image.',
    because: 'reprise d’un fonds publiée au BODACC',
  },
  {
    types: ['manager_change'],
    angle: 'Nouveau dirigeant : présentez-vous simplement et proposez un échange pour connaître ses priorités.',
    because: 'changement de dirigeant publié au BODACC',
  },
  {
    types: ['branch_opened', 'new_establishment'],
    angle: 'Ils ouvrent un nouveau lieu : proposez votre aide pour bien démarrer cette ouverture.',
    because: 'nouvel établissement',
  },
  {
    types: ['headquarters_move'],
    angle: 'Ils changent d’adresse : parlez de ce qu’un déménagement oblige à mettre à jour dans votre domaine.',
    because: 'siège transféré (BODACC)',
  },
  {
    types: ['revenue_growth'],
    angle: 'Leur activité progresse : proposez ce qui les aidera à suivre la croissance, avec un exemple concret.',
    because: 'chiffre d’affaires en hausse (comptes publiés)',
  },
  {
    types: ['headcount_growth'],
    angle: 'L’équipe s’agrandit : proposez de les soulager sur ce qu’ils n’ont pas encore le temps de faire en interne.',
    because: 'effectif en croissance',
  },
  {
    types: ['no_website', 'outdated_website', 'slow_website', 'inactive_blog', 'missing_meta_description', 'no_site_video', 'stock_photos', 'no_social_links'],
    angle: 'Leur présence en ligne peut être améliorée : citez un point précis que vous avez remarqué, sans critiquer.',
    because: 'un point à améliorer remarqué sur leur site',
  },
  {
    types: ['recently_created'],
    angle: 'Entreprise toute récente : parlez de ce qu’il faut mettre en place au démarrage, simplement et sans jargon.',
    because: 'créée il y a moins d’un an',
  },
]

function monthsSince(date: string, now: Date): number {
  const start = new Date(date)
  return (now.getFullYear() - start.getFullYear()) * 12 + (now.getMonth() - start.getMonth())
}

export function suggestApproachAngle(input: AngleInput): ApproachAngle {
  const now = input.now ?? new Date()

  // Partenaires (agences, cabinets) : on ne vend pas au client final, on propose du renfort
  if (input.approach === 'partner') {
    return {
      angle:
        'Proposez-vous en renfort : une structure de votre domaine sous-traite souvent quand elle a trop de travail. Présentez une compétence qui complète la sienne et vos disponibilités.',
      because: 'trouvée par une recherche de partenaires',
    }
  }

  for (const rule of SIGNAL_ANGLES) {
    if (rule.types.some((type) => input.signalTypes.includes(type))) {
      return { angle: rule.angle, because: rule.because }
    }
  }

  // Pas de signal : l'angle vient seulement du profil, il faut le dire
  if (input.foundedOn && monthsSince(input.foundedOn, now) < 12) {
    return {
      angle: 'Entreprise toute récente : parlez de ce qu’il faut mettre en place au démarrage, simplement et sans jargon.',
      because: 'créée il y a moins d’un an, aucun signal observé',
    }
  }
  if (input.sizeCategory === 'solo' || input.sizeCategory === 'tpe') {
    return {
      angle: input.hasDecisionMaker
        ? 'Le dirigeant décide souvent seul : message court et concret, qui parle de son activité, avec une seule question à la fin.'
        : 'Petite structure : cherchez d’abord le nom du dirigeant, puis un message court et concret sur son activité.',
      because: 'petite entreprise, aucun signal observé',
    }
  }
  if (input.sizeCategory === 'pme' || input.sizeCategory === 'eti' || input.sizeCategory === 'ge') {
    return {
      angle:
        'Plusieurs personnes décident : visez le responsable du service concerné et montrez un résultat obtenu pour une entreprise de taille comparable.',
      because: 'entreprise de taille moyenne ou grande, aucun signal observé',
    }
  }
  return {
    angle: 'Présentez-vous simplement et posez une question sur leurs projets du moment pour savoir s’il y a un besoin.',
    because: 'aucun signal observé',
  }
}
