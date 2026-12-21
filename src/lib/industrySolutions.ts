/**
 * Software a business of a given type usually needs, beyond its website.
 *
 * The audit's "What to pitch" list only covers problems found on a website, so a
 * restaurant with no site got one suggestion ("Business website") and nothing about
 * ordering, reservations or a POS. This catalog fills that gap: for each business
 * type it lists the systems an agency can build, and marks each one against what we
 * actually know about this business:
 *
 *   gap      the website check looked for it and did not find it
 *   has      the website check found it, so it is not pitched
 *   unknown  nothing we can check (most back-office systems, or no website to read)
 *
 * Nothing here claims a business lacks something we could not see; `unknown` items
 * are worded as questions to ask the owner.
 */
import type { BusinessCategory, Lead } from '@/types'

export type SignalState = 'gap' | 'has' | 'unknown'

export interface IndustrySolution {
  id: string
  name: string
  /** One line: what it is, in the owner's terms. */
  pitch: string
  /** Why this kind of business in particular needs it. */
  why: string
  /** The main parts the agency would build. */
  includes: string[]
  size: 'Low' | 'Medium' | 'High'
  /** How it can be checked from the audit, if at all. */
  check?: 'booking' | 'ordering' | 'website' | 'social'
}

export interface RatedIndustrySolution extends IndustrySolution {
  state: SignalState
  /** What we saw, or the question to ask the owner. */
  evidence: string
}

const ONLINE_ORDERING: IndustrySolution = {
  id: 'online-ordering',
  name: 'Online ordering system',
  pitch: 'Customers order and pay from their phone, for pickup or delivery, without a call.',
  why: 'Phone orders get missed at busy hours, and delivery apps take a large cut of each order.',
  includes: ['Menu with photos and prices', 'Cart, pickup or delivery, online or cash payment', 'Order screen or WhatsApp alert for the kitchen', 'Order history and repeat-customer list'],
  size: 'Medium',
  check: 'ordering',
}

const BOOKING = (what: string, why: string): IndustrySolution => ({
  id: 'online-booking',
  name: `Online ${what} booking`,
  pitch: `Customers pick a free slot and book ${what === 'appointment' ? 'an appointment' : `a ${what}`} themselves, at any hour.`,
  why,
  includes: ['Live calendar of free slots', 'Booking from website, Google and Instagram', 'SMS / WhatsApp confirmation and reminder', 'No-show tracking'],
  size: 'Medium',
  check: 'booking',
})

const POS = (why: string): IndustrySolution => ({
  id: 'pos',
  name: 'Point of sale (POS) and billing',
  pitch: 'Fast billing at the counter with receipts, daily sales totals and stock that updates itself.',
  why,
  includes: ['Billing screen with receipt printing', 'Daily / monthly sales reports', 'Stock deducted on every sale', 'Staff logins'],
  size: 'Medium',
})

const INVENTORY = (why: string): IndustrySolution => ({
  id: 'inventory',
  name: 'Inventory and stock management',
  pitch: 'Know what is in stock, what is running low and what is about to expire.',
  why,
  includes: ['Item list with stock levels', 'Low-stock and expiry alerts', 'Supplier purchase orders', 'Stock value report'],
  size: 'Medium',
})

const ECOMMERCE: IndustrySolution = {
  id: 'online-store',
  name: 'Online store',
  pitch: 'Sell products online with delivery, so the shop earns outside opening hours.',
  why: 'Customers compare and buy online first; a shop with no catalog loses them to one that has one.',
  includes: ['Product catalog with photos and prices', 'Cart, checkout and cash-on-delivery or card', 'Order and delivery tracking', 'WhatsApp order alerts'],
  size: 'Medium',
  check: 'ordering',
}

const LOYALTY: IndustrySolution = {
  id: 'loyalty',
  name: 'Customer loyalty and offers',
  pitch: 'Points, stamps or member offers that bring regular customers back.',
  why: 'Repeat customers are cheaper to keep than new ones are to win.',
  includes: ['Customer list from phone numbers', 'Points or stamp card', 'Offer messages by WhatsApp / SMS', 'Birthday and win-back offers'],
  size: 'Low',
}

