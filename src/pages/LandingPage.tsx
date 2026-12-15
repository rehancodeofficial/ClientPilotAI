import React, { useRef } from 'react'
import { Link } from 'react-router-dom'
import { motion, useInView } from 'framer-motion'
import { PublicNavbar } from '@/components/layout/PublicNavbar'
import { PublicFooter } from '@/components/layout/PublicFooter'

// ─── Animation helpers ───────────────────────────────────────────────────────
const EASE = [0.22, 1, 0.36, 1] as [number, number, number, number]

const fadeUp = {
  hidden: { opacity: 0, y: 24 },
  visible: (delay = 0) => ({
    opacity: 1,
    y: 0,
    transition: { duration: 0.55, ease: EASE, delay }
  })
}

const fadeIn = {
  hidden: { opacity: 0 },
  visible: (delay = 0) => ({
    opacity: 1,
    transition: { duration: 0.5, delay }
  })
}

function Section({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const inView = useInView(ref, { once: true, margin: '-80px' })
  return (
    <motion.section
      ref={ref}
      initial="hidden"
      animate={inView ? 'visible' : 'hidden'}
      className={className}
    >
      {children}
    </motion.section>
  )
}

// ─── Stat card ───────────────────────────────────────────────────────────────
function StatCard({ value, label, delay }: { value: string; label: string; delay: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const inView = useInView(ref, { once: true, margin: '-60px' })
  return (
    <motion.div
      ref={ref}
      variants={fadeUp}
      custom={delay}
      initial="hidden"
      animate={inView ? 'visible' : 'hidden'}
      className="text-center space-y-1"
    >
      <div className="text-3xl sm:text-4xl font-normal text-charcoal-body font-heading tracking-tight">{value}</div>
      <div className="text-sm text-slate-caption">{label}</div>
    </motion.div>
  )
}

// ─── Main component ──────────────────────────────────────────────────────────
export function LandingPage() {
  return (
    <div className="min-h-screen bg-linen-canvas text-charcoal-body font-sans selection:bg-lime-pulse selection:text-white overflow-x-hidden">
      <PublicNavbar />

      {/* ── 1. HERO — fullscreen video background with overlaid content ──── */}
      <section className="relative min-h-[92vh] flex flex-col overflow-hidden border-b border-black/10 bg-linen-canvas">

        {/* Fullscreen background video shifted right & cropped */}
        <div className="absolute inset-0 overflow-hidden pointer-events-none">
          <video
            autoPlay muted loop playsInline
            className="absolute top-0 right-[-10%] sm:right-[-15%] lg:right-[-20%] w-[115%] lg:w-[125%] h-full object-cover object-[80%_center] scale-105"
          >
            <source
              src="https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260508_215831_c6a8989c-d716-4d8d-8745-e972a2eec711.mp4"
              type="video/mp4"
            />
          </video>
        </div>

        {/* Gradient overlay — warm linen fade from bottom so text pops */}
        <div className="absolute inset-0 bg-linear-to-b from-linen-canvas/20 via-linen-canvas/10 to-linen-canvas/70 pointer-events-none z-1" />
        {/* Left-side text legibility overlay */}
        <div className="absolute inset-0 bg-linear-to-r from-linen-canvas via-linen-canvas/90 to-transparent pointer-events-none z-1 w-full lg:w-[58%]" />

        {/* Foreground content */}
        <div className="relative z-10 flex-1 flex flex-col justify-center">
          <div className="max-w-300 mx-auto px-4 sm:px-6 py-24 lg:py-32 w-full">
            <div className="max-w-xl sm:max-w-2xl space-y-7">

              {/* Badge */}
              <motion.div
                variants={fadeUp} custom={0}
                initial="hidden" animate="visible"
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/70 backdrop-blur-sm border border-black/8 text-charcoal-body text-xs font-normal shadow-sm"
              >
                <span className="w-2 h-2 rounded-full bg-lime-pulse animate-pulse" />
                <span>AI-POWERED CLIENT ACQUISITION</span>
              </motion.div>

              {/* Headline */}
              <motion.h1
                variants={fadeUp}
                custom={0.1}
                initial="hidden"
                animate="visible"
                className="text-5xl sm:text-6xl lg:text-[72px] font-extrabold tracking-[-0.03em] text-graphite-ink leading-[1.05] font-heading"
              >
                Find the businesses<br className="hidden sm:block" /> that{' '}
                <span className="text-lime-pulse">need your agency.</span>
              </motion.h1>

              {/* Subheading */}
              <motion.p
                variants={fadeUp} custom={0.2}
                initial="hidden" animate="visible"
                className="text-base sm:text-lg text-iron-nav font-normal leading-relaxed max-w-lg"
              >
                ClientPilot discovers businesses, analyzes their digital presence, identifies real opportunities, and helps your agency win more clients.
              </motion.p>

              {/* CTAs */}
              <motion.div
                variants={fadeUp} custom={0.3}
                initial="hidden" animate="visible"
                className="flex flex-col sm:flex-row items-start gap-3"
              >
                <Link
                  to="/signup"
                  className="inline-flex items-center justify-center gap-2 px-7 h-12 rounded-full text-sm font-normal text-white bg-graphite-ink hover:bg-charcoal-body hover:scale-[1.02] active:scale-[0.98] shadow-lg shadow-black/20 transition-all"
                >
                  <span>Start Finding Opportunities</span>
                  
                </Link>
                <Link
                  to="/#how"
                  className="inline-flex items-center justify-center gap-2 px-7 h-12 rounded-full text-sm font-normal text-charcoal-body bg-white/80 backdrop-blur-sm border border-black/10 hover:bg-white hover:scale-[1.02] active:scale-[0.98] transition-all"
                >
                  <span>See How It Works</span>
                </Link>
              </motion.div>

              {/* Footnote */}
              <motion.p
                variants={fadeIn} custom={0.55}
                initial="hidden" animate="visible"
                className="text-xs text-slate-caption"
              >
                One intelligent workflow from discovery to opportunity. Free to start.
              </motion.p>
            </div>
          </div>
        </div>
      </section>

      {/* ── 2. CAPABILITY BAR ────────────────────────────────────────────────
          Previously a "social proof" bar reading 10,000+ businesses analyzed,
          3.4× more qualified leads and 68% time saved. None of those figures
          had a source, and the first was contradicted by the database. They are
          replaced with facts that are true of the product as built: the
          categories discovery covers, the signals each audit checks, the data
          source, and the price of starting. ───────────────────────────────── */}
      <section className="py-14 bg-white border-b border-black/10">
        <div className="max-w-300 mx-auto px-4 sm:px-12">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-8 divide-x-0 md:divide-x divide-black/8">
            <StatCard value="14" label="Business categories covered" delay={0} />
            <StatCard value="7" label="Digital presence signals checked" delay={0.1} />
            <StatCard value="Public" label="Data sources only" delay={0.2} />
            <StatCard value="$0" label="To start discovering" delay={0.3} />
          </div>
        </div>
      </section>

      {/* ── 3. HOW IT WORKS — three steps beside one sample result ──────── */}
      <section id="how" className="py-24 bg-white border-b border-black/10">
        <div className="max-w-300 mx-auto px-4 sm:px-6">
          <div className="max-w-2xl mb-14">
            <span className="text-xs font-mono text-ash-subheading uppercase block mb-3">How it works</span>
            <h2 className="text-3xl sm:text-[44px] leading-[1.1] font-normal text-graphite-ink font-heading tracking-tight">
              Find a business, see what it&rsquo;s missing, pitch the fix.
            </h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-10 lg:gap-16 items-start">
            <div className="divide-y divide-black/8 border-y border-black/8">
              {[
                ['Discover', 'Choose a category and a city. You get a list of local businesses with their website, phone and address.'],
                ['Audit', 'Each website is checked for seven things customers expect — HTTPS, mobile layout, online booking, ordering, a contact form and social links — and given a 0–100 opportunity score.'],
                ['Pitch', 'Every gap becomes a specific offer. ClientPilot drafts the email and the proposal; you review and send.'],
              ].map(([title, desc], i) => (
                <div key={title} className="grid grid-cols-[3rem_1fr] gap-4 py-7">
                  <span className="font-mono text-sm text-[#15803D] pt-1">0{i + 1}</span>
                  <div>
                    <h3 className="text-xl font-heading text-graphite-ink mb-2">{title}</h3>
                    <p className="text-[15px] text-slate-caption leading-relaxed">{desc}</p>
                  </div>
                </div>
              ))}
            </div>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: '-60px' }}
              transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
              className="lg:sticky lg:top-24 rounded-2xl border border-black/10 bg-white shadow-[0_24px_48px_-28px_rgba(15,26,20,0.35)] overflow-hidden"
            >
              <div className="flex items-start justify-between gap-4 px-6 pt-6 pb-5">
                <div>
                  <p className="text-[11px] font-mono uppercase tracking-wide text-ash-subheading mb-1">Example result</p>
                  <p className="text-lg font-heading text-graphite-ink">Lakeside Dental Clinic</p>
                  <p className="text-sm text-slate-caption">Clinic · Lahore</p>
                </div>
                <div className="text-right">
                  <p className="text-4xl font-heading text-[#15803D] leading-none">78</p>
                  <p className="text-[11px] text-ash-subheading mt-1">opportunity score</p>
                </div>
              </div>

              <div className="px-6 pb-6 flex flex-wrap gap-2">
                {[
                  ['Website', true],
                  ['HTTPS', true],
                  ['Social links', true],
                  ['Mobile layout', false],
                  ['Online booking', false],
                  ['Contact form', false],
                ].map(([label, ok]) => (
                  <span
                    key={label as string}
                    className={
                      'text-xs font-medium px-3 py-1.5 rounded-full ' +
                      (ok ? 'bg-[#EEF7EA] text-[#3F6B33]' : 'bg-[#FDECEA] text-[#A3271B]')
                    }
                  >
                    {ok ? '' : 'No '}
                    {(ok ? label : (label as string).toLowerCase()) as string}
                  </span>
                ))}
              </div>

              <div className="px-6 py-5 bg-linen-canvas border-t border-black/8">
                <p className="text-[11px] font-mono uppercase tracking-wide text-ash-subheading mb-2">Your pitch</p>
                <p className="text-[15px] text-graphite-ink leading-relaxed">
                  Patients can&rsquo;t book online and the site breaks on phones. A mobile booking page fixes both.
                </p>
              </div>
            </motion.div>
          </div>
        </div>
      </section>

      {/* ── 7. WHO IT'S FOR ───────────────────────────────────────────── */}
      <section id="pricing" className="py-20 bg-white border-b border-black/10">
        <div className="max-w-300 mx-auto px-4 sm:px-6">
          <h2 className="text-3xl sm:text-4xl font-normal text-charcoal-body font-heading tracking-tight mb-10 max-w-2xl">
            Built for freelancers and agencies.
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {[
              {
                name: 'Freelancer',
                desc: 'One account for one person. Find local businesses, audit their website and send a proposal yourself.',
                points: ['1 seat', 'Free to start', 'AI outreach on Freelancer Pro'],
              },
              {
                name: 'Agency',
                desc: 'One workspace for your whole team. Share leads and pipeline, and add members up to your plan’s seat limit.',
                points: ['5 seats on Agency, 25 on Agency Pro', 'Shared pipeline & lead assignment', 'Owner manages the team'],
              },
            ].map((t) => (
              <div key={t.name} className="rounded-2xl border border-black/10 bg-linen-canvas p-7 flex flex-col">
                <h3 className="text-xl font-heading text-graphite-ink mb-2">{t.name}</h3>
                <p className="text-sm text-slate-caption leading-relaxed mb-5">{t.desc}</p>
                <ul className="space-y-2 mb-6 text-sm text-charcoal-body">
                  {t.points.map((p) => (
                    <li key={p} className="flex items-center gap-2">
                      <span className="w-1.5 h-1.5 rounded-full bg-lime-pulse shrink-0" />
                      {p}
                    </li>
                  ))}
                </ul>
                <Link
                  to="/signup"
                  className="mt-auto inline-flex items-center justify-center h-11 rounded-full bg-graphite-ink text-white text-sm font-semibold"
                >
                  Sign up as {t.name}
                </Link>
              </div>
            ))}
          </div>
          <p className="text-sm text-slate-caption mt-6">
            <Link to="/pricing" className="underline underline-offset-2 text-charcoal-body">See plans and pricing</Link>
          </p>
        </div>
      </section>


      <PublicFooter />
    </div>
  )
}
