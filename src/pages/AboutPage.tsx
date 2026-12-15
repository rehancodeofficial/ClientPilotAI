import React from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { PublicNavbar } from '@/components/layout/PublicNavbar'
import { PublicFooter } from '@/components/layout/PublicFooter'
import { ContactSection } from '@/components/marketing/ContactSection'
import { TeamSection } from '@/components/marketing/TeamSection'
import { PageHero, heroPrimary, heroSecondary } from '@/components/marketing/PageHero'

const fadeUp = {
  hidden: { opacity: 0, y: 20 },
  visible: (delay = 0) => ({
    opacity: 1,
    y: 0,
    transition: { duration: 0.55, ease: [0.22, 1, 0.36, 1] as any, delay },
  }),
}

const founders = [
  {
    name: 'Muhammad Rehan Hussain',
    role: 'Co-Founder · Software Engineer',
    image: '/rehan.jpeg',
    bio: "Muhammad Rehan Hussain is one of the minds behind ClientPilot, contributing to the product's technical direction, software architecture, and engineering.",
    secondaryBio:
      'His focus is on turning the ClientPilot vision into a scalable technology platform that can help agencies discover opportunities, understand digital problems, and build better solutions.',
    focusAreas: [
      'Software Architecture',
      'Backend Engineering',
      'AI & Automation',
      'Product Engineering',
      'Systems & Infrastructure',
    ],
  },
  {
    name: 'Wajiha Zehra',
    role: 'Co-Founder · Software Engineer',
    image: '/wajiha.jpeg',
    bio: 'Wajiha Zehra is one of the minds behind ClientPilot, contributing to product direction, user experience, frontend engineering, and the overall vision of the platform.',
    secondaryBio:
      'Her focus is on creating a product that is not only technically capable, but also intuitive, useful, and valuable for agencies and businesses.',
    focusAreas: [
      'Product Strategy',
      'Frontend Engineering',
      'UI/UX',
      'Product Experience',
      'AI-Powered Workflows',
    ],
  },
]

