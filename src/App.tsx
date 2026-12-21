import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { PublicReportPage } from './pages/PublicReportPage'
import { UnsubscribePage } from './pages/UnsubscribePage'
import { ClientsPage } from './pages/ClientsPage'
import { AnalyticsPage } from './pages/AnalyticsPage'
import { useEffect } from 'react'
import { CookieBanner } from '@/components/ui/CookieBanner'

// ── Scroll to top on every route change ──────────────────────────────────────
function ScrollToTop() {
  const { pathname, hash } = useLocation()
  useEffect(() => {
    if (hash) {
      // Merged pages link to sections (e.g. /about#contact); wait a frame for them to render.
      const id = hash.slice(1)
      const t = window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' }), 60)
      return () => window.clearTimeout(t)
    }
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
  }, [pathname, hash])
  return null
}
import { AppShell } from '@/components/layout/AppShell'
import { AuthGuard } from '@/components/layout/AuthGuard'
import { DashboardPage } from '@/pages/DashboardPage'
import { LeadDiscoveryPage } from '@/pages/LeadDiscoveryPage'
import { PipelinePage } from '@/pages/PipelinePage'
import { LeadsPage } from '@/pages/LeadsPage'
import { MessagesPage } from '@/pages/MessagesPage'
import { ProposalsPage } from '@/pages/ProposalsPage'
import { SettingsPage } from '@/pages/SettingsPage'
import { BillingPage } from '@/pages/BillingPage'
import { AdminDashboardPage } from '@/pages/AdminDashboardPage'
import { LandingPage } from '@/pages/LandingPage'
import { FeaturesPage } from '@/pages/FeaturesPage'
import { PricingPage } from '@/pages/PricingPage'
import { AboutPage } from '@/pages/AboutPage'
import { LoginPage } from '@/pages/LoginPage'
import { AdminLoginPage } from '@/pages/AdminLoginPage'
import { AdminShell } from '@/components/layout/AdminShell'
import { ForgotPasswordPage, ResetPasswordPage, VerifyEmailPage } from '@/pages/AuthFlowPages'
import { OnboardingPage } from '@/pages/OnboardingPage'
import { PrivacyPage, TermsPage, CookiePolicyPage, AcceptableUsePage } from '@/pages/LegalPages'
import { NotFoundPage, ErrorPage } from '@/pages/SystemPages'
import { ProfilePage } from '@/pages/ProfilePage'
import { useAppStore } from '@/store/useAppStore'

// Role Guard for Admin Panel
function AdminGuard({ children }: { children: React.ReactNode }) {
  const userRole = useAppStore((s) => s.userRole)
  if (userRole !== 'admin') {
    return <Navigate to="/app" replace />
  }
  return <>{children}</>
}

// Keeps administrators out of the workspace app: they land on the console.
function UserOnly({ children }: { children: React.ReactNode }) {
  const userRole = useAppStore((s) => s.userRole)
  if (userRole === 'admin') return <Navigate to="/admin" replace />
  return <>{children}</>
}

function App() {
  return (
    <Router>
      <ScrollToTop />
      <CookieBanner />
      <Routes>
        {/* ── Public marketing pages ─────────────────────────── */}
        <Route path="/" element={<LandingPage />} />
        <Route path="/features" element={<FeaturesPage />} />
        <Route path="/pricing" element={<PricingPage />} />
        <Route path="/about" element={<AboutPage />} />
        {/* Old pages, merged into the four above */}
        <Route path="/product" element={<Navigate to="/features" replace />} />
        <Route path="/solutions" element={<Navigate to="/features" replace />} />
        <Route path="/how-it-works" element={<Navigate to="/#how" replace />} />
        <Route path="/contact" element={<Navigate to="/about#contact" replace />} />
        <Route path="/faq" element={<Navigate to="/pricing#faq" replace />} />
        <Route path="/resources/*" element={<Navigate to="/" replace />} />

        {/* ── Auth & Onboarding pages ────────────────────────── */}
        <Route path="/login" element={<LoginPage initialMode="login" />} />
        <Route path="/login/admin" element={<AdminLoginPage />} />
        <Route path="/login/admin/*" element={<AdminLoginPage />} />
        <Route path="/sign-in" element={<LoginPage initialMode="login" />} />
        <Route path="/signin" element={<LoginPage initialMode="login" />} />
        <Route path="/signin/adminlog" element={<AdminLoginPage />} />
        <Route path="/signin/adminlog/*" element={<AdminLoginPage />} />
        <Route path="/sign-in/adminlog" element={<AdminLoginPage />} />
        <Route path="/sign-in/adminlog/*" element={<AdminLoginPage />} />
        <Route path="/signin/admin" element={<AdminLoginPage />} />
        <Route path="/signin/admin/*" element={<AdminLoginPage />} />
        <Route path="/sign-in/admin" element={<AdminLoginPage />} />
        <Route path="/sign-in/admin/*" element={<AdminLoginPage />} />
        <Route path="/signup" element={<LoginPage initialMode="signup" />} />
        <Route path="/sign-up" element={<LoginPage initialMode="signup" />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/verify-email" element={<VerifyEmailPage />} />
        <Route path="/onboarding" element={<OnboardingPage />} />

        {/* ── Legal pages ────────────────────────────────────── */}
        <Route path="/r/:leadId/:token" element={<PublicReportPage />} />
        <Route path="/u/:payload/:sig" element={<UnsubscribePage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/terms" element={<TermsPage />} />
        <Route path="/cookies" element={<CookiePolicyPage />} />
        <Route path="/acceptable-use" element={<AcceptableUsePage />} />

        {/* ── Protected app routes ───────────────────────────── */}
        <Route element={<AuthGuard />}>
          {/* The administrator console has its own layout. */}
          <Route path="/admin" element={<AdminGuard><AdminShell /></AdminGuard>}>
            <Route index element={<AdminDashboardPage />} />
            <Route path=":section" element={<AdminDashboardPage />} />
          </Route>
          {/* Administrators use the console, not the workspace app. */}
          <Route element={<UserOnly><AppShell /></UserOnly>}>
            <Route path="/app" element={<DashboardPage />} />
            <Route path="/app/discover" element={<LeadDiscoveryPage />} />
            <Route path="/app/pipeline" element={<PipelinePage />} />
            <Route path="/app/clients" element={<ClientsPage />} />
            <Route path="/app/results" element={<AnalyticsPage />} />
            <Route path="/app/leads" element={<LeadsPage />} />
            <Route path="/app/messages" element={<MessagesPage />} />
            <Route path="/app/proposals" element={<ProposalsPage />} />
            <Route path="/app/profile" element={<ProfilePage />} />
            <Route path="/app/market" element={<Navigate to="/app" replace />} />
            <Route path="/app/zones" element={<Navigate to="/app" replace />} />
            <Route path="/app/evaluation" element={<Navigate to="/app" replace />} />
            <Route path="/app/admin" element={<Navigate to="/admin" replace />} />
            <Route path="/app/settings" element={<SettingsPage />} />
            <Route path="/app/billing" element={<BillingPage />} />
          </Route>
        </Route>

        {/* Catch-all 404 */}
        <Route path="/500" element={<ErrorPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Router>
  )
}

export default App
