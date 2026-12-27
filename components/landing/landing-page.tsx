"use client"

import { Suspense, useEffect, useRef, useState, useSyncExternalStore } from "react"
import Image from "next/image"
import Link from "next/link"
import { ArrowDown, ArrowRight, Check, Menu, Pause, Play, RotateCcw, Sparkles, X } from "lucide-react"

import { AuthModalLauncher } from "@/components/auth/auth-modal-launcher"
import { LanguageToggle } from "@/components/layout/language-toggle"
import { useLocale } from "@/components/providers/locale-provider"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import styles from "./landing-page.module.css"

const media = "/landing/cinema"
const motionQuery = "(prefers-reduced-motion: reduce)"

function subscribeMotion(update: () => void) {
  const query = window.matchMedia(motionQuery)
  query.addEventListener("change", update)
  return () => query.removeEventListener("change", update)
}

function allowMotion() {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
  return !window.matchMedia(motionQuery).matches && !connection?.saveData
}

function useMotionAllowed() {
  return useSyncExternalStore(subscribeMotion, allowMotion, () => false)
}

function useInView<T extends HTMLElement>(threshold = 0) {
  const ref = useRef<T>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const node = ref.current
    if (!node || !window.IntersectionObserver) return
    const observer = new IntersectionObserver(([entry]) => {
      setVisible(entry.isIntersecting && entry.intersectionRatio >= threshold)
    }, { threshold })
    observer.observe(node)
    return () => observer.disconnect()
  }, [threshold])
  return [ref, visible] as const
}

export function LandingPage() {
  const { locale, messages } = useLocale()
  const c = messages.landing
  return (
    <div lang={locale} className={styles.shell}>
      <a href="#main-content" className={styles.skipLink}>{c.skipContent}</a>
      <TopBar />
      <main id="main-content">
        <Hero />
        <FeaturesSection />
        <AISection />
        <TrainerSection />
        <ComparisonSection />
        <section className={styles.finalPanel}>
          <Image src={`${media}/finish.webp`} fill alt="" unoptimized />
          <div>
            <h2 className={styles.sectionTitle}>{c.finalHeading}<br /><span>{c.finalMuted}</span></h2>
            <p>{c.finalCopy}</p>
            <RegisterLink />
          </div>
        </section>
      </main>
      <footer className={styles.footer}>
        <p>{c.footerLine}</p>
        <div className={styles.footerLinks}>
          <Link href={`/install?lang=${locale}`}>{c.install}</Link>
          <Link href={`/privacy-policy?lang=${locale}`}>{c.privacy}</Link>
          <Link href={`/terms-of-service?lang=${locale}`}>{c.terms}</Link>
          <Link href="#features">{c.navFeatures}</Link>
          <Link href={`/?lang=${locale}&auth=login`} scroll={false}>{c.signIn}<ArrowRight size={14} /></Link>
        </div>
      </footer>
      <Suspense fallback={null}><AuthModalLauncher /></Suspense>
    </div>
  )
}

function RegisterLink() {
  const { locale, messages } = useLocale()
  return (
    <Button asChild size="lg" className={styles.ctaPrimary}>
      <Link href={`/?lang=${locale}&auth=register`} scroll={false}>
        {messages.landing.primaryCta}<ArrowRight className="size-5" />
      </Link>
    </Button>
  )
}

function TopBar() {
  const { locale, messages } = useLocale()
  const c = messages.landing
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const firstLink = useRef<HTMLAnchorElement>(null)
  useEffect(() => {
    if (open) firstLink.current?.focus()
  }, [open])
  const links = [
    ["#features", c.navFeatures], ["#ai", c.navAI],
    ["#trainers", c.navTrainers], ["#compare", c.navCompare],
  ]
  return (
    <header className={styles.header} data-open={open} onKeyDown={(event) => {
      if (open && event.key === "Escape") {
        setOpen(false)
        trigger.current?.focus()
      }
    }} onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
    }}>
      <Link href={`/?lang=${locale}`} className={styles.brand} onClick={() => setOpen(false)}>
        <Image src={`${media}/yb.webp`} width={48} height={35} unoptimized alt="" />
        YeahBuddy
      </Link>
      <nav id="landing-navigation" aria-label={c.navigation} className={styles.nav}>
        {links.map(([href, label], index) => (
          <a ref={index === 0 ? firstLink : undefined} key={href} href={href} onClick={() => setOpen(false)}>{label}</a>
        ))}
      </nav>
      <div className={styles.headerActions}>
        <LanguageToggle variant="select" syncLanguageQuery className={styles.language} />
        <Link href={`/?lang=${locale}&auth=login`} scroll={false} className={styles.signIn}
          onClick={() => setOpen(false)}>{c.signIn}</Link>
        <Button ref={trigger} size="icon" variant="ghost" className="lg:hidden"
          aria-expanded={open} aria-controls="landing-navigation" aria-label={open ? c.closeMenu : c.openMenu}
          onClick={() => setOpen(!open)}>
          {open ? <X className="size-6" /> : <Menu className="size-6" />}
        </Button>
      </div>
    </header>
  )
}

