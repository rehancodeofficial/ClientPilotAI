import { motion } from 'framer-motion'

type Variant = 'hello' | 'back'

/**
 * A friendly cartoon on the sign-in / sign-up panel. Two different moods:
 *  - hello (sign-up): green shirt, hops with excitement, waves fast, confetti pops.
 *  - back  (sign-in): violet shirt, rises into view, sways and waves slowly, a heart floats up.
 */
export function WavingBuddy({ variant }: { variant: Variant }) {
  const hello = variant === 'hello'
  const shirt = hello ? '#3FCB2A' : '#8B7BFF'
  const greeting = hello ? 'Hello there!' : 'Welcome back!'

  return (
    <motion.div
      key={variant}
      className="flex items-end gap-2"
      initial={hello ? { opacity: 0, scale: 0.6 } : { opacity: 0, y: 80 }}
      animate={hello ? { opacity: 1, scale: 1 } : { opacity: 1, y: 0 }}
      transition={hello ? { type: 'spring', stiffness: 220, damping: 12 } : { duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
    >
      <motion.svg
        viewBox="0 0 240 260"
        width="260"
        height="282"
        className="overflow-visible shrink-0"
        aria-hidden="true"
        animate={hello ? { y: [0, -22, 0, 0] } : { rotate: [-3, 3, -3] }}
        style={{ transformOrigin: '110px 250px' }}
        transition={
          hello
            ? { duration: 1.2, repeat: Infinity, times: [0, 0.3, 0.6, 1], ease: 'easeOut' }
            : { duration: 3.2, repeat: Infinity, ease: 'easeInOut' }
        }
      >
        {/* Confetti (hello) */}
        {hello &&
          [
            [40, 70, '#FFD23F'], [196, 40, '#FF7AA2'], [24, 150, '#4ADE36'], [212, 170, '#7CC6FF'], [70, 30, '#FF7AA2'],
          ].map(([x, y, c], i) => (
            <motion.circle
              key={i}
              cx={x as number}
              cy={y as number}
              r="5"
              fill={c as string}
              animate={{ opacity: [0, 1, 0], y: [0, -14, -24] }}
              transition={{ duration: 1.4, repeat: Infinity, delay: i * 0.25 }}
            />
          ))}

        {/* Floating heart (back) */}
        {!hello && (
          <motion.path
            d="M200 70 C200 62 210 60 213 67 C216 60 226 62 226 70 C226 80 213 88 213 88 C213 88 200 80 200 70 Z"
            fill="#FF7AA2"
            animate={{ opacity: [0, 1, 0], y: [10, -10, -30] }}
            transition={{ duration: 2.6, repeat: Infinity, ease: 'easeOut' }}
          />
        )}

        {/* Body */}
        <path d="M58 250 C58 190 76 160 110 160 C144 160 162 190 162 250 Z" fill={shirt} />
        <path d="M92 168 L110 196 L128 168" fill="none" stroke="#0F1A14" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" opacity="0.25" />

        {/* Resting arm */}
        <path d="M66 200 C52 214 50 230 58 240" fill="none" stroke={shirt} strokeWidth="18" strokeLinecap="round" />
        <circle cx="58" cy="240" r="10" fill="#FFD7B5" />

        {/* Waving arm — rotates about the shoulder */}
        <motion.g
          style={{ transformOrigin: '150px 188px' }}
          animate={{ rotate: hello ? [0, -32, 10, -32, 10, 0] : [0, -18, 0] }}
          transition={
            hello
              ? { duration: 1, repeat: Infinity, repeatDelay: 0.2, ease: 'easeInOut' }
              : { duration: 1.8, repeat: Infinity, repeatDelay: 0.6, ease: 'easeInOut' }
          }
        >
          <path d="M150 188 C172 172 184 150 186 124" fill="none" stroke={shirt} strokeWidth="18" strokeLinecap="round" />
          <circle cx="186" cy="118" r="13" fill="#FFD7B5" />
          <path d="M178 108 L176 100 M186 105 L186 96 M194 108 L197 100" stroke="#FFD7B5" strokeWidth="5" strokeLinecap="round" />
        </motion.g>

        {/* Neck + head */}
        <rect x="100" y="146" width="20" height="18" rx="6" fill="#F4C29C" />
        <circle cx="110" cy="108" r="48" fill="#FFD7B5" />
        <path d="M64 102 C62 66 88 52 112 54 C140 56 160 74 156 104 C146 84 128 78 110 80 C92 80 76 88 64 102 Z" fill="#6B3F24" />
        <circle cx="62" cy="112" r="8" fill="#F4C29C" />
        <circle cx="158" cy="112" r="8" fill="#F4C29C" />

        {/* Eyes: open + blinking on hello, happy closed arcs on back */}
        {hello ? (
          <motion.g
            style={{ transformOrigin: '110px 108px' }}
            animate={{ scaleY: [1, 1, 0.1, 1, 1] }}
            transition={{ duration: 3.2, repeat: Infinity, times: [0, 0.9, 0.93, 0.96, 1] }}
          >
            <circle cx="92" cy="108" r="6" fill="#0F1A14" />
            <circle cx="128" cy="108" r="6" fill="#0F1A14" />
            <circle cx="94" cy="106" r="2" fill="#fff" />
            <circle cx="130" cy="106" r="2" fill="#fff" />
          </motion.g>
        ) : (
          <g fill="none" stroke="#0F1A14" strokeWidth="4" strokeLinecap="round">
            <path d="M85 110 C89 103 95 103 99 110" />
            <path d="M121 110 C125 103 131 103 135 110" />
          </g>
        )}

        <circle cx="82" cy="124" r="7" fill="#FF9AA8" opacity="0.6" />
        <circle cx="138" cy="124" r="7" fill="#FF9AA8" opacity="0.6" />

        {hello ? (
          <>
            <path d="M96 128 C102 140 118 140 124 128 Z" fill="#0F1A14" />
            <path d="M102 134 C106 138 114 138 118 134" fill="#FF7A8A" />
          </>
        ) : (
          <path d="M98 128 C104 134 116 134 122 128" fill="none" stroke="#0F1A14" strokeWidth="4" strokeLinecap="round" />
        )}
      </motion.svg>

      {/* Speech bubble */}
      <motion.div
        initial={{ opacity: 0, scale: 0.5 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ type: 'spring', stiffness: 260, damping: 14, delay: 0.5 }}
        className="mb-56 -ml-6 origin-bottom-left whitespace-nowrap rounded-2xl rounded-bl-sm bg-white px-4 py-2.5 text-graphite-ink text-lg font-heading shadow-xl"
      >
        {greeting}
      </motion.div>
    </motion.div>
  )
}
