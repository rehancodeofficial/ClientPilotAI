import React from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { PageHero, heroPrimary, heroSecondary } from '@/components/marketing/PageHero'
import { PublicNavbar } from '@/components/layout/PublicNavbar'
import { PublicFooter } from '@/components/layout/PublicFooter'

export function FeaturesPage() {
  return (
    <div className="min-h-screen bg-warm-ivory text-charcoal-body font-sans selection:bg-lime-green selection:text-rich-black overflow-x-hidden">
      <PublicNavbar />

      <PageHero
        eyebrow="Features"
        title="Everything you need to win local clients."
        subtitle="From finding a business to sending the proposal — in one place."
        actions={
          <>
            <Link to="/signup" className={heroPrimary}>Start free</Link>
            <Link to="/pricing" className={heroSecondary}>View pricing</Link>
          </>
        }
        visual={
          <div className="rounded-3xl bg-white border border-black/10 shadow-[0_30px_60px_-30px_rgba(15,26,20,0.35)] p-5">
            <div className="flex items-center justify-between mb-4">
              <p className="text-sm font-medium text-graphite-ink">Restaurants · Lahore</p>
              <span className="text-xs text-slate-caption">24 found</span>
            </div>
            <div className="space-y-2">
              {[
                ['Bundu Khan', 'No online ordering', 84, '#15803D'],
                ['Café Aylanto', 'Not mobile friendly', 71, '#15803D'],
                ['Monal Grill', 'No booking', 66, '#B45309'],
                ['Spice Bazaar', 'All good', 22, '#6B7280'],
              ].map(([n, gap, score, c]) => (
                <div key={n as string} className="flex items-center gap-3 rounded-xl bg-[#F6FAF4] px-3 py-2.5">
                  <span className="w-9 h-9 rounded-lg bg-white border border-black/8 flex items-center justify-center text-sm font-semibold text-graphite-ink">{(n as string)[0]}</span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-graphite-ink truncate">{n}</p>
                    <p className="text-xs text-slate-caption">{gap}</p>
                  </div>
                  <span className="text-lg font-heading" style={{ color: c as string }}>{score}</span>
                </div>
              ))}
            </div>
          </div>
        }
      />

      {/* Feature tiles — one idea each, a small visual instead of a paragraph */}
      <section className="py-20 border-b border-black/10">
        <div className="max-w-300 mx-auto px-4 sm:px-6 grid grid-cols-1 md:grid-cols-6 gap-4">
          <Tile className="md:col-span-4 bg-brand-mint" title="Find businesses" line="Any category, any city.">
            <div className="flex flex-wrap gap-2">
              {['Restaurants · Lahore', 'Clinics · Karachi', 'Salons · Islamabad', 'Gyms · Lahore'].map((t) => (
                <span key={t} className="px-3 py-1.5 rounded-full bg-white text-sm text-graphite-ink shadow-sm">{t}</span>
              ))}
            </div>
          </Tile>

          <Tile className="md:col-span-2 bg-graphite-ink text-white" dark title="Opportunity score" line="Who needs you most, first.">
            <p className="text-7xl font-heading text-[#4ADE36] leading-none">78</p>
          </Tile>

          <Tile className="md:col-span-2 bg-brand-sky" title="Website audit" line="Seven checks per site.">
            <div className="flex flex-wrap gap-1.5">
              {[['HTTPS', 1], ['Mobile', 0], ['Booking', 0], ['Social', 1]].map(([l, ok]) => (
                <span key={l as string} className={'px-2.5 py-1 rounded-full text-xs font-medium ' + (ok ? 'bg-white text-[#15803D]' : 'bg-white text-[#B42318]')}>
                  {ok ? l : `No ${(l as string).toLowerCase()}`}
                </span>
              ))}
            </div>
          </Tile>

          <Tile className="md:col-span-4 bg-brand-sun" title="AI outreach & proposals" line="Written from what the audit found.">
            <div className="rounded-xl bg-white p-4 text-sm text-graphite-ink shadow-sm max-w-md">
              &ldquo;Your site doesn&rsquo;t take bookings on mobile. Here&rsquo;s how we&rsquo;d fix it in two weeks.&rdquo;
            </div>
          </Tile>

          <Tile className="md:col-span-3 bg-brand-rose" title="Pipeline" line="Every deal, from new to won.">
            <div className="flex gap-1.5">
              {['New', 'Contacted', 'Proposal', 'Won'].map((st, i) => (
                <span key={st} className={'flex-1 text-center text-xs font-medium py-2 rounded-lg ' + (i === 3 ? 'bg-graphite-ink text-white' : 'bg-white text-graphite-ink')}>
                  {st}
                </span>
              ))}
            </div>
          </Tile>

          <Tile className="md:col-span-3 bg-[#ECE9FF]" title="Team workspace" line="Agencies share one lead list and pipeline.">
            <div className="flex -space-x-2">
              {['RH', 'WZ', 'LI', 'MU'].map((i, n) => (
                <span key={i} className="w-10 h-10 rounded-full border-2 border-[#ECE9FF] flex items-center justify-center text-xs font-semibold text-white" style={{ background: ['#15803D', '#6D5BF5', '#E11D74', '#F59E0B'][n] }}>
                  {i}
                </span>
              ))}
            </div>
          </Tile>
        </div>
      </section>

      {/* CTA band */}
      <section className="py-20 bg-[#F5F7F5]">
        <div className="max-w-300 mx-auto px-4 sm:px-6">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
            className="p-10 sm:p-16 rounded-2xl bg-graphite-ink text-white text-center space-y-6"
          >
            <h2 className="text-3xl sm:text-4xl font-normal tracking-tight font-heading">
              Find your next client today.
            </h2>
            <p className="text-white/60 text-base max-w-lg mx-auto">
              Start with a free account. No credit card required.
            </p>
            <Link
              to="/signup"
              className="inline-flex items-center gap-2 px-8 h-12 rounded-full text-sm text-graphite-ink bg-white hover:bg-[#F5F7F5] transition-all"
            >
              Get Started Free
              
            </Link>
          </motion.div>
        </div>
      </section>

      <PublicFooter />
    </div>
  )
}

function Tile({
  title,
  line,
  className = '',
  dark = false,
  children,
}: {
  title: string
  line: string
  className?: string
  dark?: boolean
  children: React.ReactNode
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-40px' }}
      transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      className={`rounded-3xl p-7 flex flex-col justify-between gap-8 min-h-56 ${className}`}
    >
      <div>{children}</div>
      <div>
        <h3 className={`text-2xl font-heading ${dark ? 'text-white' : 'text-graphite-ink'}`}>{title}</h3>
        <p className={`text-sm mt-1 ${dark ? 'text-white/60' : 'text-charcoal-body/70'}`}>{line}</p>
      </div>
    </motion.div>
  )
}
