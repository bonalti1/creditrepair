// The team's learning center (docs/LEARNING-CENTER.md): how Credalti answers
// a lead on WhatsApp, written from Itzel's sales manual and her two voice
// notes (2026-12-07). Each module is a short lesson, the words to use, and
// questions; a module passes only when every question has been answered
// right (a wrong one comes back at the end, with why).
//
// Only what fits Credalti's rules is here: no price before the report, no
// promise of a result, nothing private over WhatsApp, and no selling on a
// call (docs/SALES-FLOW.md: a call is for questions; the price and the signup
// happen in writing, in the app). The steps about the call, the price and
// the signup (Itzel's steps 7–12) wait for the attorney and for Itzel and
// Mario's approval: they are listed as "coming", without content.
//
// Made-up people only. The examples are invented; no client's report is here.

export type Locale = "es" | "en";
export type Text = Record<Locale, string>;

export interface Option {
  text: Text;
  right: boolean;
  /** Why it is right or wrong: shown after the answer. */
  why: Text;
}

export interface Question {
  id: string;
  prompt: Text;
  options: Option[];
}

export interface Module {
  id: string;
  n: number;
  title: Text;
  summary: Text;
  minutes: number;
  /** Where it comes from (Itzel's manual step, a voice note). */
  source: Text;
  lesson: Record<Locale, string[]>;
  /** The words to use, ready to copy. */
  sayThis: Text[];
  /** Itzel, in her own words (from her voice notes). */
  itzel?: Text;
  questions: Question[];
}

/** Modules still being written: shown locked, with what they will cover. */
export interface ComingModule {
  n: number;
  title: Text;
  summary: Text;
}

const t = (es: string, en: string): Text => ({ es, en });

