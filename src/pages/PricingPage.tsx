import { useState } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { PublicNavbar } from '@/components/layout/PublicNavbar'
import { PublicFooter } from '@/components/layout/PublicFooter'
import { PageHero } from '@/components/marketing/PageHero'

// Two kinds of account. Freelancer plans are one person; agency plans add
// team seats. Seat counts mirror backend/src/lib/plans.ts.
const tiers = [
  {
    name: 'Freelancer',
    price: { monthly: 'Rs 0', annual: 'Rs 0' },
    sub: 'Free for 14 days, then pick a paid plan.',
    features: [
      '14-day free trial',
      '1 seat',
      'Up to 50 businesses / month',
      'Website audit & opportunity score',
      'Pipeline & email outreach (written by you)',
      'Clients, projects & notes',
      '3 saved searches',
      'Community support',
    ],
    missing: ['AI-written emails & proposals', 'Automatic follow-ups', 'Replies caught in the app', 'Results page & custom scoring', 'Team seats'],
    cta: 'Start 14-day trial',
    ctaLink: '/signup',
    featured: false,
  },
  {
    name: 'Freelancer Pro',
    price: { monthly: 'Rs 5,000', annual: 'Rs 4,500' },
    sub: 'For solo developers and designers.',
    features: [
      '1 seat',
      'Up to 500 businesses / month',
      'AI-written emails & proposals',
      'Automatic follow-ups & replies in the app',
      'Results page & custom scoring',
      '30 saved searches',
      'Email support',
    ],
    missing: ['Team seats'],
    cta: 'Get Started',
    ctaLink: '/signup',
    featured: false,
  },
  {
    name: 'Agency',
    price: { monthly: 'Rs 13,500', annual: 'Rs 11,500' },
    sub: 'For small agency teams.',
    features: [
      'Up to 5 team seats',
      'Up to 2,000 businesses / month',
      'Everything in Freelancer Pro',
      'Shared pipeline',
      'Priority support',
    ],
    missing: [],
    cta: 'Start as Agency',
    ctaLink: '/signup',
    featured: true,
    badge: 'Most Popular',
  },
  {
    name: 'Agency Pro',
    price: { monthly: 'Rs 27,500', annual: 'Rs 23,000' },
    sub: 'For larger agencies and sales teams.',
    features: [
      'Up to 25 team seats',
      'Up to 10,000 businesses / month',
      'AI-written emails & proposals',
      'Priority support',
    ],
    missing: [],
    cta: 'Contact Us',
    ctaLink: '/about#contact',
    featured: false,
  },
  {
    name: 'Enterprise',
    price: { monthly: 'Custom', annual: 'Custom' },
    sub: 'Unlimited seats and custom limits.',
    features: [
      'Unlimited team seats',
      'Unlimited businesses',
      'Dedicated support',
    ],
    missing: [],
    cta: 'Contact Us',
    ctaLink: '/about#contact',
    featured: false,
  },
]

const faqs = [
  {
    q: 'Freelancer or Agency — which should I pick?',
    a: 'Freelancer accounts are for one person. Agency accounts let the owner add teammates who share one workspace, pipeline and lead list, up to the seat limit of the plan.'
  },
  {
    q: 'How do I upgrade?',
    a: 'Open Billing in the app, choose a plan and a monthly or yearly period, pay the Easypaisa account shown and send the transaction ID. Your plan is upgraded once the payment is confirmed. Your leads, pipeline and proposals stay exactly where they are.'
  },
  {
    q: 'What counts as a "business"?',
    a: 'A business you save from the map for the first time. Finding one you already saved again does not count. The allowance resets on the 1st of every month.'
  },

  {
    q: 'What is included in website intelligence?',
    a: 'An audit of 7 digital presence signals: whether a website exists, HTTPS, mobile responsiveness, online booking, online ordering, a contact form, and social presence. Each finding is stored with the evidence behind it.'
  },

  {
    q: 'What data does ClientPilot collect?',
    a: 'Only publicly available information about businesses — nothing private, and no personal data beyond what a business publishes itself. You can request deletion of your workspace and its data at any time.'
  },
]

