import { useEffect, useState } from 'react';
import { fetchPackages } from '../api/api';
import { formatDisplayDate } from '../utils/dateTime';
import { getPackagePaxLabel } from '../utils/packageRecommendation';
import '../styles/package-rate.css';

function getLocalDateString() {
  const today = new Date();
  return [
    today.getFullYear(),
    String(today.getMonth() + 1).padStart(2, '0'),
    String(today.getDate()).padStart(2, '0'),
  ].join('-');
}

function peso(n) {
  return Number(n).toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export default function PackageRate() {
  const [allPackages, setAllPackages] = useState([]);
  const [loading, setLoading]         = useState(true);
  const [error, setError]             = useState('');
  const [inventory, setInventory]     = useState([]);
  const [inventoryError, setInventoryError] = useState('');
  const [availabilityDate, setAvailabilityDate] = useState(getLocalDateString);
  const [activeTab, setActiveTab]     = useState('packages');
  const [collapsed, setCollapsed]     = useState(new Set());

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setInventory([]);
    fetchPackages(availabilityDate)
      .then((data) => {
        if (active) {
          setAllPackages(data.packages || []);
          setInventory(data.inventory || []);
          setInventoryError('');
        }
      })
      .catch((err) => {
        if (active) {
          setError(err.message || 'Failed to load package rates.');
          setInventoryError(err.message || 'Unable to load equipment availability.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [availabilityDate]);

  const mainPackages    = allPackages.filter((p) => p.section === 'cosupplier');
  const equipmentAddons = allPackages.filter((p) => p.section === 'equipment');
  const effectsAddons   = allPackages.filter((p) => p.section === 'effects');
  const miscItems       = allPackages.filter((p) => p.section === 'misc');

  const tabPositions = { packages: '0%', addons: '33.333%', misc: '66.666%' };

  function toggleCollapse(id) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  return (
    <div className="main-content package-rate-page">
      {/* ── Top Tabs ── */}
      <div className="top-tabs">
        <button
          className={`top-tab${activeTab === 'packages' ? ' active' : ''}`}
          onClick={() => setActiveTab('packages')}
        >
          PACKAGES
        </button>
        <button
          className={`top-tab${activeTab === 'addons' ? ' active' : ''}`}
          onClick={() => setActiveTab('addons')}
        >
          ADD-ONS
        </button>
        <button
          className={`top-tab${activeTab === 'misc' ? ' active' : ''}`}
          onClick={() => setActiveTab('misc')}
        >
          MISCELLANEOUS
        </button>
      </div>
      <div className="top-tab-track">
        <div
          className="top-tab-indicator"
          style={{ left: tabPositions[activeTab] }}
        />
      </div>

      <div className="tab-body">
        <div className="availability-date-filter">
          <label htmlFor="availability-date">Check availability for</label>
          <input
            id="availability-date"
            type="date"
            min={getLocalDateString()}
            value={availabilityDate}
            onChange={(event) => {
              setAvailabilityDate(event.target.value);
              setInventoryError('');
            }}
          />
          <span>
            {availabilityDate
              ? `Quantities shown for ${formatDisplayDate(availabilityDate)}.`
              : 'Quantities show current stock.'}
          </span>
        </div>
        {loading && <p style={{ color: '#666', fontStyle: 'italic' }}>Loading package rates…</p>}
        {error && <p style={{ color: '#c62828' }}>{error}</p>}

        {/* ── TAB: PACKAGES ── */}
        {activeTab === 'packages' && !loading && (
          <div className="tab-panel active">
            <div className="package-list">
              {mainPackages.map((pkg) => {
                const isCollapsed = collapsed.has(pkg.id);
                const paxLabel = getPackagePaxLabel(pkg.note);
                return (
                  <div
                    key={pkg.id || pkg.name}
                    className={`package-card${isCollapsed ? ' collapsed' : ''}`}
                  >
                    <div
                      className="package-card-tab"
                      onClick={() => toggleCollapse(pkg.id)}
                    >
                      {pkg.name}
                    </div>
                    <div className="package-card-body">
                      <div
                        className="package-header-strip"
                        onClick={() => toggleCollapse(pkg.id)}
                      >
                        <svg
                          className="collapse-chevron"
                          viewBox="0 0 24 24"
                          width="20"
                          height="20"
                          fill="currentColor"
                        >
                          <path d="M7 10l5 5 5-5z" />
                        </svg>
                        <div className="package-header-info">
                          <div className="package-basic-title">{pkg.subtitle}</div>
                          <div className="package-occasion">{pkg.occasion}</div>
                        </div>
                        <div className="package-price-block">
                          <div className="package-price">₱{peso(pkg.price)}</div>
                          {pkg.promo > 0 && (
                            <div className="package-promo">
                              (promo price ₱{peso(pkg.promo)})
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="package-content">
                        {paxLabel && (
                          <div className="package-pax-highlight">
                            Caters for {paxLabel}
                          </div>
                        )}
                        {(pkg.groups || []).map((group, gIdx) => (
                          <div key={gIdx} className="equip-section">
                            <div className="equip-category-sidebar">{group.category}</div>
                            <div className="equip-table-wrap">
                              <div className="equip-table-header">
                                <span>Equipment Type</span>
                                <span>Qty</span>
                                <span>Unit</span>
                              </div>
                              {(group.items || []).map((item, iIdx) => {
                                const parts = item.qty.split(' ');
                                const qNum = parts[0] || '1';
                                const qUnit = parts.slice(1).join(' ') || 'pc';
                                return (
                                  <div key={iIdx} className="equip-row">
                                    <span className="equip-name">{item.name}</span>
                                    <span
                                      className="qty-val"
                                      aria-label={`${qNum} required; ${item.available == null ? '—' : item.available} available`}
                                      title={`Requires ${qNum}; ${item.totalStock ?? '—'} total in stock`}
                                    >
                                      <span className="qty-required">
                                        {qNum} <span className="qty-label-full">required</span><span className="qty-label-short">req.</span>
                                      </span>
                                      <span className="qty-separator"> · </span>
                                      <span className="qty-available">
                                        {item.available == null ? '—' : item.available} <span className="qty-label-full">available</span><span className="qty-label-short">avail.</span>
                                      </span>
                                    </span>
                                    <span className="equip-unit">{qUnit}</span>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        ))}

                        {pkg.note && pkg.note.split('\n').filter(Boolean).some((line) => !/^PAX\s*:/i.test(line)) && (
                          <div className="notes-block">
                            <span className="notes-label">Notes:</span>
                            <div className="notes-box">
                              <ul>
                                {pkg.note.split('\n').filter(Boolean).filter((line) => !/^PAX\s*:/i.test(line)).map((n, ni) => (
                                  <li key={ni}>{n}</li>
                                ))}
                              </ul>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ── TAB: ADD-ONS ── */}
        {activeTab === 'addons' && !loading && (
          <div className="tab-panel active">
            <div className="addon-card">
              <div className="addon-card-header">
                <span>Equipment</span>
                <span>Price (Php)</span>
              </div>
              <div className="addon-rows">
                {equipmentAddons.map((pkg) => (
                  <div key={pkg.id || pkg.name} className="addon-row">
                    <div className="addon-row-left">
                      <span className="addon-row-name">{pkg.name}</span>
                      {pkg.subtitle && <span className="addon-row-desc">{pkg.subtitle}</span>}
                    </div>
                    <div className="addon-row-right">
                      <div className="addon-price-block">
                        <div className="addon-price">₱{peso(pkg.price)}</div>
                        {pkg.promo > 0 && <div className="addon-promo">promo ₱{peso(pkg.promo)}</div>}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="addon-card">
              <div className="addon-card-header">
                <span>Special Effects</span>
                <span>Price (Php)</span>
              </div>
              <div className="addon-rows">
                {effectsAddons.map((pkg) => (
                  <div key={pkg.id || pkg.name} className="addon-row">
                    <div className="addon-row-left">
                      <span className="addon-row-name">{pkg.name}</span>
                      {pkg.subtitle && <span className="addon-row-desc">{pkg.subtitle}</span>}
                    </div>
                    <div className="addon-row-right">
                      <div className="addon-price-block">
                        <div className="addon-price">₱{peso(pkg.price)}</div>
                        {pkg.promo > 0 && <div className="addon-promo">promo ₱{peso(pkg.promo)}</div>}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="addon-card inventory-availability-card">
              <div className="addon-card-header">
                <span>Equipment available to rent</span>
                <span>{availabilityDate || 'Current stock'}</span>
              </div>
              {inventoryError && <p className="inventory-availability-error" role="alert">{inventoryError}</p>}
              {!inventoryError && inventory.length === 0 && !loading && (
                <p className="inventory-availability-empty">No rental equipment is currently listed.</p>
              )}
              {inventory.length > 0 && (
                <div className="inventory-availability-list">
                  {inventory.map((item) => {
                    const available = Number(item.availableForDate ?? item.stock) || 0;
                    return (
                      <div className="inventory-availability-row" key={item.id}>
                        <span className="inventory-availability-name">
                          <strong>{item.name}</strong>
                          <small>{item.category}</small>
                        </span>
                        <span className={available > 0 ? 'inventory-in-stock' : 'inventory-out-of-stock'}>
                          {available} available
                        </span>
                        <span className="inventory-total-stock">
                          {item.totalStock ?? item.stock} total
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ── TAB: MISCELLANEOUS ── */}
        {activeTab === 'misc' && !loading && (
          <div className="tab-panel active">
            <div className="misc-card">
              <div className="misc-card-header">Miscellaneous</div>
              <div className="misc-rows">
                {miscItems.map((pkg) => {
                  const extensionRate = pkg.name === 'Booking Duration Extension'
                    ? String(pkg.subtitle || '').match(/^([\d,]+(?:\.\d+)?)\s+per hour\b(.*)$/i)
                    : null;
                  return (
                    <div key={pkg.id || pkg.name} className="misc-row">
                      <span className="misc-row-name">{pkg.name}</span>
                      <span className={`misc-row-value${extensionRate ? ' duration-extension-rate' : ''}`}>
                        {extensionRate ? (
                          <>
                            <span className="duration-extension-amount">{extensionRate[1]}</span>
                            <span className="duration-extension-unit">per hour</span>
                            {extensionRate[2].trim() && (
                              <span className="duration-extension-note">{extensionRate[2].trim()}</span>
                            )}
                          </>
                        ) : pkg.subtitle}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
