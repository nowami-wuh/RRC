import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchPackages } from '../api/api';
import { getPackagePaxLabel } from '../utils/packageRecommendation';
import '../styles/landing.css';

function formatPrice(value) {
  return Number(value || 0).toLocaleString('en-PH', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

function formatPaxLabel(label) {
  const match = label.match(/^(.*?)(\d+(?:[–-]\d+)?\+?)(.*)$/);
  if (!match) return label;

  return <>{match[1]}<strong>{match[2]}</strong>{match[3]}</>;
}

export default function LandingPage() {
  const [packages, setPackages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    fetchPackages()
      .then((data) => {
        if (active) {
          setPackages((data.packages || []).filter((pkg) => pkg.section === 'cosupplier'));
        }
      })
      .catch((requestError) => {
        if (active) setError(requestError.message || 'Unable to load packages.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [reloadKey]);

  return (
    <div className="public-landing">
      <header className="landing-header">
        <Link to="/" className="landing-brand" aria-label="RRC Lights & Sounds home">
          <img src="/rrc-logo.jpg" alt="" />
          <span>RRC Lights &amp; Sounds</span>
        </Link>
        <nav className="landing-nav" aria-label="Main navigation">
          <a href="#packages">Packages</a>
          <Link to="/package-rate">Package rates</Link>
          <Link to="/login" className="landing-sign-in">Sign in / Create account</Link>
        </nav>
      </header>

      <main>
        <section className="landing-hero">
          <div className="landing-hero-copy">
            <p className="landing-eyebrow">Sound and lights for every celebration</p>
            <h1>Make your next event one to remember.</h1>
            <p className="landing-intro">
              Explore event packages from RRC Lights &amp; Sounds, serving celebrations across Marinduque.
            </p>
            <div className="landing-hero-actions">
              <a className="landing-primary-action" href="#packages">Explore packages</a>
              <Link className="landing-secondary-action" to="/login">Start a request</Link>
            </div>
          </div>
          <div className="landing-hero-note">
            <span className="landing-note-icon" aria-hidden="true">RRC</span>
            <strong>Plan with confidence</strong>
            <p>Compare package inclusions and prices before you sign in or send a request.</p>
          </div>
        </section>

        <section className="landing-packages" id="packages">
          <div className="landing-section-heading">
            <div>
              <p className="landing-eyebrow">Find the right setup</p>
              <h2>Our packages</h2>
            </div>
            <Link to="/package-rate" className="landing-all-rates">View all rates</Link>
          </div>

          {loading && <p className="landing-state" role="status">Loading packages…</p>}
          {error && (
            <div className="landing-state landing-error" role="alert">
              <span>{error}</span>
              <button type="button" onClick={() => setReloadKey((key) => key + 1)}>Try again</button>
            </div>
          )}
          {!loading && !error && packages.length === 0 && (
            <p className="landing-state">Package information is not available yet. Please check the full rates page.</p>
          )}
          {!loading && !error && packages.length > 0 && (
            <div className="landing-package-grid">
              {packages.map((pkg) => {
                const hasPromo = Number(pkg.promo) > 0;
                const price = hasPromo ? pkg.promo : pkg.price;
                const paxLabel = getPackagePaxLabel(pkg.note);
                return (
                  <article className="landing-package-card" key={pkg.id || pkg.name}>
                    {(pkg.imageUrl || pkg.photo) && (
                      <img
                        className="landing-package-image"
                        src={pkg.imageUrl || pkg.photo}
                        alt={`${pkg.name} setup`}
                      />
                    )}
                    <div className="landing-package-content">
                      <p className="landing-package-occasion">{pkg.occasion || 'Event package'}</p>
                      <h3>{pkg.name}</h3>
                      {pkg.subtitle && <p className="landing-package-subtitle">{pkg.subtitle}</p>}
                      {paxLabel && (
                        <p className="landing-package-capacity">{formatPaxLabel(paxLabel)}</p>
                      )}
                      <div className="landing-package-price">
                        <strong>₱{formatPrice(price)}</strong>
                        {hasPromo && <span>Regular price ₱{formatPrice(pkg.price)}</span>}
                      </div>
                      {(pkg.groups || []).length > 0 && (
                        <ul className="landing-package-inclusions">
                          {pkg.groups.flatMap((group) => (group.items || []).map((item) => ({
                            category: group.category,
                            item,
                          }))).slice(0, 5).map(({ category, item }, index) => (
                            <li key={`${pkg.id || pkg.name}-${category}-${index}`}>
                              <span>{item.name}</span>
                              {item.qty && <span>{item.qty}</span>}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          <div className="landing-bottom-cta">
            <div>
              <h2>Ready to plan your event?</h2>
              <p>Sign in to send a request. Our admin will confirm availability and final pricing.</p>
            </div>
            <Link to="/login" className="landing-primary-action">Sign in / Create account</Link>
          </div>
        </section>
      </main>
    </div>
  );
}