export function PricingPage() {
  const [annual, setAnnual] = useState(false)
  const [openFaq, setOpenFaq] = useState<number | null>(null)

  return (
    <div className="min-h-screen bg-warm-ivory text-charcoal-body font-sans selection:bg-lime-green selection:text-rich-black overflow-x-hidden">
      <PublicNavbar />

      <PageHero
        eyebrow="Pricing"
        title="Clear pricing. No surprises."
        subtitle="Try it free for 14 days. Then pick a plan from the Billing page and pay by Easypaisa."
        actions={
          <div className="inline-flex p-1 rounded-full bg-white border border-black/10">
            <button
              onClick={() => setAnnual(false)}
              className={`px-5 h-10 rounded-full text-sm transition-all ${!annual ? 'bg-graphite-ink text-white' : 'text-charcoal-body hover:bg-[#F1F8EF]'}`}
            >
              Monthly
            </button>
            <button
              onClick={() => setAnnual(true)}
              className={`px-5 h-10 rounded-full text-sm transition-all flex items-center gap-2 ${annual ? 'bg-graphite-ink text-white' : 'text-charcoal-body hover:bg-[#F1F8EF]'}`}
            >
              Annual
              <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium ${annual ? 'bg-white/20 text-white' : 'bg-[#DDF5D2] text-[#2a7a18]'}`}>Save up to 16%</span>
            </button>
          </div>
        }
        visual={
          <div className="grid grid-cols-2 gap-4">
            <div className="rounded-3xl bg-brand-mint p-6 flex flex-col justify-between min-h-60">
              <div>
                <p className="text-sm font-medium text-graphite-ink">Freelancer</p>
                <p className="text-xs text-charcoal-body/70">Just you</p>
              </div>
              <div>
                <p className="text-5xl font-heading text-graphite-ink">Rs 0</p>
                <p className="text-xs text-charcoal-body/70 mt-1">Free for 14 days</p>
              </div>
            </div>
            <div className="rounded-3xl bg-graphite-ink p-6 flex flex-col justify-between min-h-60 translate-y-6">
              <div>
                <p className="text-sm font-medium text-white">Agency</p>
                <p className="text-xs text-white/60">Up to 5 teammates</p>
              </div>
              <div>
                <div className="flex -space-x-2 mb-4">
                  {['#4ADE36', '#6D5BF5', '#F59E0B', '#E11D74', '#3B82F6'].map((c) => (
                    <span key={c} className="w-8 h-8 rounded-full border-2 border-graphite-ink" style={{ background: c }} />
                  ))}
                </div>
                <p className="text-xs text-white/60">Shared pipeline</p>
              </div>
            </div>
          </div>
        }
      />

      {/* Pricing grid */}
      <section className="py-20 border-b border-black/10">
        <div className="max-w-300 mx-auto px-4 sm:px-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            {tiers.map((tier, idx) => (
              <motion.div
                key={tier.name}
                initial={{ opacity: 0, y: 24 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.5, delay: idx * 0.07, ease: [0.22, 1, 0.36, 1] }}
                whileHover={{ y: -4 }}
                className={`relative p-6 sm:p-7 rounded-2xl border flex flex-col justify-between transition-all duration-200 ${
                  tier.featured
                    ? 'bg-soft-sage/40 border-pale-green-border shadow-[0_8px_30px_rgba(74,195,41,0.14)]'
                    : 'bg-pure-white border-black/8 hover:border-black/15 shadow-sm'
                }`}
              >
                {tier.badge && (
                  <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 z-10">
                    <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-graphite-ink text-white text-[11px] font-medium tracking-wide shadow-md whitespace-nowrap">
                      
                      {tier.badge}
                    </span>
                  </div>
                )}

                <div>
                  <h3 className="text-lg font-normal text-charcoal-body font-heading">{tier.name}</h3>
                  <div className="my-3">
                    <span className="text-3xl font-mono font-normal text-charcoal-body">
                      {annual ? tier.price.annual : tier.price.monthly}
                    </span>
                    {tier.price.monthly !== 'Rs 0' && tier.price.monthly !== 'Custom' && (
                      <span className="text-xs text-slate-caption ml-1">/mo</span>
                    )}
                    {annual && tier.price.annual !== 'Custom' && tier.price.annual !== 'Rs 0' && (
                      <div className="text-[10px] text-slate-caption mt-0.5">billed annually</div>
                    )}
                  </div>
                  <p className="text-xs text-slate-caption mb-5 leading-relaxed">{tier.sub}</p>

                  <ul className="space-y-2.5 mb-6">
                    {tier.features.map((f) => (
                      <li key={f} className="flex items-start gap-2 text-xs text-charcoal-body">
                        
                        <span>{f}</span>
                      </li>
                    ))}
                    {tier.missing.map((m) => (
                      <li key={m} className="flex items-start gap-2 text-xs text-ash-subheading line-through decoration-pebble">
                        <div className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>{m}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <Link
                  to={tier.ctaLink}
                  className={`w-full py-2.5 rounded-full text-xs font-medium text-center transition-all duration-150 hover:scale-[1.02] active:scale-[0.98] shadow-sm ${
                    tier.featured
                      ? 'bg-graphite-ink text-white hover:bg-charcoal-body'
                      : 'bg-warm-stone text-charcoal-body hover:bg-quartz'
                  }`}
                >
                  {tier.cta}
                </Link>
              </motion.div>
            ))}
          </div>

          <motion.div
            initial={{ opacity: 0 }} whileInView={{ opacity: 1 }} viewport={{ once: true }}
            transition={{ delay: 0.4 }}
            className="mt-8 text-center text-xs text-ash-subheading space-y-1"
          >
            <p>Prices are in Pakistani rupees. Pay by Easypaisa from the Billing page; your plan is extended once the payment is confirmed.</p>
            <p>Need something custom? <Link to="/about#contact" className="text-charcoal-body underline underline-offset-2">Contact our sales team</Link>.</p>
          </motion.div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="py-20 bg-warm-ivory border-b border-black/10">
        <div className="max-w-200 mx-auto px-4 sm:px-6">
          <motion.h2
            initial={{ opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }}
            transition={{ duration: 0.55 }}
            className="text-2xl sm:text-3xl font-normal text-charcoal-body font-heading mb-10"
          >
            Frequently asked questions
          </motion.h2>

          <div className="space-y-2">
            {faqs.map((faq, idx) => (
              <motion.div
                key={idx}
                initial={{ opacity: 0, y: 12 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: idx * 0.06 }}
                className="bg-white rounded-xl border border-black/8 overflow-hidden"
              >
                <button
                  onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                  className="w-full text-left px-5 py-4 flex items-center justify-between gap-4"
                >
                  <span className="text-sm font-normal text-charcoal-body">{faq.q}</span>
                  <motion.span
                    animate={{ rotate: openFaq === idx ? 45 : 0 }}
                    transition={{ duration: 0.2 }}
                    className="text-ash-subheading shrink-0 text-lg leading-none"
                  >
                    +
                  </motion.span>
                </button>
                <motion.div
                  initial={false}
                  animate={{ height: openFaq === idx ? 'auto' : 0, opacity: openFaq === idx ? 1 : 0 }}
                  transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden"
                >
                  <p className="px-5 pb-4 text-sm text-slate-caption leading-relaxed">{faq.a}</p>
                </motion.div>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="py-20 bg-warm-ivory">
        <div className="max-w-300 mx-auto px-4 sm:px-6">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
            className="p-10 sm:p-16 rounded-2xl bg-graphite-ink text-white text-center space-y-6"
          >
            <h2 className="text-3xl sm:text-4xl font-normal tracking-tight font-heading">
              Start finding opportunities today.
            </h2>
            <p className="text-white/60 max-w-md mx-auto text-base">
              14 days free, no card required. Then pay by Easypaisa.
            </p>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
              <Link
                to="/signup"
                className="inline-flex items-center gap-2 px-8 h-12 rounded-full text-sm text-graphite-ink bg-white hover:bg-warm-ivory transition-all"
              >
                Start Free
                
              </Link>
              <Link
                to="/about#contact"
                className="inline-flex items-center gap-2 px-8 h-12 rounded-full text-sm text-white border border-white/20 hover:border-white/40 transition-all"
              >
                Talk to Sales
              </Link>
            </div>
          </motion.div>
        </div>
      </section>

      <PublicFooter />
    </div>
  )
}