export const MODULES: Module[] = [
  {
    id: "simple",
    n: 1,
    title: t("Cómo trabajamos: mantenlo simple", "How we work: keep it simple"),
    summary: t("Respuesta → conversación → reporte → análisis → explicación.", "Reply → conversation → report → analysis → explanation."),
    minutes: 5,
    source: t("Manual de ventas de Itzel: introducción y filosofía", "Itzel's sales manual: introduction and philosophy"),
    lesson: {
      es: [
        "Nuestras ventas empiezan con una conversación, no con un discurso.",
        "Cuando mandamos mensajes largos explicando todo, la gente deja de contestar. Cuando hacemos preguntas cortas, contestan y la conversación sigue.",
        "El orden: primero conseguimos una respuesta. Después una conversación. Luego el reporte. Lo analizamos, lo explicamos y presentamos el programa que le queda.",
        "Estamos para escuchar, orientar y explicar opciones. Si alguien no puede pagar, no lo presionamos: le explicamos sus opciones y decide."
      ],
      en: [
        "Our sales start with a conversation, not a pitch.",
        "When we send long messages explaining everything, people stop answering. When we ask short questions, they answer and the conversation keeps going.",
        "The order: first get a reply. Then a conversation. Then the report. We review it, explain it and present the program that fits.",
        "We are here to listen, guide and explain options. If someone can't afford it, we don't push: we explain their options and they decide."
      ]
    },
    sayThis: [],
    itzel: t(
      "«Les he mandado párrafos explicándoles todo en el primer mensaje y no me contestan.»",
      "“I've sent them paragraphs explaining everything in the first message and they don't answer.”"
    ),
    questions: [
      {
        id: "simple-1",
        prompt: t("¿Cuál es nuestra estrategia más importante con un prospecto?", "What is our most important strategy with a lead?"),
        options: [
          { text: t("Mantenerlo simple: mensajes cortos y fáciles de contestar.", "Keep it simple: short messages that are easy to answer."), right: true, why: t("Eso es. Lo corto se contesta; lo largo se queda sin respuesta.", "That's it. Short gets answered; long gets ignored.") },
          { text: t("Explicar todo el proceso en el primer mensaje.", "Explain the whole process in the first message."), right: false, why: t("Es justo lo que hace que dejen de contestar.", "That's exactly what makes people stop answering.") },
          { text: t("Mandar los precios de una vez para ahorrar tiempo.", "Send the prices right away to save time."), right: false, why: t("Sin ver su reporte no hay precio, y el precio sin contexto asusta.", "No price without seeing the report, and a price without context scares people off.") }
        ]
      },
      {
        id: "simple-2",
        prompt: t("¿En qué orden va una venta?", "What order does a sale follow?"),
        options: [
          { text: t("Precio → reporte → conversación.", "Price → report → conversation."), right: false, why: t("Al revés: el precio va al final, después del reporte.", "Backwards: the price comes last, after the report.") },
          { text: t("Respuesta → conversación → reporte → análisis → explicación.", "Reply → conversation → report → analysis → explanation."), right: true, why: t("Así es. Cada paso gana el siguiente.", "Right. Each step earns the next one.") },
          { text: t("Contrato → reporte → respuesta.", "Agreement → report → reply."), right: false, why: t("Nadie firma antes de entender su situación.", "Nobody signs before they understand their situation.") }
        ]
      },
      {
        id: "simple-3",
        prompt: t("Un prospecto dice que ahorita no puede pagar. ¿Qué haces?", "A lead says they can't pay right now. What do you do?"),
        options: [
          { text: t("Le insisto hasta que diga que sí.", "I keep pushing until they say yes."), right: false, why: t("Nunca presionamos a alguien a comprar algo que no puede pagar.", "We never push someone to buy something they can't afford.") },
          { text: t("Le explico sus opciones con calma y lo dejo decidir.", "I calmly explain their options and let them decide."), right: true, why: t("Eso es. Opciones claras, sin presión; la decisión es suya.", "That's it. Clear options, no pressure; the decision is theirs.") },
          { text: t("Le digo que la oferta se acaba hoy.", "I tell them the offer ends today."), right: false, why: t("Nada de «solo hoy»: es presión, y no lo hacemos.", "No “today only”: that's pressure, and we don't do it.") }
        ]
      },
      {
        id: "simple-4",
        prompt: t("¿Para qué estamos con cada persona?", "What are we there for, with each person?"),
        options: [
          { text: t("Para escuchar, orientar y explicar sus opciones.", "To listen, guide and explain their options."), right: true, why: t("Así es: entender su situación y darle opciones.", "Right: understand their situation and give them options.") },
          { text: t("Para cerrar la venta lo más rápido posible.", "To close the sale as fast as possible."), right: false, why: t("La venta llega cuando la persona entiende; no antes.", "The sale comes when the person understands; not before.") },
          { text: t("Para decirle qué cuentas le vamos a quitar.", "To tell them which accounts we'll take off."), right: false, why: t("No prometemos quitar nada: la información correcta y verificable puede quedarse.", "We don't promise to take anything off: accurate, verifiable information can stay.") }
        ]
      }
    ]
  },
  {
    id: "first-message",
    n: 2,
    title: t("El primer mensaje", "The first message"),
    summary: t("«¡Hola! Claro que sí, ¿cómo está su crédito?»", "“Hi! Of course, how is your credit?”"),
    minutes: 5,
    source: t("Manual de Itzel, paso 1, y su audio del 7 de diciembre", "Itzel's manual, step 1, and her voice note of December 7"),
    lesson: {
      es: [
        "La gente ve el anuncio y nos escribe por WhatsApp. Casi siempre: «¿Me puede dar más información?»",
        "Contestamos rápido y corto, con una pregunta fácil. No mandamos programas, precios ni explicaciones largas.",
        "Funciona porque se contesta en una palabra: «mal», «muy bajo», «no sé», «quiero comprar casa». Con eso ya tenemos conversación.",
        "Cuando contestan «mal», la siguiente pregunta también es corta: «¿Sabe qué es lo que está afectando sus puntajes?»"
      ],
      en: [
        "People see the ad and message us on WhatsApp. Almost always: “Can you give me more information?”",
        "We answer fast and short, with an easy question. We don't send programs, prices or long explanations.",
        "It works because it can be answered in one word: “bad”, “very low”, “I don't know”, “I want to buy a house”. Now we have a conversation.",
        "When they answer “bad”, the next question is short too: “Do you know what's affecting your scores?”"
      ]
    },
    sayThis: [
      t("¡Hola! Claro que sí, ¿cómo está su crédito?", "Hi! Of course, how is your credit?"),
      t("¿Sabe qué es lo que está afectando sus puntajes?", "Do you know what's affecting your scores?")
    ],
    itzel: t(
      "«Solamente les pongo: ¿sabes qué te está afectando tu crédito? … y ahí ya comenzamos una conversación muy corta y muy breve.»",
      "“I just write: do you know what's affecting your credit? … and that starts a very short, very brief conversation.”"
    ),
    questions: [
      {
        id: "first-1",
        prompt: t("Llega: «¿Me puede dar más información?» ¿Qué contestas?", "In comes: “Can you give me more information?” What do you answer?"),
        options: [
          { text: t("«¡Hola! Claro que sí, ¿cómo está su crédito?»", "“Hi! Of course, how is your credit?”"), right: true, why: t("Corto, amable y con una pregunta fácil de contestar.", "Short, friendly, with a question that's easy to answer.") },
          { text: t("Un mensaje con los tres programas, cómo funcionan y lo que cuestan.", "A message with the three programs, how they work and what they cost."), right: false, why: t("Demasiado para el primer mensaje, y sin reporte no hay precio.", "Too much for a first message, and no price without the report.") },
          { text: t("«Hola, ¿me manda su número de seguro social para empezar?»", "“Hi, can you send me your Social Security number to start?”"), right: false, why: t("Nunca pedimos datos privados por WhatsApp, y menos en el primer mensaje.", "We never ask for private data over WhatsApp, least of all in the first message.") }
        ]
      },
      {
        id: "first-2",
        prompt: t("¿Por qué funciona «¿cómo está su crédito?»?", "Why does “how is your credit?” work?"),
        options: [
          { text: t("Porque se contesta en una palabra y abre la conversación.", "Because it can be answered in one word and opens the conversation."), right: true, why: t("Eso es: «mal», «no sé»… y ya estamos hablando.", "That's it: “bad”, “I don't know”… and we're talking.") },
          { text: t("Porque así ya sabemos su puntaje exacto.", "Because then we know their exact score."), right: false, why: t("No: el puntaje y las cuentas los vemos en el reporte.", "No: we see the score and the accounts in the report.") },
          { text: t("Porque es más profesional que saludar.", "Because it's more professional than saying hi."), right: false, why: t("Saludamos también. Funciona por ser fácil de contestar.", "We say hi too. It works because it's easy to answer.") }
        ]
      },
      {
        id: "first-3",
        prompt: t("Contestó «mal». ¿Cuál es tu siguiente mensaje?", "They answered “bad”. What's your next message?"),
        options: [
          { text: t("«¿Sabe qué es lo que está afectando sus puntajes?»", "“Do you know what's affecting your scores?”"), right: true, why: t("Otra pregunta corta que nos lleva al reporte.", "Another short question that leads to the report.") },
          { text: t("«No se preocupe, nosotros le subimos el puntaje.»", "“Don't worry, we'll raise your score.”"), right: false, why: t("Nunca prometemos un puntaje: los burós deciden y los resultados varían.", "We never promise a score: the bureaus decide and results vary.") },
          { text: t("«El programa de 8 meses es el mejor para usted.»", "“The 8-month program is the best for you.”"), right: false, why: t("Todavía no sabemos nada de su reporte: sería adivinar.", "We don't know anything about their report yet: that's guessing.") }
        ]
      },
      {
        id: "first-4",
        prompt: t("¿Qué NO va en el primer mensaje?", "What does NOT go in the first message?"),
        options: [
          { text: t("Un saludo.", "A greeting."), right: false, why: t("El saludo sí va: «¡Hola! Claro que sí…»", "The greeting does go in: “Hi! Of course…”") },
          { text: t("Una pregunta corta.", "A short question."), right: false, why: t("La pregunta corta es justo lo que queremos.", "The short question is exactly what we want.") },
          { text: t("Precios y explicaciones largas.", "Prices and long explanations."), right: true, why: t("Eso es. Primero conversación; el precio viene después del reporte.", "That's it. Conversation first; the price comes after the report.") }
        ]
      }
    ]
  },
  {
    id: "situation",
    n: 3,
    title: t("Conocer su situación y pedir el reporte", "Learn their situation and ask for the report"),
    summary: t("Sepa o no sepa qué le afecta: las dos rutas llevan al reporte.", "Whether or not they know what's hurting them: both roads lead to the report."),
    minutes: 8,
    source: t("Manual de Itzel, pasos 2 y 3, y su audio del 7 de diciembre", "Itzel's manual, steps 2 and 3, and her voice note of December 7"),
    lesson: {
      es: [
        "Si no sabe qué le afecta: para verlo necesitamos su reporte de los 3 burós. Con él le damos un análisis gratis y le explicamos cómo podemos ayudar.",
        "Si sí sabe («tengo 3 colecciones y 2 pagos tarde»): esas cuentas pueden estar afectando, pero necesitamos ver cómo las reportan los burós, de dónde vienen y qué balances tienen. Puede haber otras que no conoce.",
        "Las dos rutas terminan igual: le pedimos que abra su reporte. Nunca damos un precio solo con lo que nos cuenta.",
        "El reporte es un monitoreo de los 3 burós con su historial: sus cuentas, sus balances y cómo se reportan."
      ],
      en: [
        "If they don't know what's hurting them: to see it we need their 3-bureau report. With it we give them a free review and explain how we can help.",
        "If they do know (“I have 3 collections and 2 late payments”): those accounts may be hurting them, but we need to see how the bureaus report them, where they come from and what balances they show. There may be others they don't know about.",
        "Both roads end the same way: we ask them to open their report. We never give a price from what they tell us alone.",
        "The report is a 3-bureau monitoring service with their history: their accounts, balances and how each one is reported."
      ]
    },
    sayThis: [
      t(
        "¡Entiendo! Para ver exactamente qué está afectando sus puntajes necesitamos revisar su reporte. Le damos el análisis gratis y le explicamos cómo podemos ayudarle.",
        "I understand! To see exactly what's affecting your scores we need to review your report. We give you the review for free and explain how we can help."
      ),
      t(
        "Entiendo. Esas cuentas pueden estar afectando sus puntajes. Para ver cómo las reportan los burós y si hay otras, necesitamos revisar su reporte. ¿Le mando el enlace?",
        "I understand. Those accounts may be affecting your scores. To see how the bureaus report them and whether there are others, we need to review your report. Shall I send you the link?"
      )
    ],
    itzel: t(
      "«Yo sé lo que tú tienes en el reporte, pero necesitamos verlo para analizarlo.»",
      "“I know what you have on your report, but we need to see it to analyze it.”"
    ),
    questions: [
      {
        id: "sit-1",
        prompt: t("«No sé qué tengo en mi crédito.» ¿Qué contestas?", "“I don't know what's on my credit.” What do you answer?"),
        options: [
          { text: t("«Para ver exactamente qué le afecta necesitamos revisar su reporte; el análisis es gratis.»", "“To see exactly what's affecting you we need to review your report; the review is free.”"), right: true, why: t("Eso es: lo llevas al reporte y le dices que la revisión es gratis.", "That's it: you lead them to the report and say the review is free.") },
          { text: t("«Seguramente son colecciones; esas las quitamos rápido.»", "“It's probably collections; we take those off fast.”"), right: false, why: t("Adivinas y prometes. Ninguna de las dos.", "You're guessing and promising. Neither.") },
          { text: t("«Entonces no le puedo ayudar.»", "“Then I can't help you.”"), right: false, why: t("Sí podemos: para eso está el reporte.", "We can: that's what the report is for.") }
        ]
      },
      {
        id: "sit-2",
        prompt: t("«Tengo tres colecciones y cinco pagos atrasados. ¿Cuánto me cobran?»", "“I have three collections and five late payments. How much do you charge?”"),
        options: [
          { text: t("«Nuestros programas empiezan en cierto precio. ¿Quiere inscribirse?»", "“Our programs start at a certain price. Do you want to sign up?”"), right: false, why: t("Nunca damos precio sin revisar el reporte: puede haber otras cuentas que no conoce.", "We never give a price without reviewing the report: there may be other accounts they don't know about.") },
          { text: t("«Entiendo. Esas cuentas pueden estar afectando sus puntajes. Para ver cómo las reportan los burós y si hay otras, necesitamos revisar su reporte. ¿Le mando el enlace?»", "“I understand. Those accounts may be affecting your scores. To see how the bureaus report them and whether there are others, we need to review your report. Shall I send you the link?”"), right: true, why: t("Reconoces lo que dijo y lo llevas al reporte: sin precio y sin promesas.", "You acknowledge what they said and lead them to the report: no price, no promises.") },
          { text: t("«No se preocupe, esas colecciones se las quitamos en 3 meses.»", "“Don't worry, we'll take those collections off in 3 months.”"), right: false, why: t("Nunca prometemos quitar nada ni damos tiempos: la información correcta y verificable puede quedarse.", "We never promise to take anything off or give timelines: accurate, verifiable information can stay.") }
        ]
      },
      {
        id: "sit-3",
        prompt: t("Si ya sabe lo que tiene, ¿por qué seguimos necesitando su reporte?", "If they already know what they have, why do we still need their report?"),
        options: [
          { text: t("Para ver cómo lo reportan los burós, de dónde viene, los balances, y si hay otras cuentas.", "To see how the bureaus report it, where it comes from, the balances, and whether there are other accounts."), right: true, why: t("Exacto. Lo que la persona sabe y lo que dice el reporte no siempre es igual.", "Exactly. What the person knows and what the report says aren't always the same.") },
          { text: t("No lo necesitamos: con lo que nos dice basta.", "We don't: what they tell us is enough."), right: false, why: t("Nunca cotizamos solo con lo que nos cuentan.", "We never quote from what they tell us alone.") },
          { text: t("Para cobrarle el reporte.", "To charge them for the report."), right: false, why: t("La revisión del reporte es gratis.", "The report review is free.") }
        ]
      },
      {
        id: "sit-4",
        prompt: t("¿Cuándo damos un precio?", "When do we give a price?"),
        options: [
          { text: t("En cuanto lo preguntan.", "As soon as they ask."), right: false, why: t("Si preguntan antes, les explicamos que primero revisamos su reporte.", "If they ask early, we explain that we review their report first.") },
          { text: t("Después de revisar su reporte.", "After reviewing their report."), right: true, why: t("Siempre. Sin reporte no hay precio.", "Always. No report, no price.") },
          { text: t("Nunca; eso lo decide el cliente.", "Never; the client decides that."), right: false, why: t("Sí lo damos, por escrito y después del reporte.", "We do give it, in writing and after the report.") }
        ]
      },
      {
        id: "sit-5",
        prompt: t("¿Qué es el reporte que le pedimos?", "What is the report we ask for?"),
        options: [
          { text: t("Un monitoreo de los 3 burós con su historial: cuentas, balances y cómo se reportan.", "A 3-bureau monitoring service with their history: accounts, balances and how each is reported."), right: true, why: t("Eso es, y por eso es la base de todo el análisis.", "That's it, and that's why the whole review is built on it.") },
          { text: t("Un préstamo pequeño para mejorar su crédito.", "A small loan to improve their credit."), right: false, why: t("No es un préstamo: es su reporte de crédito.", "It's not a loan: it's their credit report.") },
          { text: t("Una garantía de que su puntaje va a subir.", "A guarantee their score will go up."), right: false, why: t("No hay garantías de puntaje, nunca.", "There are no score guarantees, ever.") }
        ]
      }
    ]
  },
  {
    id: "report",
    n: 4,
    title: t("El reporte y Credit Repair Cloud", "The report and Credit Repair Cloud"),
    summary: t("«Envíeme LISTO», lo que nunca pedimos por WhatsApp, y el prospecto en Credit Repair Cloud.", "“Send me LISTO”, what we never ask for on WhatsApp, and the lead in Credit Repair Cloud."),
    minutes: 8,
    source: t("Manual de Itzel, pasos 3, 4 y 5", "Itzel's manual, steps 3, 4 and 5"),
    lesson: {
      es: [
        "La revisión no tiene costo. Comparte las tarifas aprobadas por escrito antes de pedir documentos. Para el monitoreo aparte confirma en el proveedor el importe y la duración de cualquier prueba, el precio y la fecha de renovación mensual, cómo cancelar y la comisión de Credalti. Si falta algún dato, no recomiendes la suscripción.",
        "Ofrece un enlace privado para subir el reporte con su autorización. Si ya tiene el reporte, puede usarlo. Pide que escriba solo «LISTO» al terminar.",
        "Nunca pedimos contraseñas. No aceptes reportes, identificaciones, números del Seguro Social ni tarjetas por WhatsApp. Si el enlace vence, ayuda a conseguir otro.",
        "Mientras se revisa el reporte, agregamos al prospecto en Credit Repair Cloud (nombre, apellido, correo, teléfono) e importamos su reporte, para no perderlo ni olvidar darle seguimiento.",
        "Credit Repair Cloud organiza al cliente y marca las cuentas negativas; el reporte completo nos da más detalle (balances y cómo se reporta cada cuenta). Más adelante, el sistema de Credalti reemplaza a Credit Repair Cloud."
      ],
      en: [
        "The review is at no cost. Share approved fees in writing before requesting documents. For separate monitoring, verify any trial price and length, monthly renewal price and date, how to cancel and Credalti’s commission with the provider. If details are missing, do not recommend subscribing.",
        "Offer a private link to upload the report with permission. They can use an existing report. Ask them to write only LISTO when done.",
        "Never ask for passwords. Keep reports, IDs, Social Security numbers and cards off WhatsApp. If the link expires, help them get a new one.",
        "While the report is reviewed, we add the lead in Credit Repair Cloud (first name, last name, email, phone) and import their report, so we don't lose them or forget to follow up.",
        "Credit Repair Cloud organizes the client and flags the negative accounts; the full report gives us more detail (balances and how each account is reported). Later, Credalti's own system replaces Credit Repair Cloud."
      ]
    },
    sayThis: [
      t(
        "Aquí tiene su enlace privado para subir el reporte. Si elige monitoreo, revise con el proveedor el precio inicial, la fecha y el precio de renovación mensual y cómo cancelar. Credalti recibe una comisión. Al terminar, escriba solo LISTO.",
        "Here’s your private link to upload your report. If you choose monitoring, check the initial price, monthly renewal date and price, and how to cancel with the provider. Credalti earns a commission. When done, reply only LISTO."
      )
    ],
    questions: [
      {
        id: "rep-1",
        prompt: t("Ya le mandaste el enlace. ¿Qué le pides?", "You've sent the link. What do you ask them?"),
        options: [
          { text: t("Que te escriba «LISTO» cuando termine de subir su reporte.", "To message you “LISTO” when they finish uploading their report."), right: true, why: t("Eso es: ellos van a su ritmo y tú sigues con otros prospectos.", "That's it: they go at their own pace and you keep working other leads.") },
          { text: t("Que te mande su usuario y contraseña por WhatsApp.", "To send you their username and password on WhatsApp."), right: false, why: t("Nunca pedimos contraseñas por WhatsApp.", "We never ask for passwords on WhatsApp.") },
          { text: t("Que se quede en la llamada contigo hasta terminar.", "To stay on the call with you until they finish."), right: false, why: t("No hace falta: que lo haga a su ritmo y te escriba LISTO.", "No need: let them do it at their pace and message you LISTO.") }
        ]
      },
      {
        id: "rep-2",
        prompt: t("¿Qué nunca pedimos por WhatsApp?", "What do we never ask for on WhatsApp?"),
        options: [
          { text: t("Su nombre.", "Their name."), right: false, why: t("El nombre sí lo pedimos.", "We do ask for their name.") },
          { text: t("Reportes, identificaciones, contraseñas, Seguro Social ni fotos de tarjetas.", "Reports, IDs, passwords, Social Security numbers or card photos."), right: true, why: t("Exacto. Los documentos van por el enlace privado. Nunca pedimos contraseñas.", "Exactly. Documents go through the private link. Never ask for passwords.") },
          { text: t("Si quiere comprar casa.", "Whether they want to buy a house."), right: false, why: t("Su meta sí la preguntamos: nos ayuda a orientarlo.", "We do ask about their goal: it helps us guide them.") }
        ]
      },
      {
        id: "rep-3",
        prompt: t("Antes de recomendar el monitoreo, ¿qué haces?", "Before recommending monitoring, what do you do?"),
        options: [
          { text: t("Nada, siempre es igual.", "Nothing, it's always the same."), right: false, why: t("Las ofertas cambian: confírmala antes de decirla.", "Offers change: confirm it before you say it.") },
          { text: t("Confirmo la prueba, el precio y la fecha de renovación, la cancelación y la comisión.", "I verify the trial, renewal price and date, cancellation and commission."), right: true, why: t("Así es: precio, días y cobros recurrentes, siempre al día.", "Right: price, days and recurring charges, always current.") },
          { text: t("Le digo que es gratis para que se anime.", "I tell them it's free so they'll go for it."), right: false, why: t("No: decimos lo que es, exacto.", "No: we say exactly what it is.") }
        ]
      },
      {
        id: "rep-4",
        prompt: t("¿Por qué agregamos al prospecto en Credit Repair Cloud de inmediato?", "Why do we add the lead in Credit Repair Cloud right away?"),
        options: [
          { text: t("Para no perder a un prospecto interesado ni olvidar el seguimiento.", "So we don't lose an interested lead or forget the follow-up."), right: true, why: t("Eso es. Todo prospecto queda registrado desde el principio.", "That's it. Every lead is on record from the start.") },
          { text: t("Para cobrarle de una vez.", "To charge them right away."), right: false, why: t("Agregarlo no es cobrarle: es no perderlo.", "Adding them isn't charging them: it's not losing them.") },
          { text: t("Porque Credit Repair Cloud le manda cartas solo.", "Because Credit Repair Cloud sends them letters on its own."), right: false, why: t("No: nos organiza al cliente; el trabajo lo revisamos nosotros.", "No: it organizes the client; we review the work ourselves.") }
        ]
      },
      {
        id: "rep-5",
        prompt: t("Credit Repair Cloud marca las cuentas negativas. ¿Para qué seguimos usando el reporte completo?", "Credit Repair Cloud flags the negative accounts. Why do we still use the full report?"),
        options: [
          { text: t("Porque da más detalle: balances y cómo se reporta cada cuenta.", "Because it has more detail: balances and how each account is reported."), right: true, why: t("Así es, y ese detalle hace la cotización más precisa.", "Right, and that detail makes the quote more accurate.") },
          { text: t("No lo usamos: Credit Repair Cloud basta.", "We don't: Credit Repair Cloud is enough."), right: false, why: t("El reporte completo trae detalles que Credit Repair Cloud no muestra.", "The full report has details Credit Repair Cloud doesn't show.") },
          { text: t("Para mandárselo al cliente sin explicar.", "To send it to the client without explaining."), right: false, why: t("Nunca mandamos nada sin explicarlo primero.", "We never send anything without explaining it first.") }
        ]
      }
    ]
  }
];

/** What comes next, once Itzel and Mario approve it and the attorney answers on calls and fees. */
export const COMING: ComingModule[] = [
  { n: 5, title: t("Leer el análisis y la cotización", "Reading the review and the quote"), summary: t("Colecciones, charge-offs, pagos tarde: contarlo simple.", "Collections, charge-offs, late payments: telling it simply.") },
  { n: 6, title: t("Explicar la cotización", "Explaining the quote"), summary: t("Antes del precio, lo que encontramos. Por escrito, en la app.", "What we found, before the price. In writing, in the app.") },
  { n: 7, title: t("«No tengo dinero», «lo hago después»", "“I don't have money”, “I'll do it later”"), summary: t("Opciones sin presión. Nunca prometer resultados.", "Options without pressure. Never promise results.") },
  { n: 8, title: t("Inscripción y bienvenida", "Signup and welcome"), summary: t("El acuerdo, los cobros según la ley, la bienvenida y el formulario.", "The agreement, charges by the law, the welcome and the form.") }
];

export const MODULE_BY_ID: ReadonlyMap<string, Module> = new Map(MODULES.map((m) => [m.id, m]));
