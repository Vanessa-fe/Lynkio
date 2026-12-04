// Données placées dans un prompt (étape O0 du plan MCP).
// Un texte écrit via le MCP ou lu sur le web (nom, fonction, notes, post LinkedIn…) peut contenir de quoi imiter
// la structure du prompt : une balise fermante (`</donnees_filonea>`) qui ferait sortir la suite du bloc de
// données, ou une ligne `## …` qui imiterait une section de consignes. On neutralise ces délimiteurs au lieu de
// refuser le texte : l'IA lit toujours la donnée, mais ne peut plus la prendre pour la structure du prompt.
// Compromis : un vrai `<` ou `>` devient `‹` ou `›` dans ce que lit l'IA (sans effet sur le sens).

/**
 * Texte de plusieurs lignes : balises et titres Markdown neutralisés, retours à la ligne gardés
 */
export function promptData(value: string | null | undefined): string {
  if (!value) return ''
  return value
    .replace(/</g, '‹')
    .replace(/>/g, '›')
    // Seul un dièse en début de ligne fait un titre ; « C# » ou « note #2 » restent tels quels
    .replace(/^([ \t]*)(#+)/gm, (_match, indent: string, hashes: string) => indent + '＃'.repeat(hashes.length))
}

/**
 * Champ d'une ligne (nom, fonction, ville…) : comme promptData, et sans retour à la ligne, pour qu'il ne puisse
 * pas commencer une fausse ligne ou section
 */
export function promptLine(value: string | null | undefined): string {
  return promptData(value).replace(/\s+/g, ' ').trim()
}
