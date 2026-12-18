import Link from "next/link";
import Icon from "@/components/Icon";
import { AltiWaveLoop, CharacterAvatar, CharacterFigure } from "@/components/Character";
import SiteShell, { askClientCopy, askCtas } from "@/components/site/SiteShell";
import { CompareToggle, HeroPhone, HomeReadyTeaser, HowScroll, ReportQuiz, Tools } from "@/components/site/islands";
import { Reveal, StatPictogram } from "@/components/site/motion";
import { IncludedGrid, RightsCard, TrustSection } from "@/components/site/sections";
import { ArrowLink, CheckList, Container, CtaGroup, Eyebrow, FaqList, Lead, SectionTitle } from "@/components/site/ui";
import { BRAND, aiByline } from "@/lib/brand";
import { requestLocale } from "@/lib/i18n/server";
import { siteCopy } from "@/lib/site/copy";
import { diyOffered } from "@/lib/service/diyLaunchServer";
import { monitoringNote, optionPrices } from "@/lib/site/plans";
import { isDemoMode } from "@/lib/supabase/config";
import { CHAT_START, primaryCta } from "@/lib/site/cta";
import { demoCases } from "@/lib/site/demo";
import { siteMetadata } from "@/lib/site/seo";

// Home (/). The public website's front page, server-rendered in the request's
// language, with small islands for what moves (docs/WEBSITE.md, "Interactive
// pieces"): the hero phone (the example, and "Ask Alti"), the stat marks,
// the report check, the scroll story, the after-care teaser, the comparison
// toggle and the two calculators. The words are in src/lib/site/copy.ts and
// live.ts; the rules they follow are at the top of those files.
//
// Alti, the AI assistant, is the one character and the only voice; he is
// labelled AI wherever he appears beside words.

export async function generateMetadata() {
  return siteMetadata("home", (await requestLocale()).locale, undefined, await diyOffered());
}

/** The FAQ answers the home page previews, by position in the full list. */
const FAQ_PREVIEW = [0, 1, 2, 5, 9, 15];

/** The real app screens of the scroll story (public/screens/site/), one per step. */
const STORY_SCREENS = ["welcome", "case", "review", "letters", "build"] as const;

/** "1 in 5" → 5: the sourced figures are drawn as that many marks. */
const ofFigure = (figure: string) => Number(/(\d+)\s*$/.exec(figure)?.[1] ?? 0);