const WHATSAPP_CATALOG: IndustrySolution = {
  id: 'whatsapp-business',
  name: 'WhatsApp Business setup with catalog',
  pitch: 'A WhatsApp catalog, quick replies and an auto-greeting so enquiries get answered fast.',
  why: 'Most local customers message before they visit; slow or missed replies lose the sale.',
  includes: ['WhatsApp Business profile and catalog', 'Quick replies and away message', 'Click-to-chat link and QR code'],
  size: 'Low',
}

const SOCIAL: IndustrySolution = {
  id: 'social-presence',
  name: 'Instagram and Facebook presence',
  pitch: 'Active pages with photos, offers and reviews where local customers look first.',
  why: 'For local businesses, social pages often get more views than the website.',
  includes: ['Page setup and branding', 'Monthly post plan', 'Links to booking / ordering'],
  size: 'Low',
  check: 'social',
}

const WEBSITE: IndustrySolution = {
  id: 'website',
  name: 'Business website',
  pitch: 'A fast, mobile-friendly site with services, prices, location and contact buttons.',
  why: 'People search before they visit; with no site they only find the map pin, or a competitor.',
  includes: ['Mobile-friendly pages', 'Click-to-call and WhatsApp buttons', 'Google Maps and opening hours', 'Basic local SEO'],
  size: 'Medium',
  check: 'website',
}