export function AboutPage() {
  return (
    <div className="min-h-screen bg-[#F5F7F5] text-charcoal-body font-sans selection:bg-lime-pulse selection:text-white overflow-x-hidden">
      <PublicNavbar />
      <PageHero
        eyebrow="About us"
        title="Giving every business a digital identity."
        subtitle="Small businesses deserve a great online presence — and the people who build it deserve better tools to find them."
        actions={
          <>
            <a href="#team" className={heroPrimary}>Meet the team</a>
            <a href="#contact" className={heroSecondary}>Contact us</a>
          </>
        }
        visual={
          <div className="grid grid-cols-2 gap-4 max-w-md lg:ml-auto">
            <div className="col-span-2 rounded-3xl bg-graphite-ink p-6 text-white">
              <p className="text-xs uppercase tracking-wide text-white/50 mb-2">Our mission</p>
              <p className="text-xl font-heading leading-snug">Help freelancers and agencies find local businesses that need them — and show exactly why.</p>
            </div>
            <div className="rounded-3xl bg-brand-mint p-5">
              <p className="text-4xl font-heading text-graphite-ink">7</p>
              <p className="text-sm text-charcoal-body/70 mt-1">checks on every website</p>
            </div>
            <div className="rounded-3xl bg-brand-sky p-5">
              <p className="text-4xl font-heading text-graphite-ink">0–100</p>
              <p className="text-sm text-charcoal-body/70 mt-1">opportunity score</p>
            </div>
            <div className="rounded-3xl bg-brand-sun p-5">
              <p className="text-lg font-heading text-graphite-ink">Public data only</p>
              <p className="text-sm text-charcoal-body/70 mt-1">Nothing private is collected</p>
            </div>
            <div className="rounded-3xl bg-brand-rose p-5">
              <p className="text-lg font-heading text-graphite-ink">Made in Pakistan</p>
              <p className="text-sm text-charcoal-body/70 mt-1">For local businesses everywhere</p>
            </div>
          </div>
        }
      />

      <TeamSection />

      {/* Mission */}
      <section className="py-20 bg-white border-b border-black/10">
        <div className="max-w-300 mx-auto px-4 sm:px-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-16 items-center">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.6 }}
              className="space-y-5"
            >
              <span className="text-xs font-mono uppercase text-ash-subheading block">Our Mission</span>
              <h2 className="text-3xl sm:text-4xl font-normal text-charcoal-body font-heading tracking-tight">
                AI finds the opportunity. Human expertise turns it into the solution.
              </h2>
              <p className="text-base text-slate-caption leading-relaxed">
                We built ClientPilot because we watched great agencies waste hours cold-emailing businesses who didn't need them — and miss the ones who did. The problem wasn't effort. It was intelligence.
              </p>
              <p className="text-base text-slate-caption leading-relaxed">
                ClientPilot gives agencies the intelligence layer they've always needed: a way to find businesses with real digital problems, understand those problems in depth, and start conversations grounded in evidence rather than guesswork.
              </p>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, x: 20 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
              className="space-y-6"
            >
              <div className="rounded-2xl overflow-hidden border border-black/10 shadow-md h-56 bg-[#F5F7F5]">
                <img
                  src="https://images.unsplash.com/photo-1522071820081-009f0129c71c?auto=format&fit=crop&w=1000&q=80"
                  alt="ClientPilot team agency workspace"
                  className="w-full h-full object-cover"
                />
              </div>

              {[
                { title: 'A world where businesses have great digital presences',
                  desc: 'We believe that every small and medium business deserves a professional, effective digital presence — and that the agencies capable of delivering that deserve better ways to find their clients.',
                },
                { title: 'Built with agencies, for agencies',
                  desc: 'ClientPilot was designed with real feedback from digital agencies, development studios, SEO specialists, and freelancers. Every feature solves a real workflow problem.',
                },
              ].map((item) => (
                <div key={item.title} className="p-6 sm:p-7 rounded-2xl bg-[#F5F7F5] border border-black/5 space-y-3">
                  <h3 className="text-base font-normal text-charcoal-body font-heading">{item.title}</h3>
                  <p className="text-sm text-slate-caption leading-relaxed">{item.desc}</p>
                </div>
              ))}
            </motion.div>
          </div>
        </div>
      </section>

      {/* Values */}
      <section className="relative py-24 border-b border-black/10 overflow-hidden">
        {/* Background image + overlay */}
        <div className="absolute inset-0 z-0">
          <img
            src="https://images.unsplash.com/photo-1522202176988-66273c2fd55f?auto=format&fit=crop&w=2000&q=80"
            alt="Agency collaboration"
            className="w-full h-full object-cover opacity-[0.07]"
          />
          <div className="absolute inset-0 bg-linear-to-b from-[#F5F7F5] via-[#F5F7F5]/95 to-[#F5F7F5]" />
          {/* Dot grid pattern */}
          <div className="absolute inset-0" style={{ backgroundImage: 'radial-gradient(circle, #4cc02b22 1px, transparent 1px)', backgroundSize: '28px 28px' }} />
          {/* Ambient green glow */}
          <div className="absolute top-0 left-1/2 -translate-x-1/2 w-150 h-64 bg-lime-pulse/10 rounded-full blur-3xl pointer-events-none" />
        </div>

        <div className="relative z-10 max-w-300 mx-auto px-4 sm:px-6">
          <div className="mb-14">
            <motion.div
              initial={{ opacity: 0 }}
              whileInView={{ opacity: 1 }}
              viewport={{ once: true }}
              className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-warm-stone border border-black/8 text-[#5c5c5b] text-xs font-mono mb-4"
            >
              <span className="w-2 h-2 rounded-full bg-lime-pulse" />
              OUR PRINCIPLES
            </motion.div>
            <motion.h2
              initial={{ opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.55 }}
              className="text-3xl sm:text-4xl font-normal text-charcoal-body font-heading"
            >
              What we stand for
            </motion.h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {[
              { num: '01',
                title: 'Evidence before outreach',
                desc: 'We believe cold outreach should be grounded in real findings, not assumptions. ClientPilot helps agencies reach out with evidence, not guesses.',
                accent: '#4cc02b',
              },
              { num: '02',
                title: 'Quality over quantity',
                desc: 'A hundred businesses with genuine digital problems are more valuable than ten thousand contacts without context. We optimize for relevance, not volume.',
                accent: '#2f851d',
              },
              { num: '03',
                title: 'Transparency in AI',
                desc: 'Every AI finding in ClientPilot is traceable. We show agencies exactly what signals we found and why we scored opportunities the way we did.',
                accent: '#4cc02b',
              },
              { num: '04',
                title: 'Privacy by design',
                desc: 'ClientPilot analyzes only publicly available information. We don\'t scrape private data or use anything that isn\'t already visible to anyone on the internet.',
                accent: '#2f851d',
              },
              { num: '05',
                title: 'Built for craft',
                desc: 'The best agencies win because of their craft. We help them find clients who deserve that craft — not just any client who\'ll sign a contract.',
                accent: '#4cc02b',
              },
              { num: '06',
                title: 'Genuine opportunity',
                desc: 'We exist to create win-win outcomes: agencies find better clients, and businesses get the digital help they actually need.',
                accent: '#2f851d',
              },
            ].map((val, idx) => (
              <motion.div
                key={val.title}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: idx * 0.07, duration: 0.5 }}
                whileHover={{ y: -4, scale: 1.01 }}
                className="group relative p-7 rounded-2xl bg-white/90 backdrop-blur-sm border border-black/8 shadow-sm flex flex-col gap-4 h-full hover:shadow-md transition-all duration-300 overflow-hidden"
              >
                {/* Subtle accent glow on hover */}
                <div
                  className="absolute top-0 right-0 w-24 h-24 rounded-full blur-2xl opacity-0 group-hover:opacity-30 transition-opacity duration-500 pointer-events-none"
                  style={{ background: val.accent }}
                />
                {/* Number + Icon row */}
                <div className="flex items-center justify-between">
                  <div
                    className="w-10 h-10 rounded-xl flex items-center justify-center shadow-sm"
                    style={{ background: val.accent + '18', color: val.accent }}
                  >
                    
                  </div>
                  <span
                    className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-full border"
                    style={{ color: val.accent, borderColor: val.accent + '40', background: val.accent + '0f' }}
                  >
                    {val.num}
                  </span>
                </div>

                <div>
                  <h3 className="text-base font-medium text-graphite-ink font-heading mb-1.5">{val.title}</h3>
                  <p className="text-sm text-slate-caption leading-relaxed">{val.desc}</p>
                </div>

                {/* Bottom accent bar on hover */}
                <div
                  className="absolute bottom-0 left-0 right-0 h-0.5 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
                  style={{ background: `linear-gradient(to right, ${val.accent}40, ${val.accent}, ${val.accent}40)` }}
                />
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      <ContactSection />

      <PublicFooter />
    </div>
  )
}
