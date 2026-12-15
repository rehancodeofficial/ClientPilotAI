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

      {/* ── 3. HOW IT WORKS — three coloured step cards, each with a tiny demo ── */}
      <section id="how" className="py-24 bg-white border-b border-black/10">
        <div className="max-w-300 mx-auto px-4 sm:px-6">
          <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4 mb-12">
            <h2 className="text-3xl sm:text-[44px] leading-[1.1] font-normal text-graphite-ink font-heading tracking-tight max-w-xl">
              Three steps to your next client.
            </h2>
            <Link to="/features" className="text-sm font-medium text-[#15803D] hover:underline">See all features</Link>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* 1 — Discover */}
            <StepTile n="1" title="Find" line="Pick a category and a city." tint="bg-brand-mint" delay={0}>
              <div className="rounded-2xl bg-white p-3 shadow-sm space-y-2">
                <div className="flex gap-2">
                  <span className="flex-1 rounded-lg bg-[#F3F7F4] px-3 py-2 text-xs text-graphite-ink">Dentists</span>
                  <span className="flex-1 rounded-lg bg-[#F3F7F4] px-3 py-2 text-xs text-graphite-ink">Lahore</span>
                </div>
                <div className="rounded-lg bg-graphite-ink text-white text-xs text-center py-2">32 businesses found</div>
              </div>
            </StepTile>

            {/* 2 — Audit */}
            <StepTile n="2" title="Check" line="See what each website is missing." tint="bg-brand-sky" delay={0.08}>
              <div className="rounded-2xl bg-white p-4 shadow-sm flex items-center gap-4">
                <div
                  className="w-16 h-16 rounded-full shrink-0 flex items-center justify-center"
                  style={{ background: 'conic-gradient(#3FCB2A 0 78%, #E5EDE7 78% 100%)' }}
                >
                  <span className="w-12 h-12 rounded-full bg-white flex items-center justify-center text-lg font-heading text-graphite-ink">78</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#FDECEA] text-[#A3271B]">No booking</span>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#FDECEA] text-[#A3271B]">Not mobile</span>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#EEF7EA] text-[#3F6B33]">HTTPS</span>
                </div>
              </div>
            </StepTile>

            {/* 3 — Pitch */}
            <StepTile n="3" title="Pitch" line="AI writes the email. You hit send." tint="bg-brand-sun" delay={0.16}>
              <div className="rounded-2xl bg-white p-4 shadow-sm">
                <p className="text-xs text-graphite-ink leading-relaxed">
                  &ldquo;Hi Dr. Amir — patients can&rsquo;t book on your site from a phone. We can fix that in two weeks.&rdquo;
                </p>
                <div className="mt-3 flex justify-end">
                  <span className="px-3 py-1 rounded-full bg-[#15803D] text-white text-[11px] font-medium">Send</span>
                </div>
              </div>
            </StepTile>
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


      {/* ── FAQ — the three questions people actually ask ───────────────── */}
      <section className="py-20 bg-warm-ivory border-b border-black/10">
        <div className="max-w-300 mx-auto px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-3 gap-10">
          <h2 className="text-3xl sm:text-4xl font-normal text-graphite-ink font-heading tracking-tight">Questions</h2>
          <div className="lg:col-span-2 divide-y divide-black/10 border-y border-black/10">
            {[
              ['Is it free?', 'Yes. The Freelancer plan is free and needs no card. Agency plans add teammates.'],
              ['Where does the data come from?', 'Only public information — business listings and the business’s own website.'],
              ['Which cities does it cover?', 'Any city. Search by category and location, in Pakistan or anywhere else.'],
            ].map(([q, a]) => (
              <details key={q} className="group py-5">
                <summary className="flex items-center justify-between cursor-pointer list-none text-lg text-graphite-ink">
                  {q}
                  <span className="text-2xl text-slate-caption transition-transform group-open:rotate-45">+</span>
                </summary>
                <p className="mt-3 text-[15px] text-slate-caption leading-relaxed max-w-xl">{a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* ── CTA ──────────────────────────────────────────────────────────── */}
      <section className="py-20 bg-warm-ivory">
        <div className="max-w-300 mx-auto px-4 sm:px-6">
          <div className="rounded-3xl bg-graphite-ink px-8 py-14 sm:px-14 flex flex-col md:flex-row md:items-center md:justify-between gap-6">
            <h2 className="text-3xl sm:text-4xl font-normal text-white font-heading tracking-tight max-w-lg">
              Your next client is already out there.
            </h2>
            <Link to="/signup" className="inline-flex items-center justify-center px-7 h-12 rounded-full bg-[#4ADE36] text-graphite-ink text-sm font-medium hover:bg-[#6BE85A] transition-colors">
              Start free
            </Link>
          </div>
        </div>
      </section>

      <PublicFooter />
    </div>
  )
}

function StepTile({
  n, title, line, tint, delay, children,
}: { n: string; title: string; line: string; tint: string; delay: number; children: React.ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-40px' }}
      transition={{ duration: 0.45, delay, ease: [0.22, 1, 0.36, 1] }}
      className={`rounded-3xl p-6 flex flex-col gap-8 ${tint}`}
    >
      <div className="flex items-center justify-between">
        <span className="w-9 h-9 rounded-full bg-graphite-ink text-white flex items-center justify-center text-sm font-medium">{n}</span>
      </div>
      {children}
      <div className="mt-auto">
        <h3 className="text-2xl font-heading text-graphite-ink">{title}</h3>
        <p className="text-sm text-charcoal-body/70 mt-1">{line}</p>
      </div>
    </motion.div>
  )
}