export default async function Home() {
  const [{ locale }, diy] = await Promise.all([requestLocale(), diyOffered()]);
  const price = (await optionPrices(locale)).full_service;
  const contact = primaryCta(locale);
  const es = locale === "es";
  const c = siteCopy(locale, diy);
  const h = c.home;
  const live = c.live;
  const cases = demoCases(locale);
  const byline = aiByline(locale);

  return (
    <SiteShell>
      <main>
        {/* ── Hero: the promise on the left, the product itself on the right ── */}
        <section className="relative overflow-hidden bg-gradient-to-b from-blue-800 to-blue-900 text-white">
          <div aria-hidden className="pointer-events-none absolute -left-32 top-24 h-[380px] w-[380px] rounded-full bg-blue-700/40 blur-3xl" />
          <div aria-hidden className="pointer-events-none absolute -right-40 bottom-0 h-[520px] w-[520px] rounded-full bg-blue-800/70 blur-3xl" />
          <Container className="relative grid gap-8 pb-10 pt-6 sm:pt-10 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-center lg:gap-14 lg:pb-14 lg:pt-12 xl:grid-cols-[minmax(0,1fr)_380px_175px] xl:gap-x-10">
            <div>
              <p className="inline-flex items-center gap-2.5 rounded-full bg-white/10 py-1.5 pl-1.5 pr-4 text-[14px] font-medium text-blue-100 ring-1 ring-inset ring-white/10">
                <CharacterAvatar character="assistant" size={30} decorative />
                {h.eyebrow}
              </p>
              <h1 className="mt-4 font-display text-[32px] font-bold leading-[1.08] tracking-tight sm:text-[48px] lg:text-[50px] xl:text-[48px]">
                {h.headline} <span data-on-navy className="block text-amber-400">{h.headlineAccent}</span>
              </h1>
              <Lead onNavy className="mt-4 max-w-xl !text-[16px] !leading-relaxed sm:!text-[19px]">
                {h.lead}
              </Lead>
              <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3">
                <Link href={CHAT_START} data-testid="review-start" className="pressable inline-flex min-h-13 w-full items-center justify-center gap-2 rounded-full bg-amber-400 px-6 text-[17px] font-semibold text-blue-950 shadow-lg hover:bg-amber-300 sm:w-auto">
                  {c.common.ctaOnline} <Icon name="chevron" size={17} />
                </Link>
                {contact.external ? (
                  <a href={contact.href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 font-semibold text-white underline underline-offset-4">
                    <Icon name="chat" size={18} /> {es ? "Hablar con el equipo por WhatsApp" : "Talk to the team on WhatsApp"}
                  </a>
                ) : (
                  <a href="#demo" className="inline-flex min-h-11 items-center gap-2 font-semibold text-white underline underline-offset-4">
                    {es ? "Ver un ejemplo" : "See a sample review"}
                  </a>
                )}
              </div>
              <div className="mt-3 max-w-lg border-t border-white/20 pt-4 text-[14px] leading-relaxed text-blue-100" data-testid="review-cost">
                <Link className="font-semibold text-white underline underline-offset-4" href="/precios">
                  {price ? `${BRAND.name} Complete · ${price.headline}` : es ? "Precio pendiente · pide una cotización por escrito" : "Price pending · ask for a written quote"}
                </Link>
                <p className="mt-1">{monitoringNote(locale)}</p>
                <p className="mt-1">{es ? `Tienes 3 días hábiles después de firmar para cancelar con ${BRAND.name} sin costo. Cancela el monitoreo por separado.` : `You have 3 business days after signing to cancel with ${BRAND.name} at no cost. Cancel monitoring separately.`}</p>
                {isDemoMode() && <p className="mt-3 font-semibold text-amber-200">{es ? "Demostración · usa solo datos ficticios." : "Demo · use sample information only."}</p>}
              </div>
            </div>

            <div aria-labelledby="demo" className="relative">
              <div className="mx-auto max-w-[360px] text-center">
                <h2 id="demo" className="scroll-mt-24 font-display text-[22px] font-semibold leading-snug text-white">
                  {h.demo.title}
                </h2>
                <p className="mt-2 text-[15px] leading-relaxed text-blue-100">{h.demo.lead}</p>
              </div>
              <div className="relative mt-4">
                <HeroPhone
                  demo={h.demo}
                  cases={cases}
                  byline={byline}
                  tabs={{ example: live.hero.tabExample, ask: live.hero.tabAsk, label: live.hero.tabsLabel }}
                  ask={askClientCopy(locale)}
                  ctas={askCtas(locale)}
                  locale={locale}
                />
              </div>
              <p className="mx-auto mt-5 max-w-[360px] text-center text-[13px] leading-relaxed text-blue-200">{h.demo.note}</p>
            </div>

            {/* Wide screens: floating product facts (facts, never reviews), and Alti with his AI label. */}
            <div className="hidden self-stretch xl:flex xl:flex-col xl:items-center xl:justify-between">
              <ul aria-hidden className="mt-16 w-full space-y-4">
                {live.hero.facts.map((fact, i) => (
                  <li
                    key={fact}
                    className={`float-y flex w-[195px] items-center gap-2.5 rounded-2xl bg-white px-3.5 py-3 text-[13.5px] font-semibold leading-snug text-blue-900 shadow-[0_18px_40px_-18px_rgba(0,0,0,0.55)] ${
                      ["-ml-12", "ml-2", "-ml-8", "ml-0"][i] ?? ""
                    }`}
                    style={{ animationDelay: `${i * 1.3}s` }}
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
                      <Icon name={(["mail", "calc", "clock", "globe"] as const)[i] ?? "check"} size={15} />
                    </span>
                    {fact}
                  </li>
                ))}
              </ul>
              <figure className="flex flex-col items-center">
                <AltiWaveLoop height={245} priority />
                <figcaption data-on-navy className="mt-3 whitespace-nowrap rounded-full bg-white/10 px-3 py-1 text-[13px] font-semibold text-amber-300">
                  {byline}
                </figcaption>
              </figure>
            </div>
          </Container>
          <div aria-hidden className="h-1.5 bg-amber-400" />
        </section>

        <section className="bg-white py-10 sm:py-14" aria-labelledby="review-steps">
          <Container>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <SectionTitle id="review-steps">{h.how.title}</SectionTitle>
              <ArrowLink href="/como-funciona">{h.how.cta}</ArrowLink>
            </div>
            <ol className="mt-7 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {h.how.steps.map((step, i) => (
                <li key={step.title} className="flex items-start gap-3 lg:block">
                  <span data-on-navy className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-blue-900 font-display font-semibold text-amber-300">{i + 1}</span>
                  <div className="lg:mt-4">
                    <h3 className="text-[18px] font-semibold text-blue-900">{step.title}</h3>
                    <p className="mt-1 text-[15px] leading-relaxed text-slate-600">{step.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </Container>
        </section>
        <section className="py-8 sm:py-12" aria-labelledby="explore">
          <Container>
            <SectionTitle id="explore">{es ? "Explora a tu ritmo" : "Explore at your own pace"}</SectionTitle>
            <div className="mt-6 divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white">
              <details className="group" id="explore-how">
                <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 font-semibold text-blue-900 hover:bg-blue-50 sm:px-7">
                  {es ? "Recorrido de la app" : "Walk through the app"} <Icon name="chevron" size={18} className="shrink-0 rotate-90 group-open:rotate-[270deg]" />
                </summary>
                <section aria-labelledby="how" className="pb-8 pt-5">
                  <Container>
                    <Reveal className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                      <div className="max-w-2xl">
                        <SectionTitle id="how">{h.how.title}</SectionTitle>
                        <Lead className="mt-4">{h.how.lead}</Lead>
                      </div>
                      <ArrowLink href="/como-funciona">{h.how.cta}</ArrowLink>
                    </Reveal>
                    <div className="mt-10">
                      <HowScroll stages={c.how.stages} screens={STORY_SCREENS} locale={locale} />
                    </div>
                    <p className="mt-6 text-center text-[13px] text-slate-500">{c.how.screensNote}</p>
                  </Container>
                </section>
              </details>
              <details className="group" id="explore-why">
                <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 font-semibold text-blue-900 hover:bg-blue-50 sm:px-7">
                  {h.why.title} <Icon name="chevron" size={18} className="shrink-0 rotate-90 group-open:rotate-[270deg]" />
                </summary>
                <section aria-labelledby="why" className="border-y border-slate-200 bg-white pb-8 pt-5">
                  <Container>
                    <Reveal className="max-w-2xl">
                      <SectionTitle id="why">{h.why.title}</SectionTitle>
                      <Lead className="mt-4">{h.why.lead}</Lead>
                    </Reveal>
                    <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                      {h.why.stats.map((s, i) => (
                        <Reveal as="li" key={s.figure} delay={i * 80} className="flex flex-col rounded-3xl bg-slate-50 p-6 ring-1 ring-slate-200 transition-transform hover:-translate-y-1">
                          <p className="font-display text-[34px] font-bold leading-none text-blue-900">{s.figure}</p>
                          {i < 2 && ofFigure(s.figure) > 1 && <StatPictogram of={ofFigure(s.figure)} label={live.stats.of(ofFigure(s.figure))} />}
                          <p className="mt-3 flex-1 text-[15px] leading-relaxed text-slate-700">{s.text}</p>
                          <a href={s.source.url} rel="noopener" target="_blank" className="mt-4 inline-flex items-center gap-1 text-[13px] font-semibold text-blue-700 underline underline-offset-2">
                            {c.common.sourcesTitle}: {s.source.label}
                          </a>
                        </Reveal>
                      ))}
                    </ul>
                    <p className="mt-8 flex items-start gap-2.5 text-[16px] text-slate-700">
                      <Icon name="search" size={20} className="mt-0.5 shrink-0 text-blue-700" />
                      <span>
                        {h.why.close.replace("AnnualCreditReport.com.", "")}
                        <a href="https://www.annualcreditreport.com" rel="noopener" target="_blank" className="font-semibold text-blue-700 underline underline-offset-2">
                          AnnualCreditReport.com
                        </a>
                        .
                      </span>
                    </p>
                  </Container>
                </section>
              </details>
              <details className="group" id="explore-after">
                <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 font-semibold text-blue-900 hover:bg-blue-50 sm:px-7">
                  {live.after.title} <Icon name="chevron" size={18} className="shrink-0 rotate-90 group-open:rotate-[270deg]" />
                </summary>
                <section aria-labelledby="after" className="pb-8 pt-5">
                  <Container className="grid gap-10 lg:grid-cols-[1fr_1.05fr] lg:items-start">
                    <Reveal>
                      <Eyebrow>{live.after.eyebrow}</Eyebrow>
                      <SectionTitle id="after" className="mt-2">
                        {live.after.title}
                      </SectionTitle>
                      <Lead className="mt-4">{live.after.lead}</Lead>
                      <ul className="mt-8 space-y-3">
                        {live.after.cards.map((card, i) => (
                          <li key={card.title} className="card flex gap-4 p-5 transition-transform hover:-translate-y-0.5">
                            <span data-on-navy className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-blue-900 text-amber-400">
                              <Icon name={(["chart", "home", "doc"] as const)[i] ?? "check"} size={22} />
                            </span>
                            <span>
                              <span className="block text-[17px] font-semibold text-blue-900">{card.title}</span>
                              <span className="mt-1 block text-[15px] leading-relaxed text-slate-600">{card.body}</span>
                            </span>
                          </li>
                        ))}
                      </ul>
                      <p className="mt-4 text-[13px] leading-relaxed text-slate-500">{live.after.note}</p>
                    </Reveal>
                    <Reveal delay={120}>
                      <HomeReadyTeaser locale={locale} startHref={CHAT_START} />
                    </Reveal>
                  </Container>
                </section>
              </details>
              <details className="group" id="explore-compare">
                <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 font-semibold text-blue-900 hover:bg-blue-50 sm:px-7">
                  {h.compare.title} <Icon name="chevron" size={18} className="shrink-0 rotate-90 group-open:rotate-[270deg]" />
                </summary>
                <section aria-labelledby="compare" className="border-y border-slate-200 bg-white pb-8 pt-5">
                  <Container>
                    <Reveal className="max-w-2xl">
                      <SectionTitle id="compare">{h.compare.title}</SectionTitle>
                      <Lead className="mt-4">{h.compare.lead}</Lead>
                    </Reveal>
                    <div className="mt-10">
                      <CompareToggle locale={locale} rows={h.compare.rows} note={h.compare.note} />
                    </div>
                  </Container>
                </section>
              </details>
              <details className="group" id="explore-quiz">
                <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 font-semibold text-blue-900 hover:bg-blue-50 sm:px-7">
                  {live.quiz.title} <Icon name="chevron" size={18} className="shrink-0 rotate-90 group-open:rotate-[270deg]" />
                </summary>
                <section aria-labelledby="quiz" className="bg-blue-50/70 pb-8 pt-5">
                  <Container>
                    <Reveal className="max-w-2xl">
                      <Eyebrow>{live.quiz.eyebrow}</Eyebrow>
                      <SectionTitle id="quiz" className="mt-2">
                        {live.quiz.title}
                      </SectionTitle>
                      <Lead className="mt-4">{live.quiz.lead}</Lead>
                    </Reveal>
                    <div className="mt-10">
                      <ReportQuiz locale={locale} startHref={CHAT_START} />
                    </div>
                  </Container>
                </section>
              </details>
              <details className="group" id="explore-tools">
                <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 font-semibold text-blue-900 hover:bg-blue-50 sm:px-7">
                  {live.tools.title} <Icon name="chevron" size={18} className="shrink-0 rotate-90 group-open:rotate-[270deg]" />
                </summary>
                <section aria-labelledby="tools" className="pb-8 pt-5">
                  <Container className="grid gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:items-start">
                    <Reveal>
                      <Eyebrow>{live.tools.eyebrow}</Eyebrow>
                      <SectionTitle id="tools" className="mt-2">
                        {live.tools.title}
                      </SectionTitle>
                      <Lead className="mt-4">{live.tools.lead}</Lead>
                    </Reveal>
                    <Tools locale={locale} />
                  </Container>
                </section>
              </details>
              <details className="group" id="explore-included">
                <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 font-semibold text-blue-900 hover:bg-blue-50 sm:px-7">
                  {h.included.title} <Icon name="chevron" size={18} className="shrink-0 rotate-90 group-open:rotate-[270deg]" />
                </summary>
                <section aria-labelledby="included" className="bg-blue-50/70 pb-8 pt-5">
                  <Container>
                    <Reveal className="max-w-2xl">
                      <SectionTitle id="included">{h.included.title}</SectionTitle>
                      <Lead className="mt-4">{h.included.lead}</Lead>
                    </Reveal>
                    <Reveal className="mt-10">
                      <IncludedGrid locale={locale} />
                    </Reveal>
                  </Container>
                </section>
              </details>
            </div>
          </Container>
        </section>

        {/* ── Pricing teaser and rights ────────────────────────────────── */}
        <section aria-labelledby="pricing" className="pb-10 sm:pb-14">
          <Container className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
            <Reveal className="relative overflow-hidden rounded-3xl bg-blue-900 p-7 text-white sm:p-10">
              <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-blue-800" />
              <div className="relative">
                <span data-on-navy className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/10 text-amber-400">
                  <Icon name="calc" size={22} />
                </span>
                <h2 id="pricing" className="mt-4 font-display text-[28px] font-bold leading-tight sm:text-[34px]">
                  {h.pricing.title}
                </h2>
                <p className="mt-3 max-w-xl text-[17px] leading-relaxed text-blue-100">{h.pricing.lead}</p>
                <CheckList items={h.pricing.points} onNavy className="mt-6" />
                <div className="mt-8">
                  <ArrowLink href="/precios" onNavy>
                    {h.pricing.cta}
                  </ArrowLink>
                </div>
              </div>
            </Reveal>
            <Reveal delay={100}>
              <RightsCard locale={locale} />
            </Reveal>
          </Container>
        </section>

        {/* ── Trust: real reviews only, else how we earn it ───────────── */}
        <div className="border-t border-slate-200 bg-white">
          <TrustSection locale={locale} diy={diy} />
        </div>

        {/* ── Partners ─────────────────────────────────────────────────── */}
        <section aria-labelledby="partners" className="py-10 sm:py-14">
          <Container>
            <Reveal className="card flex flex-col gap-6 p-7 sm:p-10 md:flex-row md:items-center md:justify-between">
              <div className="flex gap-5">
                <span className="hidden h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-blue-50 text-blue-700 sm:flex">
                  <Icon name="team" size={28} />
                </span>
                <div className="max-w-2xl">
                  <h2 id="partners" className="font-display text-[24px] font-bold leading-tight text-blue-900 sm:text-[28px]">
                    {h.partners.title}
                  </h2>
                  <p className="mt-2 text-[16px] leading-relaxed text-slate-600">{h.partners.lead}</p>
                </div>
              </div>
              <div className="shrink-0">
                <ArrowLink href="/socios">{h.partners.cta}</ArrowLink>
              </div>
            </Reveal>
          </Container>
        </section>

        {/* ── FAQ preview ──────────────────────────────────────────────── */}
        <section aria-labelledby="faq" className="pb-10 sm:pb-14">
          <Container className="grid gap-8 lg:grid-cols-[1fr_1.6fr]">
            <Reveal>
              <SectionTitle id="faq">{h.faq.title}</SectionTitle>
              <div className="mt-6">
                <ArrowLink href="/preguntas">{h.faq.cta}</ArrowLink>
              </div>
            </Reveal>
            <FaqList items={FAQ_PREVIEW.map((i) => c.faq.items[i]!)} />
          </Container>
        </section>

        {/* ── Final call ───────────────────────────────────────────────── */}
        <section aria-labelledby="final" className="relative overflow-hidden bg-blue-900 py-10 text-white sm:py-14">
          <Container className="relative text-center">
            <div className="flex flex-col items-center">
              <CharacterFigure character="assistant" pose="envelope" height={200} decorative />
              <p data-on-navy className="mt-3 text-[13px] font-semibold text-amber-300">
                {BRAND.assistant} · {BRAND.aiLabel[locale]}
              </p>
            </div>
            <SectionTitle id="final" onNavy className="mx-auto mt-6 max-w-2xl">
              {h.final.title}
            </SectionTitle>
            <Lead onNavy className="mx-auto mt-4 max-w-xl">
              {h.final.lead}
            </Lead>
            <div className="mx-auto mt-8 max-w-2xl">
              <CtaGroup locale={locale} diy={diy} secondary={false} align="center" />
            </div>
          </Container>
        </section>
      </main>
    </SiteShell>
  );
}