function Hero() {
  const { locale, messages } = useLocale()
  const c = messages.landing
  const [ref, visible] = useInView<HTMLElement>()
  const video = useRef<HTMLVideoElement>(null)
  const motion = useMotionAllowed()
  const [paused, setPaused] = useState(false)
  const [filmOpen, setFilmOpen] = useState(false)
  const [failed, setFailed] = useState(false)
  const play = motion && !paused && !filmOpen && visible
  useEffect(() => {
    const element = video.current
    if (!element) return
    if (!play) {
      element.pause()
      return
    }
    element.play().catch((error) => {
      if (error.name === "NotAllowedError") setPaused(true)
    })
  }, [play])

  return (
    <section className={styles.hero} ref={ref} data-playing={play}>
      <div className={styles.backdrop} aria-hidden="true">
        <Image src={`${media}/gym.webp`} fill unoptimized preload alt="" />
        {motion && !failed && (
          <video ref={video} src={`${media}/gym.mp4`} muted loop playsInline preload="none"
            poster={`${media}/gym.webp`} onError={() => setFailed(true)} />
        )}
      </div>
      <div className={styles.intro}>
        <h1>{c.heroTitle}<br /><span>{c.heroMutedTitle}</span></h1>
        <p>{c.heroCopy}</p>
        <div className={styles.actions}>
          <RegisterLink />
          <Dialog open={filmOpen} onOpenChange={setFilmOpen}>
            <DialogTrigger asChild>
              <Button size="lg" variant="outline" className={styles.watch}>
                <Play fill="currentColor" />{c.watchFilm}<span>0:35</span>
              </Button>
            </DialogTrigger>
            <DialogContent className={styles.player} aria-describedby={undefined}>
              <DialogTitle className="sr-only">{c.watchFilm} · YeahBuddy</DialogTitle>
              <video controls playsInline autoPlay poster={`${media}/film.webp`} aria-label={c.watchFilm}>
                <source src={`${media}/film-small.mp4`} type="video/mp4" media="(max-width: 800px)" />
                <source src={`${media}/film.mp4`} type="video/mp4" />
                <track kind="captions" src={`${media}/vi.vtt`} srcLang="vi" label="Tiếng Việt" />
                <track kind="subtitles" src={`${media}/en.vtt`} srcLang="en" label="English" default={locale === "en"} />
              </video>
            </DialogContent>
          </Dialog>
        </div>
      </div>
      <div className={styles.heroDevice}>
        <div className={styles.phone}>
          <Image src={`${media}/today.webp`} width={640} height={1326} alt={c.todaySession} unoptimized preload />
        </div>
      </div>
      <div className={styles.heroFoot}>
        <a href="#features"><ArrowDown size={17} />{c.explore}</a>
        {motion && !failed && (
          <Button size="icon" variant="outline" className={styles.playToggle}
            aria-label={paused ? c.playMotion : c.pauseMotion} onClick={() => setPaused(!paused)}>
            {paused ? <Play fill="currentColor" /> : <Pause fill="currentColor" />}
          </Button>
        )}
      </div>
    </section>
  )
}

