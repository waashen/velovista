import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Bluetooth,
  CheckCircle2,
  Copy,
  Download,
  Gauge,
  Laptop,
  Play,
  ShieldCheck,
  Sparkles,
  Youtube,
  Zap,
} from 'lucide-react';
import {
  isWebBluetoothSupported,
  submitWaitlistSignup,
  trackFunnelEvent,
} from '../services/opsClient';
import { usePwaInstall } from '../hooks/usePwaInstall';
import { TurnstileField } from '../components/TurnstileField';

interface LandingPageProps {
  onNavigate: (to: string) => void;
}

export function LandingPage({ onNavigate }: LandingPageProps) {
  const bleSupported = isWebBluetoothSupported();
  const pwa = usePwaInstall();

  const [mobileEmail, setMobileEmail] = useState('');
  const [mobileStatus, setMobileStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [mobileSubmitting, setMobileSubmitting] = useState(false);
  const [mobileTurnstileToken, setMobileTurnstileToken] = useState('');
  const [mobileTurnstileReset, setMobileTurnstileReset] = useState(0);
  const [copiedLink, setCopiedLink] = useState(false);

  const [waitlistEmail, setWaitlistEmail] = useState('');
  const [waitlistStatus, setWaitlistStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null,
  );
  const [waitlistSubmitting, setWaitlistSubmitting] = useState(false);
  const [waitlistTurnstileToken, setWaitlistTurnstileToken] = useState('');
  const [waitlistTurnstileReset, setWaitlistTurnstileReset] = useState(0);

  const handleMobileTurnstileToken = useCallback((token: string) => {
    setMobileTurnstileToken(token);
  }, []);

  const handleWaitlistTurnstileToken = useCallback((token: string) => {
    setWaitlistTurnstileToken(token);
  }, []);

  useEffect(() => {
    trackFunnelEvent('landing_view', { bleSupported }, { oncePerSessionKey: 'landing' });
  }, [bleSupported]);

  const handleLinkClick = (to: string) => (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    onNavigate(to);
  };

  const handleCopyLaptopLink = async () => {
    try {
      await navigator.clipboard.writeText('https://velotorq.com/app');
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      setMobileStatus({
        kind: 'err',
        text: 'Copy failed — visit https://velotorq.com/app on your laptop browser.',
      });
    }
  };

  const handleMobileEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMobileStatus(null);
    setMobileSubmitting(true);
    const res = await submitWaitlistSignup({
      email: mobileEmail,
      source: 'mobile_laptop_link',
      bleSupported,
      turnstileToken: mobileTurnstileToken || undefined,
    });
    setMobileSubmitting(false);
    setMobileTurnstileToken('');
    setMobileTurnstileReset((v) => v + 1);

    if (!res.ok) {
      setMobileStatus({ kind: 'err', text: res.error ?? 'Could not send link right now.' });
      return;
    }

    trackFunnelEvent('email_to_laptop', { emailed: res.emailed });
    setMobileEmail('');
    setMobileStatus({
      kind: 'ok',
      text: res.emailed
        ? 'Sent! Check your inbox on your laptop and open in Chrome, Edge, or Brave.'
        : 'Saved! Email delivery is warming up — you can also copy velotorq.com/app above.',
    });
  };

  const handleWaitlistSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setWaitlistStatus(null);
    setWaitlistSubmitting(true);
    const res = await submitWaitlistSignup({
      email: waitlistEmail,
      source: 'beta_waitlist',
      bleSupported,
      turnstileToken: waitlistTurnstileToken || undefined,
    });
    setWaitlistSubmitting(false);
    setWaitlistTurnstileToken('');
    setWaitlistTurnstileReset((v) => v + 1);

    if (!res.ok) {
      setWaitlistStatus({ kind: 'err', text: res.error ?? 'Could not save your email.' });
      return;
    }

    trackFunnelEvent('waitlist_signup', { emailed: res.emailed });
    setWaitlistEmail('');
    setWaitlistStatus({
      kind: 'ok',
      text: res.emailed
        ? "You're on the list! Check your inbox for your beta link."
        : "You're on the Beta & Founding Rider list — we'll email you when new routes & Pro launch.",
    });
  };

  return (
    <div className="vt-page">
      <div className="vt-beta-banner">
        Free Beta — <strong>Grimsel Pass is Free Forever.</strong> New curated routes &amp; Pro
        features launching soon.
      </div>

      <header className="vt-nav">
        <a href="/" className="vt-brand" onClick={handleLinkClick('/')}>
          <span className="vt-brand-mark">V</span>
          <span>VeloTorq</span>
        </a>

        <nav className="vt-nav-links" aria-label="Primary navigation">
          <a href="#features" className="vt-nav-link">
            Features
          </a>
          <a href="#pricing" className="vt-nav-link">
            Free vs Pro
          </a>
          <a href="/privacy" className="vt-nav-link" onClick={handleLinkClick('/privacy')}>
            Privacy
          </a>
          <a
            href="/app"
            className="vt-btn vt-btn-primary vt-btn-sm"
            onClick={handleLinkClick('/app')}
          >
            Launch Cockpit
          </a>
        </nav>
      </header>

      <main className="vt-container">
        <section className="vt-hero">
          <div>
            <div className="vt-badge-row">
              <span className="vt-badge">
                <Bluetooth size={13} /> Chrome · Edge · Brave · Bluetooth FTMS
              </span>
              <span className="vt-badge emerald">
                <Zap size={13} /> &lt;10s Browser Launch
              </span>
            </div>

            <h1>Indoor training without the 20&nbsp;GB bloat or $20/mo tax.</h1>
            <p className="vt-hero-lead">
              VeloTorq is a lightweight, solo-first smart-trainer cockpit in your browser. Pair
              any Bluetooth FTMS trainer for realistic physics, 24-speed virtual shifting,
              real-terrain Grimsel Pass, and YouTube ERG workouts—zero proprietary hardware needed.
            </p>

            {bleSupported ? (
              <div className="vt-cta-group">
                <a
                  href="/app"
                  className="vt-btn vt-btn-primary"
                  onClick={handleLinkClick('/app')}
                >
                  Launch Cockpit <ArrowRight size={16} />
                </a>
                <a
                  href="/app"
                  className="vt-btn vt-btn-outline"
                  onClick={handleLinkClick('/app')}
                >
                  <Laptop size={15} /> Try Desk Simulator (no trainer needed)
                </a>
                {pwa.canInstall && (
                  <button
                    type="button"
                    className="vt-btn vt-btn-outline"
                    onClick={() => void pwa.promptInstall()}
                  >
                    <Download size={15} /> Install App
                  </button>
                )}
              </div>
            ) : (
              <div className="vt-mobile-card">
                <p className="vt-mobile-note">
                  <strong>Heads up:</strong> Bluetooth smart-trainer pairing requires desktop{' '}
                  <strong>Chrome, Edge, or Brave</strong> (iOS, Safari, and Firefox do not support
                  Web Bluetooth). Email the link to your pain-cave laptop or preview Desk Simulator:
                </p>

                <form className="vt-form-row" onSubmit={(e) => void handleMobileEmailSubmit(e)}>
                  <input
                    type="email"
                    className="vt-input"
                    placeholder="you@example.com"
                    value={mobileEmail}
                    onChange={(e) => setMobileEmail(e.target.value)}
                    aria-label="Email address to send VeloTorq laptop link"
                    required
                  />
                  <button
                    type="submit"
                    className="vt-btn vt-btn-primary"
                    disabled={mobileSubmitting}
                  >
                    {mobileSubmitting ? 'Sending…' : 'Email Link to Laptop'}
                  </button>
                </form>
                <TurnstileField
                  action="waitlist"
                  resetKey={mobileTurnstileReset}
                  onTokenChange={handleMobileTurnstileToken}
                />

                {mobileStatus && (
                  <p
                    className={`vt-form-status ${mobileStatus.kind === 'ok' ? 'ok' : 'err'}`}
                    role="status"
                  >
                    {mobileStatus.text}
                  </p>
                )}

                <div className="vt-cta-group">
                  <button
                    type="button"
                    className="vt-btn vt-btn-outline vt-btn-sm"
                    onClick={() => void handleCopyLaptopLink()}
                  >
                    <Copy size={14} /> {copiedLink ? 'Copied velotorq.com/app' : 'Copy Laptop Link'}
                  </button>
                  <a
                    href="/app"
                    className="vt-btn vt-btn-outline vt-btn-sm"
                    onClick={handleLinkClick('/app')}
                  >
                    <Play size={14} /> Preview Desk Simulator
                  </a>
                </div>
              </div>
            )}
          </div>

          <div className="vt-preview-card" aria-label="VeloTorq cockpit preview">
            <div className="vt-preview-screen">
              <div>
                <div className="vt-preview-kicker">LIVE COCKPIT PREVIEW · 45S DEMO COMING SOON</div>
                <h2 className="vt-preview-title">Grimsel Pass — Swiss Alps</h2>
                <p className="vt-preview-sub">
                  Real-DEM elevation, rigged 3D rider biomechanics, HoloReplay PB ghost, and
                  official YouTube workout mode—running smoothly right in a browser tab.
                </p>
              </div>
              <div className="vt-preview-metrics">
                <div className="vt-metric-chip">
                  <strong>242 W</strong>
                  <span>ERG / SIM</span>
                </div>
                <div className="vt-metric-chip">
                  <strong>24 SPD</strong>
                  <span>VIRT SHIFT</span>
                </div>
                <div className="vt-metric-chip">
                  <strong>.FIT</strong>
                  <span>STRAVA READY</span>
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12.5, color: '#94a3b8' }}>
              <span>Works with Wahoo, Tacx, Elite, Saris, Zwift Hub</span>
              <span style={{ color: '#6ee7b7', fontWeight: 700 }}>Local-first</span>
            </div>
          </div>
        </section>

        <section id="features" className="vt-section">
          <h2 className="vt-section-title">Built around 5 core values</h2>
          <p className="vt-section-sub">
            No MMO lobbies, no forced social feeds, and no 5–20&nbsp;GB updates right before your
            workout.
          </p>
          <div className="vt-pillars-grid">
            <article className="vt-card">
              <div className="vt-card-icon">
                <Zap size={18} />
              </div>
              <h3>10-Second Launch</h3>
              <p>
                Open Chrome, pair your trainer, and start pedaling in seconds—even on an older
                pain-cave laptop.
              </p>
            </article>
            <article className="vt-card">
              <div className="vt-card-icon">
                <ShieldCheck size={18} />
              </div>
              <h3>Personal Sanctuary</h3>
              <p>
                Local-first solo riding with IndexedDB persistence, crash recovery, and your own PB
                HoloReplay ghost.
              </p>
            </article>
            <article className="vt-card">
              <div className="vt-card-icon">
                <Gauge size={18} />
              </div>
              <h3>Serious Physics &amp; Shifting</h3>
              <p>
                Air-density &amp; CdA physics, ERG cadence relief, and native 24-speed virtual
                shifting with zero proprietary hardware.
              </p>
            </article>
            <article className="vt-card">
              <div className="vt-card-icon">
                <Youtube size={18} />
              </div>
              <h3>Watch &amp; Train + 3D</h3>
              <p>
                Pair structured workouts with official clickable 1.0× YouTube playback or real-DEM
                3D mountain climbs.
              </p>
            </article>
            <article className="vt-card">
              <div className="vt-card-icon">
                <Activity size={18} />
              </div>
              <h3>Zero Lock-In</h3>
              <p>
                Full .FIT/.TCX export, JSON backups, optional 1-click Strava upload, and fair
                pause-anytime pricing ahead.
              </p>
            </article>
          </div>
        </section>

        <section id="pricing" className="vt-section">
          <h2 className="vt-section-title">Free Forever vs. VeloTorq Pro</h2>
          <p className="vt-section-sub">
            Right now we&apos;re in Free Beta validating Bluetooth smart trainers across riders.
            Paid Pro plans launch later in Stage 2 (US-only initially, pause anytime for summer).
          </p>
          <div className="vt-table-wrap">
            <table className="vt-table">
              <thead>
                <tr>
                  <th>Feature</th>
                  <th>Free Forever ($0)</th>
                  <th>Pro (Stage 2 · Planned $4.99/mo · $49/yr)</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Bluetooth FTMS, Power, HR &amp; Desk Sim</td>
                  <td>
                    <CheckCircle2 size={14} style={{ color: '#10b981', verticalAlign: -2 }} /> Full
                    access
                  </td>
                  <td>Same</td>
                </tr>
                <tr>
                  <td>Physics &amp; 24-Speed Virtual Shifting</td>
                  <td>Full engine + HoloReplay ghost</td>
                  <td>Same</td>
                </tr>
                <tr>
                  <td>Curated 3D Routes</td>
                  <td>Grimsel Pass (Free Forever)</td>
                  <td>Full curated route library + regular drops</td>
                </tr>
                <tr>
                  <td>YouTube Watch &amp; Train</td>
                  <td>Standard 1.0× playback + official clickable controls</td>
                  <td>Slim 64&nbsp;px Watch &amp; Train ERG bar, local video &amp; .GPX</td>
                </tr>
                <tr>
                  <td>Workouts &amp; Analytics</td>
                  <td>Starter workouts + FTP Test</td>
                  <td>Full 30–90m catalog, .zwo/.mrc import &amp; NP/IF/TSS</td>
                </tr>
                <tr>
                  <td>Activity Exports &amp; Strava</td>
                  <td>Manual .FIT &amp; .TCX downloads + JSON backups</td>
                  <td>1-click Strava upload (once Standard Tier approved)</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section className="vt-section">
          <div className="vt-waitlist-box">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#38bdf8', fontSize: 12, fontWeight: 800, letterSpacing: '0.08em' }}>
              <Sparkles size={14} /> BETA &amp; FOUNDING RIDER LIST
            </div>
            <h2>Get early access to new routes &amp; the Founding Rider Pass</h2>
            <p>
              Join our quiet beta list to get notified when new curated climbs, Slim Watch &amp;
              Train ERG mode, and the capped Founding Rider Pass ($79 one-time) open up.
            </p>
            <form className="vt-form-row" onSubmit={(e) => void handleWaitlistSubmit(e)}>
              <input
                type="email"
                className="vt-input"
                placeholder="you@example.com"
                value={waitlistEmail}
                onChange={(e) => setWaitlistEmail(e.target.value)}
                aria-label="Email address for VeloTorq beta waitlist"
                required
              />
              <button
                type="submit"
                className="vt-btn vt-btn-primary"
                disabled={waitlistSubmitting}
              >
                {waitlistSubmitting ? 'Joining…' : 'Join Beta Waitlist'}
              </button>
            </form>
            <TurnstileField
              action="waitlist"
              resetKey={waitlistTurnstileReset}
              onTokenChange={handleWaitlistTurnstileToken}
            />
            {waitlistStatus && (
              <p
                className={`vt-form-status ${waitlistStatus.kind === 'ok' ? 'ok' : 'err'}`}
                role="status"
              >
                {waitlistStatus.text}
              </p>
            )}
          </div>
        </section>
      </main>

      <footer className="vt-footer">
        <div>© {new Date().getFullYear()} VeloTorq · Built for solo indoor cyclists</div>
        <div className="vt-footer-links">
          <a href="/app" onClick={handleLinkClick('/app')}>
            Launch Cockpit
          </a>
          <a href="/privacy" onClick={handleLinkClick('/privacy')}>
            Privacy Policy
          </a>
          <a href="/terms" onClick={handleLinkClick('/terms')}>
            Terms &amp; Refund Policy
          </a>
          <a href="mailto:support@velotorq.com">support@velotorq.com</a>
        </div>
      </footer>
    </div>
  );
}
