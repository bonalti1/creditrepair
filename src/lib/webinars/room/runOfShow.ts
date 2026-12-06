import { BRAND } from "../../brand";

// The 60-minute class in Credalti's room, part by part (docs/WEBINAR-STEP2.md):
// what Itzel says, the slide's title, and what the studio does at each part.
// The host studio's "run of show" and every viewer's "STEP 4 OF 7" follow
// webinar_class_state.step, which is the part number below (0 = not started).
//
// Source: the setup research's 7-part outline (December 2026), rewritten to
// pass the same rules as every public word (webinars/check.ts and the claim
// guardrails; a test runs each line): no promised result, never "free", no
// pressure, no score talk, results vary, the person decides what is
// inaccurate, and Alti is always called an AI.
//
// STATUS: a DRAFT for the owner's sign-off (and the attorney's, later:
// docs/WEBINAR-PLAN.md §10). The 45-minute run of show in scripts.ts stays for
// classes outside the room.

export interface ClassPart {
  n: number;
  /** Minutes from the start, and how long. */
  at: number;
  minutes: number;
  title: { en: string; es: string };
  slide: { en: string; es: string };
  /** What the host says, in short points. */
  points: { en: string[]; es: string[] };
  /** What the team does in the studio during this part. */
  cue: { en: string; es: string };
}

const b = BRAND.name;