export const INDUSTRY_CATALOG: Record<BusinessCategory, { label: string; solutions: IndustrySolution[] }> = {
  restaurant: {
    label: 'restaurant',
    solutions: [
      ONLINE_ORDERING,
      { id: 'qr-menu', name: 'QR code digital menu', pitch: 'Guests scan a code on the table to see the menu, and can order from it.', why: 'Printed menus go out of date with every price change; a QR menu is updated in a minute.', includes: ['Menu page with photos', 'QR codes per table', 'Optional order-from-table'], size: 'Low' },
      { ...BOOKING('table', 'Weekend and evening tables fill up; online reservations stop double bookings and empty no-show tables.'), name: 'Table reservations' },
      POS('Hand-written bills are slow at rush hour and make daily totals hard to check.'),
      { id: 'restaurant-management', name: 'Restaurant management system', pitch: 'Kitchen orders, tables, staff and stock in one system.', why: 'Owners lose track of food cost and wastage without a system that ties sales to stock.', includes: ['Kitchen order tickets', 'Table and waiter management', 'Ingredient stock and wastage', 'Sales and food-cost reports'], size: 'High' },
      LOYALTY,
    ],
  },
  cafe: {
    label: 'café',
    solutions: [
      ONLINE_ORDERING,
      { id: 'qr-menu', name: 'QR code digital menu', pitch: 'Guests scan to see the menu and order from the table.', why: 'Menus change often; a QR menu is updated instantly.', includes: ['Menu page with photos', 'QR codes per table'], size: 'Low' },
      POS('Quick counter billing matters most at the morning and evening rush.'),
      LOYALTY,
      SOCIAL,
    ],
  },
  bakery: {
    label: 'bakery',
    solutions: [
      { ...ONLINE_ORDERING, name: 'Online orders and custom cake booking', pitch: 'Customers order bakery items and book custom cakes with a date, design and advance payment.', includes: ['Product menu', 'Custom cake form with photo upload', 'Advance payment and pickup date', 'Order alerts'] },
      POS('Many small items a day make hand billing slow and error-prone.'),
      INVENTORY('Baked goods expire daily; tracking what sells avoids waste.'),
      LOYALTY,
    ],
  },
  catering: {
    label: 'catering business',
    solutions: [
      { id: 'event-booking', name: 'Event enquiry and booking system', pitch: 'Clients pick a date, guest count and menu package, and get a quote straight away.', why: 'Caterers lose bookings when quotes take a day of back-and-forth on the phone.', includes: ['Menu packages with per-head prices', 'Date availability calendar', 'Instant quote and advance payment', 'Event checklist'], size: 'Medium', check: 'booking' },
      WEBSITE,
      { id: 'menu-costing', name: 'Menu costing and order management', pitch: 'Know the real cost and profit of every event.', why: 'Ingredient prices change; without costing, events can lose money.', includes: ['Recipe costing', 'Event orders and staff schedule', 'Profit per event'], size: 'Medium' },
    ],
  },
  clinic: {
    label: 'clinic',
    solutions: [
      BOOKING('appointment', 'Patients call during busy hours and give up; online booking fills slots and reminders cut no-shows.'),
      { id: 'patient-records', name: 'Patient records (EMR) system', pitch: 'Patient history, prescriptions and visit notes in one place, found in seconds.', why: 'Paper files get lost and slow down every visit.', includes: ['Patient profiles and visit history', 'Digital prescriptions', 'Lab reports upload', 'Doctor and staff logins'], size: 'High' },
      { id: 'clinic-pharmacy', name: 'In-clinic pharmacy and stock', pitch: 'Medicines dispensed from the prescription, with stock and expiry tracked.', why: 'Clinics that dispense medicine lose money to expired and untracked stock.', includes: ['Stock and expiry alerts', 'Dispense from prescription', 'Billing and receipts'], size: 'Medium' },
      { id: 'patient-reminders', name: 'WhatsApp / SMS patient reminders', pitch: 'Automatic appointment, follow-up and medicine reminders.', why: 'Reminders reduce missed appointments and bring patients back for follow-ups.', includes: ['Appointment reminders', 'Follow-up visit reminders', 'Report-ready messages'], size: 'Low' },
      { id: 'telemedicine', name: 'Online consultation', pitch: 'Video or chat consultations with online payment.', why: 'Follow-ups and out-of-town patients can be seen without a visit.', includes: ['Video call booking', 'Online payment', 'E-prescription'], size: 'Medium' },
    ],
  },
  pharmacy: {
    label: 'pharmacy',
    solutions: [
      { ...INVENTORY('Expired and missing medicines cost money and customers; batch and expiry tracking prevents both.'), name: 'Pharmacy management system', includes: ['Medicine stock by batch and expiry', 'Low-stock and expiry alerts', 'Supplier orders', 'Sales and profit reports'] },
      POS('Fast billing with receipts and stock that updates on every sale.'),
      { ...ECOMMERCE, id: 'medicine-delivery', name: 'Online medicine orders with prescription upload', pitch: 'Customers upload a prescription or pick medicines and get them delivered.', includes: ['Product search', 'Prescription photo upload', 'Delivery and cash on delivery', 'WhatsApp order alerts'] },
      { id: 'refill-reminders', name: 'Refill reminders', pitch: 'Automatic messages when a regular customer\'s medicine is due.', why: 'Chronic-care customers are the most loyal; reminders keep them buying here.', includes: ['Customer medicine list', 'WhatsApp / SMS refill reminders'], size: 'Low' },
    ],
  },
  salon: {
    label: 'salon',
    solutions: [
      BOOKING('appointment', 'Clients book outside opening hours; without online booking they go where they can.'),
      { id: 'salon-management', name: 'Salon management system', pitch: 'Appointments, staff, services, commissions and product stock in one place.', why: 'Owners need to see which stylist and service earns the most.', includes: ['Staff calendars', 'Service menu and prices', 'Commission reports', 'Product stock'], size: 'Medium' },
      { id: 'packages-memberships', name: 'Packages and memberships', pitch: 'Sell bridal packages, monthly memberships and gift cards online.', why: 'Prepaid packages bring cash up front and repeat visits.', includes: ['Package pages with online payment', 'Membership tracking', 'Gift cards'], size: 'Medium' },
      LOYALTY,
      SOCIAL,
    ],
  },
  gym: {
    label: 'gym',
    solutions: [
      { id: 'membership-management', name: 'Membership management system', pitch: 'Members, fees, renewals and attendance tracked automatically.', why: 'Missed renewals and unpaid fees are the biggest leak for a gym.', includes: ['Member profiles and plans', 'Fee due and renewal reminders', 'Attendance check-in (QR / card)', 'Revenue reports'], size: 'Medium' },
      BOOKING('class', 'Class and personal-trainer slots fill up; booking stops overcrowding.'),
      { id: 'member-app', name: 'Member app / portal', pitch: 'Members see their plan, workouts, diet and payments on their phone.', why: 'Members who track progress stay longer.', includes: ['Workout and diet plans', 'Progress tracking', 'Online fee payment'], size: 'High' },
      SOCIAL,
    ],
  },
  retail: {
    label: 'shop',
    solutions: [ECOMMERCE, POS('Counter billing with stock that updates itself saves time and stops theft and errors.'), INVENTORY('Knowing what sells and what sits on the shelf decides what to reorder.'), WHATSAPP_CATALOG, LOYALTY],
  },
  electronics: {
    label: 'electronics shop',
    solutions: [
      ECOMMERCE,
      { ...INVENTORY('Phones and gadgets are high value; every unit should be tracked by serial / IMEI.'), name: 'Stock with serial / IMEI tracking', includes: ['Stock by model and serial / IMEI', 'Purchase and sale records', 'Low-stock alerts'] },
      { id: 'repair-tracking', name: 'Repair job tracking', pitch: 'Each repair gets a ticket; customers get a WhatsApp update when it is ready.', why: 'Repair shops lose time answering "is my phone ready?" calls.', includes: ['Repair tickets with status', 'Customer WhatsApp / SMS updates', 'Warranty records'], size: 'Medium' },
      POS('Fast billing with warranty info on the receipt.'),
    ],
  },
  jewellery: {
    label: 'jewellery shop',
    solutions: [
      { id: 'jewellery-catalog', name: 'Online catalog with live gold rate', pitch: 'Designs online with prices that follow the daily gold rate.', why: 'Buyers browse designs online before they visit.', includes: ['Design catalog with photos', 'Daily gold-rate pricing', 'Enquiry and appointment button'], size: 'Medium', check: 'ordering' },
      { ...INVENTORY('Each piece is high value; weight, purity and location must be tracked.'), name: 'Jewellery stock by weight and purity' },
      { id: 'custom-orders', name: 'Custom order tracking', pitch: 'Track custom orders from design to delivery, with advance payments.', why: 'Custom orders take weeks; customers want updates.', includes: ['Order stages', 'Advance and balance payments', 'Customer updates'], size: 'Medium' },
      WHATSAPP_CATALOG,
    ],
  },
  tailor: {
    label: 'tailor',
    solutions: [
      { id: 'tailor-orders', name: 'Order and measurement management', pitch: 'Customer measurements saved, orders tracked, and a WhatsApp message when the suit is ready.', why: 'Lost measurement slips and "is it ready?" calls cost time every day.', includes: ['Customer measurement profiles', 'Order and delivery dates', 'Ready-for-pickup WhatsApp alerts', 'Advance payments'], size: 'Medium' },
      BOOKING('fitting', 'Fittings booked online avoid crowded counters before Eid and weddings.'),
      WHATSAPP_CATALOG,
    ],
  },
  auto_service: {
    label: 'auto workshop',
    solutions: [
      BOOKING('service', 'Customers book a service slot instead of waiting at the workshop.'),
      { id: 'job-cards', name: 'Job cards and service history', pitch: 'Every car\'s service history, parts and bills in one place.', why: 'Service history builds trust and brings customers back.', includes: ['Digital job cards', 'Parts and labour billing', 'Service history by number plate', 'Next-service reminders'], size: 'Medium' },
      INVENTORY('Spare parts tie up cash; tracking stops over-buying and missing parts.'),
    ],
  },
  real_estate: {
    label: 'real estate agency',
    solutions: [
      { id: 'property-listings', name: 'Property listings website', pitch: 'Searchable listings with photos, maps and an enquiry button on each property.', why: 'Buyers search online; listings only on classifieds sites belong to someone else.', includes: ['Property search and filters', 'Photo galleries and maps', 'Enquiry and WhatsApp buttons'], size: 'Medium', check: 'website' },
      { id: 'real-estate-crm', name: 'Real estate CRM', pitch: 'Every enquiry, follow-up and site visit tracked, so no buyer is forgotten.', why: 'Deals are lost when enquiries sit in WhatsApp without a follow-up.', includes: ['Lead capture from all portals', 'Follow-up reminders', 'Site visit scheduling', 'Deal pipeline'], size: 'Medium' },
      SOCIAL,
    ],
  },
}

