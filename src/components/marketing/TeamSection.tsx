import { useState } from 'react'
import { motion } from 'framer-motion'

/**
 * The team behind ClientPilot.
 *
 * Photos are read from /public/team/<photo>. LinkedIn does not allow its
 * profile images to be embedded or downloaded without signing in, so drop
 * each person's picture into public/team/ with the file name below. Until a
 * file is there, the card shows a plain profile placeholder with initials.
 */
const TEAM = [
  {
    name: 'Muhammad Rehan Hussain',
    role: 'Team Lead · Backend Engineer',
    bio: 'Leads the project and builds the API, database, authentication and the AI audit pipeline.',
    linkedin: 'https://www.linkedin.com/in/rehancodeofficial/',
    photo: 'rehan.jpg',
  },
  {
    name: 'Wajiha Zehra',
    role: 'Project Manager · Frontend Engineer',
    bio: 'Plans the roadmap and builds the web app — the dashboard, pipeline and every screen users touch.',
    linkedin: 'https://www.linkedin.com/in/wajihazehradev/',
    photo: 'wajiha.jpg',
  },
  {
    name: 'Laiba Irshad',
    role: 'UI/UX Designer · QA',
    bio: 'Designs the interface and user flows, and tests each release before it ships.',
    linkedin: 'https://www.linkedin.com/in/laiba-irshad-63117731b',
    photo: 'laiba.jpg',
  },
  {
    name: 'Muhammad Umer',
    role: 'Data & AI Engineer',
    bio: 'Works on business discovery, website scoring and the prompts behind outreach and proposals.',
    linkedin: 'https://www.linkedin.com/in/muhammad-umer-7b3ba32b1/',
    photo: 'umer.jpg',
  },
]

function initials(name: string) {
  const parts = name.split(' ').filter(Boolean)
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
}

function Avatar({ name, photo }: { name: string; photo: string }) {
  const [failed, setFailed] = useState(false)
  if (failed) {
    return (
      <div className="w-full aspect-square rounded-2xl bg-[#E6EEE8] flex flex-col items-center justify-center overflow-hidden">
        {/* Plain profile placeholder: head and shoulders drawn with CSS shapes */}
        <div className="w-[34%] aspect-square rounded-full bg-[#C9D6CD] mt-[14%]" />
        <div className="w-[64%] aspect-[2/1] rounded-t-full bg-[#C9D6CD] mt-[6%]" />
        <span className="sr-only">{initials(name)}</span>
      </div>
    )
  }
  return (
    <img
      src={`/team/${photo}`}
      alt={name}
      onError={() => setFailed(true)}
      className="w-full aspect-square rounded-2xl object-cover bg-[#E6EEE8]"
    />
  )
}

export function TeamSection() {
  return (
    <section id="team" className="py-20 bg-white border-b border-black/10">
      <div className="max-w-300 mx-auto px-4 sm:px-6">
        <div className="max-w-2xl mb-12">
          <span className="text-xs font-mono text-ash-subheading uppercase block mb-3">The team</span>
          <h2 className="text-3xl sm:text-4xl font-normal text-charcoal-body font-heading tracking-tight">
            Four people building ClientPilot.
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {TEAM.map((m, i) => (
            <motion.article
              key={m.name}
              initial={{ opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.5, delay: i * 0.06 }}
              className="flex flex-col"
            >
              <Avatar name={m.name} photo={m.photo} />
              <h3 className="mt-4 text-lg font-heading text-graphite-ink leading-snug">{m.name}</h3>
              <p className="text-sm font-semibold text-[#15803D]">{m.role}</p>
              <p className="mt-2 text-sm text-slate-caption leading-relaxed flex-1">{m.bio}</p>
              <a
                href={m.linkedin}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 text-sm font-semibold text-graphite-ink underline underline-offset-4 decoration-black/20 hover:decoration-[#3FCB2A]"
              >
                LinkedIn
              </a>
            </motion.article>
          ))}
        </div>
      </div>
    </section>
  )
}