function FeaturesSection() {
  const { messages } = useLocale()
  const c = messages.landing
  const chapters = [
    { id: "workout", photo: "lift", label: c.workouts, title: c.featureLogTitle, body: c.featureLogCopy },
    { id: "nutrition", photo: "food", label: c.nutrition, title: c.featureNutritionTitle, body: c.featureNutritionCopy },
    { id: "progress", photo: "focus", label: c.progress, title: c.featureChartsTitle, body: c.featureChartsCopy },
    { id: "coach", photo: "trainer", label: c.coachTab, title: c.featureCoachTitle, body: c.featureCoachCopy },
  ]
  const [active, setActive] = useState(0)
  const [ref, visible] = useInView<HTMLDivElement>(0.65)
  const motion = useMotionAllowed()
  const rows = useRef<HTMLDivElement>(null)
  const preview = useRef<HTMLVideoElement>(null)
  const current = chapters[active]

  // Follow the chapter passing the reading line alongside the sticky screen.
  useEffect(() => {
    if (!visible || !rows.current) return
    const list = rows.current
    const update = () => {
      const { top, height } = list.getBoundingClientRect()
      const line = window.innerHeight * (window.innerWidth < 768 ? 0.74 : 0.5)
      const count = list.childElementCount
      setActive(Math.max(0, Math.min(count - 1, Math.floor((line - top) / height * count))))
    }
    update()
    window.addEventListener("scroll", update, { passive: true })
    window.addEventListener("resize", update)
    return () => {
      window.removeEventListener("scroll", update)
      window.removeEventListener("resize", update)
    }
  }, [visible])

  return (
    <section id="features" className={styles.features} aria-labelledby="features-title">
      <div id="why" className={styles.featureIntro}>
        <p className={styles.eyebrow}>{c.navFeatures}</p>
        <h2 id="features-title" className={styles.sectionTitle}>
          {c.featuresTitle}<br /><span>{c.featuresMutedTitle}</span>
        </h2>
      </div>
      <div id="demo" className={styles.showcase}>
        <div className={styles.stage} ref={ref}>
          <Image key={current.photo} className={styles.scene} src={`${media}/${current.photo}.webp`}
            width={1440} height={810} unoptimized alt="" />
          <div className={styles.phone}>
            <Image src={`${media}/${current.id}.webp`} width={640} height={1326} unoptimized alt={current.title} />
            {visible && motion && (
              <video ref={preview} key={current.id} src={`${media}/${current.id}.mp4`} autoPlay muted playsInline
                poster={`${media}/${current.id}.webp`} aria-hidden="true" />
            )}
          </div>
          <span className={styles.sample}>{c.sampleData}</span>
          {visible && motion && (
            <Button className={styles.replay} variant="outline" size="icon" aria-label={c.replay}
              onClick={() => {
                if (preview.current) {
                  preview.current.currentTime = 0
                  void preview.current.play().catch(() => {
                    // Keep the captured still if the browser cannot play the demo.
                    if (preview.current?.error) preview.current.hidden = true
                  })
                }
              }}><RotateCcw /></Button>
          )}
        </div>
        <div className={styles.chapters} ref={rows}>
          {chapters.map(({ id, label, title, body }, index) => (
            <article key={id} id={id} data-active={active === index}>
              <p className={styles.eyebrow}>0{index + 1} / {label}</p>
              <h3>{title}</h3>
              <p>{body}</p>
              {id === "workout" && <p>{c.featureTimerCopy}</p>}
              {id === "progress" && <p>{c.featureHistoryCopy}</p>}
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}

function AISection() {
  const { messages } = useLocale()
  const c = messages.landing
  return (
    <section id="ai" className={styles.ai}>
      <div>
        <p className={styles.eyebrow}>{c.navAI}</p>
        <h2 className={styles.sectionTitle}>{c.aiTitle}<br /><span>{c.aiMutedTitle}</span></h2>
        <p>{c.aiAgentCopy}</p>
      </div>
      <figure className={styles.chat}>
        <figcaption><Sparkles size={18} />YB Coach <span>{c.sampleData}</span></figcaption>
        <p>{c.aiQuestion}</p>
        <blockquote>{c.aiAnswer}</blockquote>
      </figure>
    </section>
  )
}

function TrainerSection() {
  const { locale, messages } = useLocale()
  const c = messages.landing
  return (
    <section id="trainers" className={styles.trainers}>
      <Image src={`${media}/trainer.webp`} fill unoptimized alt="" />
      <div>
        <p className={styles.eyebrow}>{c.trainerEyebrow}</p>
        <h2 className={styles.sectionTitle}>{c.trainerTitle}<br /><span>{c.trainerMuted}</span></h2>
        <ul>
          {[c.coachBenefitPlan, c.coachBenefitProgress, c.coachBenefitOverview].map((item) => (
            <li key={item}><Check size={18} />{item}</li>
          ))}
        </ul>
        <Button asChild size="lg" className={styles.ctaPrimary}>
          <Link href={`/coach-signup?lang=${locale}`}>{c.coachSignupCta}<ArrowRight /></Link>
        </Button>
      </div>
    </section>
  )
}

const comparisonSources = {
  hevy: { name: "Hevy", href: "https://www.hevyapp.com/features/" },
  fitbod: { name: "Fitbod", href: "https://fitbod.me/faqs/" },
  trainerize: { name: "ABC Trainerize", href: "https://help.trainerize.com/hc/en-us/articles/208688876-What-is-ABC-Trainerize-A-Getting-Started-Overview" },
} as const

function ComparisonSection() {
  const { messages } = useLocale()
  const copy = messages.landing.comparison
  const products = [
    { name: "YeahBuddy", body: copy.yeahbuddy },
    ...Object.entries(comparisonSources).map(([key, source]) => ({
      ...source, body: copy[key as keyof typeof comparisonSources],
    })),
  ]
  return (
    <section id="compare" className={styles.comparison} aria-labelledby="compare-title">
      <div className={styles.sectionIntro}>
        <p className={styles.eyebrow}>{copy.label}</p>
        <h2 id="compare-title" className={styles.sectionTitle}>{copy.title}</h2>
        <p className={styles.introSmall}>{copy.intro}</p>
      </div>
      <dl className={styles.comparisonList}>
        {products.map(({ name, body, ...source }) => (
          <div key={name} className={styles.comparisonRow}>
            <dt>{name}</dt>
            <dd className="min-w-0 text-[15px] leading-relaxed text-muted-foreground">{body}</dd>
            <dd>
              {"href" in source ? (
                <a className={styles.comparisonTag} href={source.href}>
                  {copy.source}<span className="sr-only"> {name}</span>
                  <ArrowRight className="size-3.5" aria-hidden="true" />
                </a>
              ) : (
                <span className={styles.comparisonTag}>{copy.current}</span>
              )}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-4 text-xs leading-relaxed text-muted-foreground">{copy.note}</p>
    </section>
  )
}
