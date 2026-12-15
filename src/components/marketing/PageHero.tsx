import type { ReactNode } from 'react'
import { motion } from 'framer-motion'

const EASE = [0.22, 1, 0.36, 1] as [number, number, number, number]

/**
 * Shared hero for the public pages: text on the left, a small visual on the
 * right, on a softly tinted background so the top of the page never feels empty.
 */
export function PageHero({
  eyebrow,
  title,
  subtitle,
  actions,
  visual,
}: {
  eyebrow: string
  title: ReactNode
  subtitle: ReactNode
  actions?: ReactNode
  visual: ReactNode
}) {
  return (
    <section className="relative overflow-hidden border-b border-black/10 bg-linear-to-b from-[#EAF7E4] via-warm-ivory to-warm-ivory">
      <div aria-hidden="true" className="pointer-events-none absolute -top-32 -right-24 w-[34rem] h-[34rem] rounded-full bg-[#3FCB2A]/18 blur-3xl" />
      <div aria-hidden="true" className="pointer-events-none absolute top-40 -left-40 w-[28rem] h-[28rem] rounded-full bg-[#6D5BF5]/10 blur-3xl" />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.35] [background-image:radial-gradient(rgba(15,26,20,0.12)_1px,transparent_1px)] [background-size:28px_28px] [mask-image:linear-gradient(to_bottom,black,transparent_85%)]"
      />

      <div className="relative max-w-300 mx-auto px-4 sm:px-6 py-16 sm:py-20 lg:py-24 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
        <div className="lg:col-span-6">
          <motion.span
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, ease: EASE }}
            className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/80 border border-black/8 text-xs font-medium text-charcoal-body mb-6"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-[#3FCB2A]" />
            {eyebrow}
          </motion.span>
          <motion.h1
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.05, ease: EASE }}
            className="text-[44px] sm:text-6xl lg:text-[68px] font-normal tracking-tight text-graphite-ink font-heading leading-[1.03] mb-5"
          >
            {title}
          </motion.h1>
          <motion.p
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.12, ease: EASE }}
            className="text-lg text-slate-caption max-w-xl leading-relaxed"
          >
            {subtitle}
          </motion.p>
          {actions && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.2, ease: EASE }}
              className="mt-8 flex flex-col sm:flex-row gap-3"
            >
              {actions}
            </motion.div>
          )}
        </div>

        <motion.div
          initial={{ opacity: 0, y: 24, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.7, delay: 0.15, ease: EASE }}
          className="lg:col-span-6"
        >
          {visual}
        </motion.div>
      </div>
    </section>
  )
}

/** Primary / secondary hero buttons. */
export const heroPrimary =
  'inline-flex items-center justify-center px-6 h-12 rounded-full text-sm font-medium text-white bg-graphite-ink hover:bg-charcoal-body transition-colors'
export const heroSecondary =
  'inline-flex items-center justify-center px-6 h-12 rounded-full text-sm font-medium text-graphite-ink bg-white border border-black/10 hover:bg-[#F1F8EF] transition-colors'