export const CLASS_PARTS: readonly ClassPart[] = [
  {
    n: 1,
    at: 0,
    minutes: 5,
    title: { en: "Welcome", es: "Bienvenida" },
    slide: { en: "Welcome! Let’s understand your credit report", es: "¡Bienvenidos! Vamos a entender tu reporte de crédito" },
    points: {
      en: [
        `Who I am (Itzel, ${b}) and what you’ll learn today: your rights, how to read your report, and how disputes work.`,
        "How to use the chat: Alti is our AI assistant, and a person on our team reviews its answers. Please don’t post personal numbers.",
        "This class is recorded. It is education, not legal advice. Everyone’s situation is different, and results vary.",
      ],
      es: [
        `Quién soy (Itzel, ${b}) y qué vas a aprender hoy: tus derechos, cómo leer tu reporte y cómo funcionan las disputas.`,
        "Cómo usar el chat: Alti es nuestro asistente con IA y una persona del equipo revisa sus respuestas. Por favor no compartas números personales.",
        "Esta clase se graba. Es una clase educativa, no asesoría legal. La situación de cada persona es diferente y los resultados varían.",
      ],
    },
    cue: { en: "Post the pinned welcome and the no-personal-numbers note.", es: "Publica la bienvenida fijada y el aviso de no compartir números." },
  },
  {
    n: 2,
    at: 5,
    minutes: 8,
    title: { en: "Your rights under the FCRA", es: "Tus derechos según la ley FCRA" },
    slide: { en: "Your rights: the Fair Credit Reporting Act in plain words", es: "Tus derechos: la ley FCRA en palabras sencillas" },
    points: {
      en: [
        "You have the right to see what is in your credit reports, at AnnualCreditReport.com, at no cost.",
        "You can dispute information you believe is inaccurate or incomplete, with the bureau and with the company that reported it. You can do this yourself.",
        "The bureau generally has to investigate, usually within about 30 days. Information that is inaccurate, incomplete or can’t be verified has to be corrected or removed. Accurate information can stay, and most negative items can be reported for up to 7 years.",
      ],
      es: [
        "Tienes derecho a ver lo que dicen tus reportes de crédito, en AnnualCreditReport.com, sin costo.",
        "Puedes disputar la información que creas incorrecta o incompleta, con el buró y con la compañía que la reportó. Lo puedes hacer tú mismo.",
        "El buró generalmente tiene que investigar, normalmente en unos 30 días. La información incorrecta, incompleta o que no se puede verificar se tiene que corregir o quitar. La información correcta puede quedarse, y la mayoría de los datos negativos se pueden reportar hasta por 7 años.",
      ],
    },
    cue: { en: "Watch for questions about getting the reports; Alti can answer those.", es: "Atento a preguntas sobre cómo sacar los reportes; Alti puede contestarlas." },
  },
  {
    n: 3,
    at: 13,
    minutes: 10,
    title: { en: "How to read your 3-bureau report", es: "Cómo leer tu reporte de 3 burós" },
    slide: { en: "Reading your report: Equifax, Experian and TransUnion", es: "Cómo leer tu reporte: Equifax, Experian y TransUnion" },
    points: {
      en: [
        "The main sections: personal information, accounts and payment history, collections, and inquiries. We walk through each one on a sample report with made-up data.",
        "The three bureaus don’t always show the same thing, so compare all three side by side.",
        "What to look for: names or addresses that aren’t yours, accounts you don’t recognize, wrong late-payment dates or balances, duplicates, and very old items.",
      ],
      es: [
        "Las secciones principales: información personal, cuentas e historial de pagos, cobranzas y consultas. Las vemos una por una en un reporte de ejemplo con datos inventados.",
        "Los tres burós no siempre muestran lo mismo, por eso compáralos lado a lado.",
        "Qué buscar: nombres o direcciones que no son tuyos, cuentas que no reconoces, fechas de pagos atrasados o saldos equivocados, cuentas duplicadas y datos muy viejos.",
      ],
    },
    cue: { en: "Share the sample report (made-up data only).", es: "Comparte el reporte de ejemplo (solo datos inventados)." },
  },
  {
    n: 4,
    at: 23,
    minutes: 10,
    title: { en: "How a dispute round works", es: "Cómo funciona una ronda de disputas" },
    slide: { en: "One dispute round, step by step", es: "Una ronda de disputas, paso a paso" },
    points: {
      en: [
        "Step 1, you choose: we review your report together and you pick the items you believe are inaccurate. Step 2, the letters go out, with your written permission.",
        "Step 3, the bureaus generally have about 30 days to investigate and answer. Step 4, you see the answers: an item may be verified, updated or removed.",
        "Then we review the answers with you and decide on a next round. Some items change and some don’t. Nobody can promise how a bureau will respond, and results vary.",
      ],
      es: [
        "Paso 1, tú eliges: revisamos tu reporte juntos y tú escoges lo que crees que es incorrecto. Paso 2, salen las cartas, con tu permiso por escrito.",
        "Paso 3, los burós generalmente tienen unos 30 días para investigar y contestar. Paso 4, ves las respuestas: un dato puede quedar verificado, actualizado o eliminado.",
        "Después revisamos las respuestas contigo y decidimos la siguiente ronda. Algunas cosas cambian y otras no. Nadie puede prometer cómo va a responder un buró, y los resultados varían.",
      ],
    },
    cue: { en: "Put the most-asked question about timing on air.", es: "Pon al aire la pregunta más hecha sobre los tiempos." },
  },
  {
    n: 5,
    at: 33,
    minutes: 10,
    title: { en: "Collections and common questions", es: "Cobranzas y preguntas comunes" },
    slide: { en: "Collections and your top questions", es: "Cobranzas y tus preguntas más comunes" },
    points: {
      en: [
        "Paying a collection doesn’t automatically remove it; it may show as paid. You can ask a collector to validate the debt, ideally within 30 days of their first notice.",
        "Before paying an old collection, check the dates: in some states a payment can restart the time a collector has to sue. Ask a lawyer or a legal aid office first.",
        "Quick answers: checking your own report doesn’t hurt it. Closing old cards can affect your credit. How long it takes is different for everyone, and results vary.",
      ],
      es: [
        "Pagar una cobranza no la quita automáticamente; puede aparecer como pagada. Puedes pedirle al cobrador que valide la deuda, de preferencia dentro de 30 días de su primer aviso.",
        "Antes de pagar una cobranza vieja, revisa las fechas: en algunos estados un pago puede reiniciar el tiempo que tiene un cobrador para demandar. Pregúntale primero a un abogado o a una oficina de ayuda legal.",
        "Respuestas rápidas: revisar tu propio reporte no lo afecta. Cerrar tarjetas viejas puede afectar tu crédito. El tiempo es diferente para cada persona y los resultados varían.",
      ],
    },
    cue: { en: "Line up the top 3 grouped questions for the live Q&A.", es: "Prepara las 3 preguntas agrupadas más hechas para las preguntas en vivo." },
  },
  {
    n: 6,
    at: 43,
    minutes: 10,
    title: { en: "Live Q&A", es: "Preguntas en vivo" },
    slide: { en: "Your questions, live", es: "Tus preguntas, en vivo" },
    points: {
      en: [
        "I’ll answer general questions out loud. For your personal situation, we follow up privately.",
        "Alti, our AI assistant, may suggest answers in the chat; a person on the team reviews them.",
        "A reminder: don’t share your Social Security number, account numbers or your full report in the chat.",
      ],
      es: [
        "Voy a contestar en voz alta las preguntas generales. Para tu caso personal, te contactamos en privado.",
        "Alti, nuestro asistente con IA, puede sugerir respuestas en el chat; una persona del equipo las revisa.",
        "Recuerda: no compartas tu número de Seguro Social, números de cuenta ni tu reporte completo en el chat.",
      ],
    },
    cue: { en: "Put questions on air one by one; bring a raised hand on stage if there’s time.", es: "Pon las preguntas al aire una por una; sube al escenario una mano levantada si hay tiempo." },
  },
  {
    n: 7,
    at: 53,
    minutes: 7,
    title: { en: "Next step and close", es: "Siguiente paso y cierre" },
    slide: { en: "Your next step, if you want one", es: "Tu siguiente paso, si lo quieres" },
    points: {
      en: [
        "You can do everything we covered yourself; you don’t have to pay anyone to dispute. If you’d like help, there are four options: upload your credit report privately, get a 3-bureau report through a monitoring service, ask our team to call you, or sign up in writing in the app.",
        `The monitoring service is a separate company with its own paid service, and ${b} may be paid if you sign up. Before you sign anything with us you get a written contract, and you can cancel within 3 business days.`,
        "Thank you for coming! The recording and these slides will be sent to the people who asked for them. Results vary, and we’ll be honest with you at every step.",
      ],
      es: [
        "Todo lo que vimos lo puedes hacer tú mismo; no tienes que pagarle a nadie para disputar. Si quieres ayuda, hay cuatro opciones: subir tu reporte de crédito en privado, sacar un reporte de 3 burós con un servicio de monitoreo, pedir que nuestro equipo te llame o inscribirte por escrito en la app.",
        `El servicio de monitoreo es una compañía aparte con su propio servicio de pago, y ${b} puede recibir un pago si te inscribes. Antes de firmar algo con nosotros recibes un contrato por escrito, y puedes cancelar dentro de 3 días hábiles.`,
        "¡Gracias por venir! La grabación y estas diapositivas se mandan a quienes las pidieron. Los resultados varían, y vamos a ser honestos contigo en cada paso.",
      ],
    },
    cue: { en: "Show the next-step card to every screen. End the class at 60:00.", es: "Muestra la tarjeta de siguiente paso en todas las pantallas. Termina la clase en el minuto 60." },
  },
];

/** "STEP 4 OF 7" / "PASO 4 DE 7". */
export function stepLabel(step: number, locale: "en" | "es"): string {
  return locale === "es" ? `PASO ${step} DE ${CLASS_PARTS.length}` : `STEP ${step} OF ${CLASS_PARTS.length}`;
}

export function partFor(step: number): ClassPart | null {
  return CLASS_PARTS.find((p) => p.n === step) ?? null;
}

/** Every line the host or the screens show, for the copy tests. */
export function allPartLines(locale: "en" | "es"): string[] {
  return CLASS_PARTS.flatMap((p) => [p.title[locale], p.slide[locale], ...p.points[locale]]);
}
