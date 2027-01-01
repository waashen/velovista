interface LegalPageProps {
  kind: 'privacy' | 'terms';
  onNavigate: (to: string) => void;
}

export function LegalPage({ kind, onNavigate }: LegalPageProps) {
  const handleLinkClick = (to: string) => (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    onNavigate(to);
  };

  return (
    <div className="vt-page">
      <header className="vt-nav">
        <a href="/" className="vt-brand" onClick={handleLinkClick('/')}>
          <span className="vt-brand-mark">V</span>
          <span>VeloTorq</span>
        </a>

        <nav className="vt-nav-links" aria-label="Legal navigation">
          <a href="/" className="vt-nav-link" onClick={handleLinkClick('/')}>
            Home
          </a>
          <a href="/privacy" className="vt-nav-link" onClick={handleLinkClick('/privacy')}>
            Privacy
          </a>
          <a href="/terms" className="vt-nav-link" onClick={handleLinkClick('/terms')}>
            Terms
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

      <main className="vt-legal-wrap">
        {kind === 'privacy' ? (
          <article className="vt-legal-card">
            <h1>Privacy Policy</h1>
            <p className="vt-legal-updated">Last updated: December 31, 2026</p>

            <p>
              VeloTorq (<a href="https://velotorq.com">velotorq.com</a>) is designed as a{' '}
              <strong>local-first</strong> indoor cycling web application. We collect the minimum
              information needed to operate optional integrations and improve smart-trainer
              compatibility.
            </p>

            <h2>1. Local-First Ride &amp; Profile Storage</h2>
            <p>
              Your ride history, GPS/elevation samples, power/cadence/heart-rate telemetry, FTP,
              body-fit settings, Garage loadout, and crash-recovery checkpoints are stored{' '}
              <strong>locally inside your browser</strong> using IndexedDB and{' '}
              <code>localStorage</code>. You can export your rides as <code>.FIT</code>,{' '}
              <code>.TCX</code>, or JSON backups and delete them locally at any time.
            </p>

            <h2>2. Strava API Data Handling</h2>
            <ul>
              <li>
                <strong>Scope:</strong> VeloTorq requests only the <code>activity:write</code>{' '}
                permission so you can upload VirtualRide <code>.FIT</code> files when you click
                &ldquo;Upload to Strava.&rdquo;
              </li>
              <li>
                <strong>Zero server-side token storage:</strong> Your Strava OAuth tokens are
                exchanged statelessly through VeloTorq&apos;s Cloudflare Worker proxy and stored
                only inside your own browser&apos;s <code>localStorage</code>. Our servers never
                store your Strava tokens or activity files.
              </li>
              <li>
                <strong>Revocation &amp; deletion (within 48 hours):</strong> Clicking
                &ldquo;Disconnect Strava&rdquo; immediately revokes and deletes your local Strava
                tokens. Any revoked or expired session (HTTP 401) is automatically cleared from
                your browser immediately upon detection (well within Strava&apos;s 48-hour max
                revocation window).
              </li>
              <li>
                <strong>No third-party sharing or AI training:</strong> Strava data is never sold,
                shared with advertisers, or used to train AI/ML models.
              </li>
            </ul>

            <h2>3. YouTube Embedded Player</h2>
            <p>
              When you choose to load a YouTube video inside VeloTorq, your browser connects
              directly to YouTube&apos;s official embedded player (
              <code>youtube.com/embed</code>). YouTube and Google may set cookies and process usage
              data under{' '}
              <a
                href="https://policies.google.com/privacy"
                target="_blank"
                rel="noopener noreferrer"
              >
                Google&apos;s Privacy Policy
              </a>{' '}
              and YouTube&apos;s Terms of Service. Official player controls stay accessible, and
              signed-in YouTube Premium members retain ad-free playback. VeloTorq never captures
              YouTube video frames into screenshots or highlight clips.
            </p>

            <h2>4. Waitlist Emails, Funnel Counts &amp; Trainer Diagnostics</h2>
            <ul>
              <li>
                <strong>Waitlist / laptop-link emails:</strong> If you submit your email on{' '}
                <code>/</code>, we store it in Cloudflare D1 solely to send your requested cockpit
                link and beta/launch announcements via Resend.
              </li>
              <li>
                <strong>Privacy-friendly funnel analytics:</strong> We record lightweight,
                cookie-free aggregate counts (such as landing view, cockpit launch, and trainer
                pair success/error) without storing IP addresses or cross-site tracking cookies. We
                respect the browser <code>Do Not Track</code> signal.
              </li>
              <li>
                <strong>Trainer issue reports:</strong> If you choose to submit a report via
                &ldquo;Report Trainer Issue,&rdquo; your description, optional reply email, browser
                User-Agent, and BLE device/protocol diagnostics are stored in Cloudflare D1 and
                optionally emailed to support so we can fix hardware compatibility issues.
              </li>
              <li>
                <strong>Client error logs:</strong> When enabled, unexpected JavaScript errors may
                be reported via Sentry without personal ride telemetry.
              </li>
            </ul>

            <h2>5. Payments (Stripe — Stage 2)</h2>
            <p>
              Paid subscriptions and Founding Rider Passes (US-only at launch) are processed by{' '}
              <strong>Stripe</strong>. VeloTorq never sees, processes, or stores your full payment
              card number.
            </p>

            <h2>6. Data Deletion &amp; Contact</h2>
            <p>
              To request permanent deletion of any waitlist email or trainer issue report (completed
              within <strong>30 days</strong>), email{' '}
              <a href="mailto:support@velotorq.com">support@velotorq.com</a>.
            </p>
          </article>
        ) : (
          <article className="vt-legal-card">
            <h1>Terms of Service &amp; Pause / Refund Policy</h1>
            <p className="vt-legal-updated">Last updated: December 31, 2026</p>

            <h2>1. Indoor Cycling Safety Disclaimer</h2>
            <p>
              Indoor cycling involves physical exertion and carries inherent health risks. Consult
              a physician before starting or changing an exercise program. Stop riding immediately
              if you feel dizzy, faint, or unwell, and always ensure your trainer, bike axle, and
              area around your bike are safely secured.
            </p>

            <h2>2. Beta &amp; Free Forever Scope</h2>
            <p>
              During Stage 1 Beta, VeloTorq is provided free of charge as-is while smart-trainer
              compatibility is tested across brands. Grimsel Pass, core Bluetooth FTMS/physics,
              24-speed virtual shifting, clickable 1.0× YouTube playback, and manual{' '}
              <code>.FIT</code>/<code>.TCX</code> exports remain Free Forever.
            </p>

            <h2>3. Pro Subscriptions — Pause &amp; Cancel Anytime</h2>
            <ul>
              <li>
                When paid Pro plans launch (Stage 2, US-only checkout via Stripe), you may{' '}
                <strong>pause or cancel anytime</strong> with no cancellation penalties.
              </li>
              <li>
                Pausing or canceling stops future renewals immediately while honoring Pro access
                through the end of your current paid billing period.
              </li>
              <li>
                After your paid period ends, your account cleanly falls back to the Free tier with
                all local ride history, personal bests, and bike settings preserved intact.
              </li>
            </ul>

            <h2>4. Founding Rider Pass &amp; Refunds</h2>
            <p>
              The Founding Rider Pass is a limited one-time lifetime unlock of VeloTorq Pro for
              personal use. First-time purchases qualify for a <strong>14-day refund</strong> if
              VeloTorq does not work with your smart trainer—simply email{' '}
              <a href="mailto:support@velotorq.com">support@velotorq.com</a>. Chargebacks or
              refunded purchases revoke Pro entitlements immediately.
            </p>

            <h2>5. Acceptable Use &amp; Third-Party Services</h2>
            <p>
              You agree not to abuse VeloTorq APIs, bypass rate limits, or misrepresent hardware
              telemetry. Integrations with Strava, YouTube, and Stripe are subject to their
              respective terms of service.
            </p>

            <h2>6. Contact</h2>
            <p>
              Questions about these terms, billing, or refunds? Email{' '}
              <a href="mailto:support@velotorq.com">support@velotorq.com</a>.
            </p>
          </article>
        )}
      </main>

      <footer className="vt-footer">
        <div>© {new Date().getFullYear()} VeloTorq</div>
        <div className="vt-footer-links">
          <a href="/" onClick={handleLinkClick('/')}>
            Home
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