const GENERIC: { label: string; solutions: IndustrySolution[] } = {
  label: 'business',
  solutions: [WEBSITE, WHATSAPP_CATALOG, SOCIAL],
}

export function catalogFor(category: string | undefined) {
  return INDUSTRY_CATALOG[category as BusinessCategory] ?? GENERIC
}

/**
 * Rates each catalog item for this business. Items the audit confirms they already
 * have are dropped; confirmed gaps come first.
 */
export function industrySolutionsFor(lead: Lead): RatedIndustrySolution[] {
  const audit = lead.audit
  const hasSite = !!(lead.websiteUrl || lead.website)
  const siteChecked = !!audit && audit.websiteExists === 'detected'
  const hasSocial = !!lead.socialLinks && Object.keys(lead.socialLinks).length > 0

  const rate = (s: IndustrySolution): RatedIndustrySolution => {
    const ask = `Ask the owner how they handle this today.`
    switch (s.check) {
      case 'website':
        if (hasSite) return { ...s, state: 'has', evidence: 'They have a website.' }
        return { ...s, state: audit ? 'gap' : 'unknown', evidence: audit ? 'No website was found for this business.' : 'No website on record yet; run the check to confirm.' }
      case 'booking':
      case 'ordering': {
        const status = s.check === 'booking' ? audit?.bookingDetected : audit?.orderingDetected
        const word = s.check === 'booking' ? 'online booking' : 'online ordering'
        if (siteChecked && status === 'detected') return { ...s, state: 'has', evidence: `Their website already has ${word}.` }
        if (siteChecked && status === 'not_detected') return { ...s, state: 'gap', evidence: `We checked their website and found no ${word}.` }
        if (audit && !hasSite) return { ...s, state: 'gap', evidence: `No website, so customers have no way to use ${word}.` }
        return { ...s, state: 'unknown', evidence: `Not checked yet. ${ask}` }
      }
      case 'social':
        if (hasSocial) return { ...s, state: 'has', evidence: 'Social pages were found.' }
        return { ...s, state: audit ? 'gap' : 'unknown', evidence: audit ? 'No Instagram or Facebook page was found.' : `Not checked yet. ${ask}` }
      default:
        return { ...s, state: 'unknown', evidence: `Can't be seen from outside. ${ask}` }
    }
  }

  const order: Record<SignalState, number> = { gap: 0, unknown: 1, has: 2 }
  return catalogFor(lead.category)
    .solutions.map(rate)
    .filter((s) => s.state !== 'has')
    .sort((a, b) => order[a.state] - order[b.state])
}

/** Names for catalog ids that appear under several business types with different titles. */
const GENERIC_NAMES: Record<string, string> = {
  'online-booking': 'Online booking / reservations',
  inventory: 'Inventory and stock management',
  'online-ordering': 'Online ordering system',
  'qr-menu': 'QR code digital menu',
}

/** Every distinct system in the catalog, for the agency to say which it builds. */
export function allCatalogSystems(): { id: string; name: string }[] {
  const seen = new Map<string, string>()
  for (const { solutions } of [...Object.values(INDUSTRY_CATALOG), GENERIC]) {
    for (const sol of solutions) if (!seen.has(sol.id)) seen.set(sol.id, GENERIC_NAMES[sol.id] ?? sol.name)
  }
  return [...seen].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name))
}
