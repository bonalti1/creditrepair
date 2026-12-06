import { BRAND } from "../brand";

// The words of a class's registration page as drawn in mockup 1
// ("Registration page, computer"): the navy hero with Alti and the host, the
// four-part hour, the short form with its two unticked boxes, and the
// "You're in" card. The consent words themselves live in publicCopy.ts
// (WhatsApp and email) and room/door.ts (texts), with their versions.

export const PAGE_COPY = {
  en: {
    seat: "Save my seat",
    kicker: (minutes: number) => `LIVE CLASS · ${minutes} MINUTES · WITH OUR TEAM`,
    sub: `One hour with the real people behind ${BRAND.name}. How it works, what we can and can’t do, and your questions answered on camera.`,
    texasTime: "Texas time",
    languages: { en: "English", es: "Español", both: "English · Español" },
    what: "What you’ll learn",
    fine: `A class, not a promise: nobody can promise how a credit bureau responds, and results vary. ${BRAND.name} serves Texas; anyone may join to learn.`,
    ai2: "AI assistant",
    hostTag: (host: string) => `${host} · ${BRAND.name} team`,
    talk: (host: string) => [
      ["ALTI · AI ASSISTANT", `Hi! I’m Alti, ${BRAND.name}’s AI assistant. I’ll be in the chat.`],
      [`${host.toUpperCase()} · ${BRAND.name.toUpperCase()} TEAM`, `And I’m ${host}. I answer your questions live, on camera.`],
      ["ALTI · AI ASSISTANT", "Save your seat. See you there!"],
    ],
    talkAlone: ["ALTI · AI ASSISTANT", `Hi! I’m Alti, ${BRAND.name}’s AI assistant. I’ll be in the chat, and real people answer you live.`],
    nextLine: "Next line",
    learnK: "THE HOUR",
    learn: [
      { n: "01", h: "Your rights, in plain words", p: "What the credit report law lets you ask for, and how." },
      { n: "02", h: "What we can and can’t do", p: "You decide what’s inaccurate. Nobody can promise results." },
      { n: "03", h: "How a dispute round works", p: "Letters, timing, and what the bureaus must answer." },
      { n: "04", h: "Your questions, live", p: "Type them, vote them up, or raise your hand to ask on camera." },
    ],
    seatH: "Save your seat",
    first: "First name",
    phone: "Mobile number",
    email: "Email (optional)",
    state: "State",
    lang: "Language",
    q: "Your biggest question (optional)",
    qPh: "How long does a dispute take?",
    qHint: "Please no account numbers, Social Security numbers or scores.",
    doneH: (name: string) => `You’re in, ${name}.`,
    how: (via: string | null, room: boolean) =>
      via
        ? `Your link arrives by ${via}, with reminders before the class.${room ? " It opens the waiting room 30 minutes early." : ""}`
        : "You chose no messages: your link is only on this page. Bookmark it.",
    viaWhatsApp: "WhatsApp (or email)",
    viaText: "text message",
    and: " and ",
    cal: "Add to calendar",
    google: "Google Calendar",
    openRoom: "Go to the class",
    foot: `${BRAND.name} · Credit services in Texas · Alti is an AI assistant; a person answers in the live class.`,
  },
  es: {
    seat: "Aparta tu lugar",
    kicker: (minutes: number) => `CLASE EN VIVO · ${minutes} MINUTOS · CON NUESTRO EQUIPO`,
    sub: `Una hora con las personas reales detrás de ${BRAND.name}. Cómo funciona, lo que podemos y no podemos hacer, y tus preguntas respondidas en cámara.`,
    texasTime: "hora de Texas",
    languages: { en: "English", es: "Español", both: "English · Español" },
    what: "Lo que aprenderás",
    fine: `Es una clase, no una promesa: nadie puede prometer cómo responde un buró de crédito, y los resultados varían. ${BRAND.name} atiende en Texas; cualquiera puede unirse para aprender.`,
    ai2: "asistente con IA",
    hostTag: (host: string) => `${host} · equipo ${BRAND.name}`,
    talk: (host: string) => [
      ["ALTI · ASISTENTE CON IA", `¡Hola! Soy Alti, el asistente con IA de ${BRAND.name}. Estaré en el chat.`],
      [`${host.toUpperCase()} · EQUIPO ${BRAND.name.toUpperCase()}`, `Y yo soy ${host}. Contesto tus preguntas en vivo, en cámara.`],
      ["ALTI · ASISTENTE CON IA", "Aparta tu lugar. ¡Nos vemos ahí!"],
    ],
    talkAlone: ["ALTI · ASISTENTE CON IA", `¡Hola! Soy Alti, el asistente con IA de ${BRAND.name}. Estaré en el chat, y personas reales te responden en vivo.`],
    nextLine: "Siguiente frase",
    learnK: "LA HORA",
    learn: [
      { n: "01", h: "Tus derechos, en palabras sencillas", p: "Lo que la ley del reporte de crédito te permite pedir, y cómo." },
      { n: "02", h: "Lo que podemos y no podemos hacer", p: "Tú decides qué es inexacto. Nadie puede prometer resultados." },
      { n: "03", h: "Cómo funciona una ronda de cartas", p: "Las cartas, los tiempos y lo que los burós deben responder." },
      { n: "04", h: "Tus preguntas, en vivo", p: "Escríbelas, vótalas o levanta la mano para preguntar en cámara." },
    ],
    seatH: "Aparta tu lugar",
    first: "Nombre",
    phone: "Celular",
    email: "Correo (opcional)",
    state: "Estado",
    lang: "Idioma",
    q: "Tu pregunta más grande (opcional)",
    qPh: "¿Cuánto tarda una disputa?",
    qHint: "Por favor sin números de cuenta, de Seguro Social ni puntajes.",
    doneH: (name: string) => `Ya estás dentro, ${name}.`,
    how: (via: string | null, room: boolean) =>
      via
        ? `Tu enlace llega por ${via}, con recordatorios antes de la clase.${room ? " Abre la sala de espera 30 minutos antes." : ""}`
        : "Elegiste no recibir mensajes: tu enlace está solo en esta página. Guárdala en favoritos.",
    viaWhatsApp: "WhatsApp (o correo)",
    viaText: "mensaje de texto",
    and: " y ",
    cal: "Agregar al calendario",
    google: "Google Calendar",
    openRoom: "Ir a la clase",
    foot: `${BRAND.name} · Servicios de crédito en Texas · Alti es un asistente con IA; en la clase en vivo te responde una persona.`,
  },
} as const;
