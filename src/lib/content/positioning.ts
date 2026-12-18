// Explaining the right to dispute independently is different from selling
// a self-service plan. Credalti Complete handles preparation and mailing.
export function selfServiceOffer(text: string): boolean {
  const words = text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[-_–—]+/g, " ").replace(/\s+/g, " ");
  return /\b(d\.?\s*i\.?\s*y|do it yourself|self serv(?:e|ice)|hazlo tu mism[oa]|autoservicio|autogestion)\b/i.test(words)
    || /\b(?:you (?:can |will |must )?|you['’]ll )(?:print|mail|send|prepare|write|download)(?: and (?:print|mail|send))? (?:your |the |your own )?(?:dispute )?letters?\b/i.test(words)
    || /\b(?:imprimes|envias|mandas|preparas|escribes|descargas)(?: y (?:envias|mandas))? (?:tus |las |tus propias )?cartas?\b/i.test(words)
    || /(?:^|[.!?¡¿]\s*)(?:(?:print|mail|send|download)(?: and (?:mail|send))? your (?:dispute )?letters?|(?:imprime|envia|manda|descarga)(?: y (?:envia|manda))? tus cartas?)\b/i.test(words);
}

/** Marketing prompts must be fictional. Stop common identifiers before any model call. */
export function hasPrivateDetails(text: string): boolean {
  return /\b\d{3}[- ]?\d{2}[- ]?\d{4}\b|\b\d{9,}\b|(?:\+?1[-. ]?)?\(?\d{3}\)?[-. ]?\d{3}[-. ]?\d{4}\b|\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/i.test(text);
}
