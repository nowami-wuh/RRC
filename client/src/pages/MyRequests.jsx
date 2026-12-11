import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { fetchRequests, cancelRequest, fetchAboutInfo, submitDownpaymentReceipt } from '../api/api';
import { formatDisplayDate, formatTime12Hour } from '../utils/dateTime';
import '../styles/my-requests.css';

// ── Status Tab Config ───────────────────────────────────────────────────────────

const STATUS_TABS = [
  { key: 'all',       label: 'All' },
  { key: 'pending',   label: 'Pending' },
  { key: 'approved',  label: 'Approved' },
  { key: 'upcoming',  label: 'Upcoming' },
  { key: 'completed', label: 'Completed' },
  { key: 'denied',    label: 'Denied' },
  { key: 'cancelled', label: 'Cancelled' },
];
const REQUESTS_VIEW_STATE_PREFIX = 'rrc-my-requests-view:';

function readRequestsViewState(userId) {
  if (!userId) return {};
  try {
    const saved = JSON.parse(sessionStorage.getItem(`${REQUESTS_VIEW_STATE_PREFIX}${userId}`) || '{}');
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {};
    return {
      activeTab: typeof saved.activeTab === 'string' ? saved.activeTab : '',
      expandedId: typeof saved.expandedId === 'string' ? saved.expandedId : '',
      searchId: typeof saved.searchId === 'string' ? saved.searchId : '',
    };
  } catch (error) {
    console.error('Unable to restore the requests view:', error);
    return {};
  }
}

function getTabKey(status) {
  if (!status) return 'pending';
  const s = status.toLowerCase();
  if (s === 'pending') return 'pending';
  if (s === 'approved' || s === 'awaitingpayment') return 'approved';
  if (s === 'upcoming') return 'upcoming';
  if (s === 'completed') return 'completed';
  if (s === 'denied') return 'denied';
  if (s === 'cancelled') return 'cancelled';
  return 'pending';
}

function getPaymentMethods(data) {
  if (Array.isArray(data?.payment_methods) && data.payment_methods.length > 0) return data.payment_methods;
  if (data?.gcash_qr || data?.bank_name || data?.bank_account_number || data?.bank_account_name) {
    return [{
      label: '',
      qr: data.gcash_qr || '',
      bank_name: data.bank_name || '',
      bank_account_number: data.bank_account_number || '',
      bank_account_name: data.bank_account_name || '',
    }];
  }
  return [];
}

const EMPTY_TAB_ICONS = {
  pending: (
    <svg className="nav-icon" viewBox="0 0 24 24">
      <path d="M6 2v6h.01L6 8.01 10 12l-4 4 .01.01H6V22h12v-5.99h-.01L18 16l-4-4 4-3.99-.01-.01H18V2H6zm10 14.5V20H8v-3.5l4-4 4 4zm-4-5l-4-4V4h8v3.5l-4 4z" fill="currentColor" />
    </svg>
  ),
  approved: (
    <svg className="nav-icon" viewBox="0 0 24 24">
      <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z" fill="currentColor" />
    </svg>
  ),
  upcoming: (
    <svg className="nav-icon" viewBox="0 0 24 24">
      <path d="M19 4h-1V2h-2v2H8V2H6v2H5c-1.11 0-1.99.9-1.99 2L3 20c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 16H5V10h14v10zm0-12H5V6h14v2z" fill="currentColor" />
    </svg>
  ),
  completed: (
    <svg className="nav-icon" viewBox="0 0 24 24">
      <path d="M2 22l14-5-9-9L2 22zm4.24-4.24l2.12-5.66 3.54 3.54-5.66 2.12zM14.5 9.5l.88-1.88L17.26 6.74l1.88-.88-1.88-.88-1.88-1.88-.88 1.88-1.88.88 1.88.88zM20 12l-.94 2.06L17 15l2.06.94L20 18l.94-2.06L23 15l-2.06-.94z" fill="currentColor" />
    </svg>
  ),
  denied: (
    <svg className="nav-icon" viewBox="0 0 24 24">
      <path d="M12 2C6.47 2 2 6.47 2 12s4.47 10 10 10 10-4.47 10-10S17.53 2 12 2zm5 13.59L15.59 17 12 13.41 8.41 17 7 15.59 10.59 12 7 8.41 8.41 7 12 10.59 15.59 7 17 8.41 13.41 12 17 15.59z" fill="currentColor" />
    </svg>
  ),
  cancelled: (
    <svg className="nav-icon" viewBox="0 0 24 24">
      <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.42 0-8-3.58-8-8 0-1.85.63-3.55 1.69-4.9L16.9 18.31C15.55 19.37 13.85 20 12 20zm6.31-3.1L7.1 5.69C8.45 4.63 10.15 4 12 4c4.42 0 8 3.58 8 8 0 1.85-.63 3.55-1.69 4.9z" fill="currentColor" />
    </svg>
  ),
  all: (
    <svg className="nav-icon" viewBox="0 0 24 24">
      <path d="M19 3h-4.18C14.4 1.84 13.3 1 12 1c-1.3 0-2.4.84-2.82 2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-7 0c.55 0 1 .45 1 1s-.45 1-1 1-1-.45-1-1 .45-1 1-1zm7 16H5V5h2v3h10V5h2v14z" fill="currentColor" />
    </svg>
  ),
};

// ── Helpers ────────────────────────────────────────────────────────────────────

function formatCurrency(val) {
  const num = Number(val) || 0;
  return `₱${num.toLocaleString('en-PH', { minimumFractionDigits: 2 })}`;
}

function formatEventDate(event) {
  if (!event?.date) return '—';
  const startDate = formatDisplayDate(event.date);
  return event.endDate && event.endDate !== event.date
    ? `${startDate} - ${formatDisplayDate(event.endDate)}`
    : startDate;
}

function getRentItems(equipment) {
  if (Array.isArray(equipment)) return equipment;
  if (!equipment || typeof equipment !== 'object') return [];
  return Object.values(equipment).flatMap((items) => Array.isArray(items) ? items : []);
}

function daysUntil(dateStr) {
  if (!dateStr) return null;
  const target = new Date(dateStr);
  const now = new Date();
  target.setHours(0, 0, 0, 0);
  now.setHours(0, 0, 0, 0);
  return Math.round((target - now) / 86400000);
}

function statusBadgeClass(status) {
  const s = status?.toLowerCase();
  if (s === 'approved' || s === 'awaitingpayment') return 'approved';
  if (s === 'upcoming') return 'upcoming';
  if (s === 'completed') return 'completed';
  if (s === 'denied') return 'denied';
  if (s === 'cancelled') return 'cancelled';
  return 'pending';
}

function statusBadgeText(status) {
  const map = {
    pending: 'PENDING',
    approved: 'APPROVED',
    awaitingpayment: 'APPROVED',
    upcoming: 'UPCOMING',
    completed: 'COMPLETED',
    denied: 'DENIED',
    cancelled: 'CANCELLED',
  };
  return map[status?.toLowerCase()] || (status?.toUpperCase() || 'UNKNOWN');
}

// ── Timeline ────────────────────────────────────────────────────────────────────

const TIMELINE_STEPS = [
  { key: 'submitted',   label: 'Request\nSubmitted' },
  { key: 'evaluated',   label: 'Admin\nEvaluation' },
  { key: 'downpayment', label: 'Downpayment' },
  { key: 'upcoming',    label: 'Upcoming' },
  { key: 'completed',   label: 'Completed' },
];

function getTimelineState(status) {
  const s = status?.toLowerCase();
  // returns array of 'done' | 'active' | 'idle' | 'denied-step' | 'cancelled-step' for each step
  if (s === 'pending') {
    return ['done', 'active', 'idle', 'idle', 'idle'];
  }
  if (s === 'approved' || s === 'awaitingpayment') {
    return ['done', 'done', 'active', 'idle', 'idle'];
  }
  if (s === 'upcoming') {
    return ['done', 'done', 'done', 'active', 'idle'];
  }
  if (s === 'completed') {
    return ['done', 'done', 'done', 'done', 'done'];
  }
  if (s === 'denied') {
    return ['done', 'denied-step', 'idle', 'idle', 'idle'];
  }
  if (s === 'cancelled') {
    return ['done', 'cancelled-step', 'idle', 'idle', 'idle'];
  }
  return ['done', 'active', 'idle', 'idle', 'idle'];
}

function Timeline({ status }) {
  const states = getTimelineState(status);
  const checkSvg = (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none">
      <path d="M20 6L9 17L4 12" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );

  return (
    <div className="status-timeline">
      {TIMELINE_STEPS.map((step, i) => {
        const state = states[i];
        return (
          <div key={step.key} className={`timeline-step ${state}`}>
            <div className="step-circle">
              {state === 'done' && checkSvg}
              {state === 'denied-step' && '✕'}
              {state === 'cancelled-step' && '—'}
              {state === 'active' && '●'}
            </div>
            <span className="step-label">{step.label}</span>
          </div>
        );
      })}
    </div>
  );
}

// ── Equipment / Package Table ────────────────────────────────────────────────────

function PackageSection({ pkg, equipment }) {
  if (!pkg) return null;
  // pkg can be { name, groups: [{category, items:[{name,qty,unit}]}], packageCost }
  // OR it might come from DB as a flat object
  const groups = pkg.groups?.length
    ? pkg.groups
    : Object.entries(equipment || {}).map(([category, items]) => ({ category, items }));
  const packageName = pkg.name || 'PACKAGE';
  const packageCost = pkg.packageCost ?? pkg.basePrice ?? null;

  return (
    <div className="package-section">
      <div className="package-section-label">Assigned Package</div>
      <div className="package-tag">{packageName}</div>
      <div className="package-table-wrapper">
        <table className="package-table">
          <thead>
            <tr>
              <th>Item Description</th>
              <th>Qty</th>
              <th>Unit</th>
            </tr>
          </thead>
          <tbody>
            {groups.length > 0 ? (
              groups.map((group, gi) => (
                <Fragment key={`g-${gi}`}>
                  <tr key={`g-${gi}`} className="package-group-row">
                    <td colSpan={3}>{group.category}</td>
                  </tr>
                  {(group.items || []).map((item, ii) => (
                    <tr key={`i-${gi}-${ii}`}>
                      <td>{item.name}</td>
                      <td>{item.qty}</td>
                      <td>{item.unit}</td>
                    </tr>
                  ))}
                </Fragment>
              ))
            ) : (
              <tr>
                <td colSpan={3} style={{ textAlign: 'center', color: '#aaa', fontStyle: 'italic', padding: '16px' }}>
                  Equipment details will be provided by the admin.
                </td>
              </tr>
            )}
            {packageCost != null && (
              <tr className="package-cost-row">
                <td colSpan={3}>Package Cost: {formatCurrency(packageCost)}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function RentItemsSection({ equipment }) {
  if (!equipment || equipment.length === 0) return null;

  return (
    <div className="package-section">
      <div className="package-section-label">Requested Equipment</div>
      <div className="rent-table-wrapper">
        <table className="package-table">
          <thead>
            <tr>
              <th>Item Description</th>
              <th>Qty</th>
              <th>Unit</th>
            </tr>
          </thead>
          <tbody>
            {equipment.map((item, i) => (
              <tr key={i}>
                <td>{item.name}</td>
                <td>{item.qty}</td>
                <td>{item.unit}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ── Billing Section ─────────────────────────────────────────────────────────────

function BillingSection({ billing, pkg, status, payment, onSendReceipt }) {
  if (!billing && !pkg) return null;

  const b = billing || {};
  const basePrice    = Number(b.basePrice)    || 0;
  const promoPrice   = Number(b.promoPrice)   || 0;
  const addonsTotal  = Number(b.addonsTotal)  || 0;
  const mobilization = Number(b.mobilization) || 0;
  const deliveryFee  = Number(b.deliveryFee) || 0;
  const additionalCharges = Math.max(0, Number(b.additionalCharges) || 0);
  const postEventCharges = Array.isArray(b.postEventCharges)
    ? b.postEventCharges
      .map((row) => ({
        description: String(row?.description || '').trim(),
        amount: Math.max(0, Number(row?.amount) || 0),
      }))
      .filter((row) => row.description || row.amount > 0)
    : additionalCharges > 0
      ? [{ description: 'Other agreed fees', amount: additionalCharges }]
      : [];
  const extensionHrs = Number(b.durationExtensionHours ?? b.extensionHours) || 0;
  const extensionAmt = Number(b.durationExtensionFee ?? b.extensionFee) || extensionHrs * (Number(b.extensionRate) || 2500);
  const extensionRate = Number(b.extensionRate) || (extensionHrs > 0 ? extensionAmt / extensionHrs : 2500);
  const downpayment  = Number(b.downpayment)  || 0;
  const promoApplied = Boolean(b.promoApplied);
  const isApproved = ['approved', 'awaitingpayment'].includes(status?.toLowerCase());

  const effectiveBase = promoApplied && promoPrice > 0 ? promoPrice : basePrice;
  const total = effectiveBase + addonsTotal + mobilization + deliveryFee + additionalCharges + extensionAmt;
  const requiredDownpayment = total * 0.2;
  const balance = Boolean(b.fullyPaid) ? 0 : total - downpayment;
  const packageLabel = pkg?.name && !/undefined/i.test(String(pkg.name))
    ? pkg.name
    : b.equipmentAmount != null
      ? 'Rental Equipment'
      : 'Package';

  if (total === 0 && downpayment === 0) {
    return (
      <div className="billing-section">
        <div className="billing-section-label">Billing</div>
        <div className="billing-box">
          <p className="billing-note">* Billing details will be finalized by the admin.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="billing-section">
      <div className="billing-section-label">Billing Details</div>
      <div className="billing-box">
        {basePrice > 0 && (
          <div className="billing-row billing-row-details">
            <div className="billing-row-copy">
              <span className="billing-label">Equipment Amount</span>
              <span className="billing-detail">{packageLabel}</span>
            </div>
            <span className="billing-value">
              {promoApplied && promoPrice > 0 && (
                <span className="billing-promo-tag">PROMO</span>
              )}
              {promoApplied && promoPrice > 0 ? (
                <>
                  <span className="billing-strike">{formatCurrency(basePrice)}</span>
                  {formatCurrency(promoPrice)}
                </>
              ) : formatCurrency(basePrice)}
            </span>
          </div>
        )}
        {addonsTotal > 0 && (
          <div className="billing-row billing-row-details">
            <span className="billing-label">Equipment / Add-ons</span>
            <span className="billing-detail">Selected extra equipment and services</span>
            <span className="billing-value">{formatCurrency(addonsTotal)}</span>
          </div>
        )}
        {mobilization > 0 && (
          <div className="billing-row billing-row-details">
            <span className="billing-label">Mobilization Fee</span>
            <span className="billing-detail">Transportation and on-site setup</span>
            <span className="billing-value">{formatCurrency(mobilization)}</span>
          </div>
        )}
        {deliveryFee > 0 && (
          <div className="billing-row billing-row-details">
            <span className="billing-label">Delivery Fee</span>
            <span className="billing-detail">Delivery to the event location</span>
            <span className="billing-value">{formatCurrency(deliveryFee)}</span>
          </div>
        )}
        {postEventCharges.map((row, index) => (
          <div className="billing-row billing-row-details" key={`${row.description}-${index}`}>
            <span className="billing-label">Post-event Charge</span>
            <span className="billing-detail">{row.description || 'Additional charge'}</span>
            <span className="billing-value">{formatCurrency(row.amount)}</span>
          </div>
        ))}
        {extensionHrs > 0 && (
          <div className="billing-row billing-row-details">
            <div className="billing-row-copy">
              <span className="billing-label">Booking Duration Extension</span>
              <span className="billing-detail">
                {extensionHrs} hour{extensionHrs === 1 ? '' : 's'} beyond {Number(b.durationBaseHours) || 4} hours
              </span>
            </div>
            <span className="billing-value-with-detail">
              <span className="billing-value">{formatCurrency(extensionAmt)}</span>
              <small>{formatCurrency(extensionRate)} per hour</small>
            </span>
          </div>
        )}

        {total > 0 && (
          <div className="billing-row billing-row-details total">
            <span className="billing-label">Total Amount</span>
            <span className="billing-detail">Equipment, fees, and duration charges combined</span>
            <span className="billing-value">{formatCurrency(total)}</span>
          </div>
        )}

        {isApproved && total > 0 && (
          <div className="billing-row billing-row-details downpayment-required">
            <span className="billing-label">Downpayment Required</span>
            <span className="billing-detail">20% of the total charge</span>
            <span className="billing-payment-action">
              <button
                type="button"
                className="billing-send-btn"
                onClick={onSendReceipt}
                disabled={payment?.status === 'submitted' || payment?.status === 'paid'}
              >
                {payment?.status === 'submitted' ? 'Sent' : payment?.status === 'paid' ? 'Paid' : 'Send'}
              </button>
              <span className="billing-value">{formatCurrency(requiredDownpayment)}</span>
            </span>
          </div>
        )}

        {downpayment > 0 && (
          <>
            <div className="billing-row">
              <span className="billing-label">Downpayment Received</span>
              <span className="billing-value green">{formatCurrency(downpayment)}</span>
            </div>
            <div className="billing-row">
              <span className="billing-label">Remaining Balance</span>
              <span className="billing-value">{formatCurrency(balance)}</span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ── Request Card ─────────────────────────────────────────────────────────────────

function RequestCard({ req, isExpanded, isHighlighted, onToggle, onCancel, onEdit, onNavigate }) {
  const tabKey = getTabKey(req.status);
  const ev = req.event || {};
  const rentItems = req.type === 'rent' ? getRentItems(req.equipment) : [];
  const days = tabKey === 'upcoming' ? daysUntil(ev.date) : null;
  const canCancel = ['pending', 'approved', 'awaitingpayment'].includes(req.status?.toLowerCase());

  // Determine what sections to show in card body
  const showPackage  = req.type === 'book' && req.package;
  const showRentItems = req.type === 'rent' && rentItems.length > 0;
  const showBilling  = !!req.billing || req.type === 'rent';

  // Banners
  const isAwaiting = req.status?.toLowerCase() === 'awaitingpayment';
  const isApproved = req.status?.toLowerCase() === 'approved';
  const isDenied   = req.status?.toLowerCase() === 'denied';
  const isPending  = req.status?.toLowerCase() === 'pending';
  const isUpcoming = req.status?.toLowerCase() === 'upcoming';
  const receiptSubmitted = req.payment?.status === 'submitted';

  return (
    <div
      id={`card-${req.id}`}
      className={`request-card ${isHighlighted ? 'highlighted' : ''} ${isExpanded ? 'expanded' : ''}`}
    >
      {/* ── Top Row ── */}
      <div className="card-top" onClick={onToggle}>
        <div className="card-id-group">
          <span className={`card-type-badge ${req.type || 'book'}`}>
            {req.type === 'rent' ? 'RENT' : 'BOOKING'}
          </span>
          <span className="card-id">
            {req.type === 'rent' ? 'Request' : 'Booking'} ID &nbsp;
            <strong>{req.id}</strong>
          </span>
          <span className="card-event-date">
            Date of Event: <strong>{formatEventDate(ev)}</strong>
          </span>
        </div>
        <div className="card-right">
          <span className={`status-badge ${statusBadgeClass(req.status)}`}>
            <span className="status-dot" />
            {statusBadgeText(req.status)}
          </span>
          {days !== null && (
            <span className={`mr-countdown ${days <= 3 ? 'urgent' : ''}`}>
              {days === 0 ? 'Today!' : days > 0 ? `${days} day${days > 1 ? 's' : ''} away` : 'Past'}
            </span>
          )}
          <span className="card-chevron">▼</span>
        </div>
      </div>

      {/* ── Collapsible Body ── */}
      {isExpanded && (
        <div className="card-body">
          {/* Timeline */}
          <Timeline status={req.status} />
          <hr className="card-divider" />

          {/* Event Details */}
          <div className="event-details">
            <div className="event-info">
              <span className="event-title-main">{ev.title || 'Untitled Event'}</span>
              <div className="event-meta">
                <span className="event-date-time">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
                    <path d="M3 9H21M7 3V5M17 3V5M6.2 21H17.8C18.9201 21 19.4802 21 19.908 20.782C20.2843 20.5903 20.5903 20.2843 20.782 19.908C21 19.4802 21 18.9201 21 17.8V8.2C21 7.07989 21 6.51984 20.782 6.09202C20.5903 5.71569 20.2843 5.40973 19.908 5.21799C19.4802 5 18.9201 5 17.8 5H6.2C5.0799 5 4.51984 5 4.09202 5.21799C3.71569 5.40973 3.40973 5.71569 3.21799 6.09202C3 6.51984 3 7.07989 3 8.2V17.8C3 18.9201 3 19.4802 3.21799 19.908C3.40973 20.2843 3.71569 20.5903 4.09202 20.782C4.51984 21 5.07989 21 6.2 21Z" stroke="#666" strokeWidth="1.8" strokeLinecap="round" />
                  </svg>
                  <span className="event-date">{formatEventDate(ev)}</span>
                  <span className="event-time">{formatTime12Hour(ev.timeStart)} – {formatTime12Hour(ev.timeEnd)}</span>
                </span>
                <span>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
                    <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z" fill="#666" />
                  </svg>
                  {req.type === 'rent'
                    ? ev.deliveryMethod === 'delivery'
                      ? `Delivery to ${[ev.address, ev.venue].filter(Boolean).join(', ') || 'Address not provided'}`
                      : 'Customer pickup'
                    : [ev.address, ev.venue].filter(Boolean).join(', ')}
                </span>
              </div>
            </div>
            {req.type !== 'rent' && ev.pax && (
              <div className="event-pax">
                Pax: <strong>{ev.pax}</strong>
              </div>
            )}
          </div>

          {req.type === 'book' && (ev.packageSuggestion || ev.packageSuggestionReason) && (
            <div className="package-preference-note">
              {ev.packageSuggestion && (
                <div>Customer package suggestion: <strong>{ev.packageSuggestion}</strong></div>
              )}
              {ev.packageSuggestionReason && (
                <div>Admin recommendation note: {ev.packageSuggestionReason}</div>
              )}
            </div>
          )}
          {ev.adminMessage && (
            <div className="package-preference-note admin-request-message">
              <strong>Update from RRC:</strong> {ev.adminMessage}
            </div>
          )}

          {/* Banners */}
          {isPending && (
            <div className="pending-notice">
              <span className="pending-notice-pulse" />
              Your request is under admin review. You will be notified once it has been evaluated.
            </div>
          )}

          {isAwaiting && (
            <div className="awaiting-banner">
              <span className="awaiting-icon">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M20 5H4c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 12H4v-6h16v6zm0-8H4V7h16v2z" fill="currentColor" />
                </svg>
              </span>
              <div className="awaiting-text">
                <div className="awaiting-label">Awaiting Downpayment</div>
                <div className="awaiting-msg">
                  {receiptSubmitted
                    ? 'Your receipt has been sent to the admin for visual verification. You will be notified after it is marked as paid.'
                    : 'Please settle your downpayment via GCash or bank transfer, then send the invoice picture below.'}
                </div>
              </div>
              {!receiptSubmitted && (
                <button className="receipt-submit-btn" onClick={() => onNavigate('receipt', req)}>
                  Send Downpayment Receipt
                </button>
              )}
            </div>
          )}

          {isApproved && !isAwaiting && (
            <div className="awaiting-banner">
              <span className="awaiting-icon">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M20 5H4c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 12H4v-6h16v6zm0-8H4V7h16v2z" fill="currentColor" />
                </svg>
              </span>
              <div className="awaiting-text">
                <div className="awaiting-label">Awaiting Downpayment</div>
                <div className="awaiting-msg">
                  {receiptSubmitted
                    ? 'Your receipt has been sent to the admin for visual verification. You will be notified after it is marked as paid.'
                    : 'Please settle your downpayment via GCash or bank transfer, then send the invoice picture below.'}
                </div>
              </div>
              {!receiptSubmitted && (
                <button className="receipt-submit-btn" onClick={() => onNavigate('receipt', req)}>
                  Send Downpayment Receipt
                </button>
              )}
            </div>
          )}

          {isUpcoming && (
            <div className="upcoming-banner">
              <span className="upcoming-icon">
                <svg className="nav-icon" viewBox="0 0 24 24">
                  <path d="M2 22l14-5-9-9L2 22zm4.24-4.24l2.12-5.66 3.54 3.54-5.66 2.12zM14.5 9.5l.88-1.88L17.26 6.74l1.88-.88-1.88-.88-1.88-1.88-.88 1.88-1.88.88 1.88.88zM20 12l-.94 2.06L17 15l2.06.94L20 18l.94-2.06L23 15l-2.06-.94z" fill="currentColor" />
                </svg>
              </span>
              <div className="upcoming-text">
                <div className="upcoming-label">Booking Confirmed!</div>
                <div className="upcoming-msg">
                  Your downpayment has been received. We look forward to seeing you on event day!
                </div>
              </div>
            </div>
          )}

          {isDenied && req.denialReason && (
            <div className="denial-banner">
              <span className="denial-icon">
                <svg className="nav-icon" viewBox="0 0 24 24">
                  <path d="M12 2C6.47 2 2 6.47 2 12s4.47 10 10 10 10-4.47 10-10S17.53 2 12 2zm5 13.59L15.59 17 12 13.41 8.41 17 7 15.59 10.59 12 7 8.41 8.41 7 12 10.59 15.59 7 17 8.41 13.41 12 17 15.59z" fill="currentColor" />
                </svg>
              </span>
              <div className="denial-text">
                <div className="denial-label">Reason for Denial</div>
                <div className="denial-reason">{req.denialReason}</div>
              </div>
            </div>
          )}

          {/* Additional Requirements */}
          {req.additional && (
            <>
              <hr className="card-divider" style={{ marginTop: '16px' }} />
              <div className="additional-req-section">
                <div className="additional-req-label">
                  <svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor">
                    <path d="M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zm-1 7V3.5L18.5 9H13zm-2 8H7v-2h4v2zm4-4H7v-2h8v2z" />
                  </svg>
                  Additional Requirements
                </div>
                <div className="additional-req-text">{req.additional}</div>
              </div>
            </>
          )}

          {/* Package / Rent Items */}
          {showPackage && (
            <>
              <hr className="card-divider" style={{ marginTop: '16px' }} />
              <PackageSection pkg={req.package} equipment={req.equipment} />
            </>
          )}

          {showRentItems && (
            <>
              <hr className="card-divider" style={{ marginTop: '16px' }} />
              <RentItemsSection equipment={rentItems} />
            </>
          )}

          {/* Billing */}
          {(showBilling || showPackage) && (
            <>
              <hr className="card-divider" />
              <BillingSection
                billing={req.billing || {}}
                pkg={req.package}
                status={req.status}
                payment={req.payment}
                onSendReceipt={() => onNavigate('receipt', req)}
              />
            </>
          )}

          {/* Footer Actions */}
          <div className="card-footer">
            {isPending && (
              <button
                className="action-btn edit-request-btn"
                onClick={() => onEdit(req)}
              >
                Edit Pending Request
              </button>
            )}
            <button
              className="action-btn chat-btn"
              onClick={() => onNavigate('/chat')}
              id={`chat-btn-${req.id}`}
            >
              💬 Chat with Admin
            </button>
            {tabKey === 'denied' && (
              <button
                className="action-btn new-req-btn"
                onClick={() => onNavigate('/make-request')}
                id={`new-req-btn-${req.id}`}
              >
                Submit New Request
              </button>
            )}
            {canCancel && (
              <button
                className="action-btn cancel-btn danger"
                onClick={() => onCancel(req)}
                id={`cancel-btn-${req.id}`}
              >
                Cancel Request
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Main Component ──────────────────────────────────────────────────────────────

export default function MyRequests() {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [savedView] = useState(() => readRequestsViewState(user?.id));

  const [requests,    setRequests]    = useState([]);
  const [activeTab,   setActiveTab]   = useState(() => (
    STATUS_TABS.some((tab) => tab.key === savedView.activeTab) ? savedView.activeTab : 'all'
  ));
  const [loading,     setLoading]     = useState(true);
  const [error,       setError]       = useState('');
  const [expandedId,  setExpandedId]  = useState(() => savedView.expandedId || null);
  const [cancelModal, setCancelModal] = useState(null);
  const [cancelling,  setCancelling]  = useState(false);
  const [cancelError, setCancelError] = useState('');
  const [receiptModal, setReceiptModal] = useState(null);
  const [receiptPreview, setReceiptPreview] = useState('');
  const [receiptError, setReceiptError] = useState('');
  const [receiptSubmitting, setReceiptSubmitting] = useState(false);
  const [paymentInfo, setPaymentInfo] = useState({
    gcash_qr: '',
    bank_name: '',
    bank_account_number: '',
    bank_account_name: '',
    payment_methods: [],
  });
  const [searchId,    setSearchId]    = useState(location.state?.searchId || savedView.searchId || '');
  const highlightRef = useRef(null);
  const tabsBarRef   = useRef(null);
  const tabsWrapRef  = useRef(null);

  useEffect(() => {
    if (!user?.id) return;
    try {
      sessionStorage.setItem(`${REQUESTS_VIEW_STATE_PREFIX}${user.id}`, JSON.stringify({
        activeTab,
        expandedId,
        searchId,
      }));
    } catch (error) {
      console.error('Unable to save the requests view:', error);
    }
  }, [activeTab, expandedId, searchId, user?.id]);

  // ── Data Loading ─────────────────────────────────────────────────────────────

  const loadData = useCallback((showLoading = true) => {
    if (!user?.id) { setLoading(false); setError('Please sign in to view your requests.'); return; }
    if (showLoading) setLoading(true);
    fetchRequests(user.id)
      .then((data) => { setRequests(data.requests || []); })
      .catch(() => setError('Unable to load requests.'))
      .finally(() => { if (showLoading) setLoading(false); });
  }, [user?.id]);

  useEffect(() => {
    loadData();
    const refreshVisibleRequests = () => {
      if (document.visibilityState === 'visible') loadData(false);
    };
    const intervalId = window.setInterval(refreshVisibleRequests, 60_000);
    document.addEventListener('visibilitychange', refreshVisibleRequests);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', refreshVisibleRequests);
    };
  }, [loadData]);

  useEffect(() => {
    fetchAboutInfo()
      .then((data) => {
        if (data?.about) setPaymentInfo((current) => ({ ...current, ...data.about, payment_methods: getPaymentMethods(data.about) }));
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (location.state?.searchId) {
      setSearchId(location.state.searchId);
      setActiveTab('all');
    }
  }, [location.state?.searchId]);

  useEffect(() => {
    if (searchId && requests.length > 0) {
      const found = requests.find((r) => r.id.toLowerCase() === searchId.toLowerCase());
      if (found) {
        setActiveTab('all');
        setExpandedId(found.id);
      }
    }
  }, [searchId, requests]);

  useEffect(() => {
    if (searchId && highlightRef.current) {
      highlightRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [searchId, expandedId]);

  // Scroll active tab into view & detect if bar can scroll (for fade hint)
  useEffect(() => {
    const bar  = tabsBarRef.current;
    const wrap = tabsWrapRef.current;
    if (!bar || !wrap) return;
    // Show fade if scrollable
    const checkScroll = () => {
      const canScroll = bar.scrollWidth > bar.clientWidth + 2;
      wrap.classList.toggle('can-scroll', canScroll);
    };
    checkScroll();
    bar.addEventListener('scroll', checkScroll);
    window.addEventListener('resize', checkScroll);
    return () => {
      bar.removeEventListener('scroll', checkScroll);
      window.removeEventListener('resize', checkScroll);
    };
  }, []);

  // Scroll active tab button into view when tab changes
  useEffect(() => {
    const bar = tabsBarRef.current;
    if (!bar) return;
    const activeBtn = bar.querySelector('.mr-tab.active');
    if (activeBtn) {
      activeBtn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    }
  }, [activeTab]);

  // ── Filtering ────────────────────────────────────────────────────────────────

  const filteredRequests = requests.filter((r) => {
    if (activeTab === 'all') return true;
    return getTabKey(r.status) === activeTab;
  });

  const countFor = (key) => {
    if (key === 'all') return requests.length;
    return requests.filter((r) => getTabKey(r.status) === key).length;
  };

  // ── Cancel handlers ───────────────────────────────────────────────────────────

  const openCancelModal  = (req) => { setCancelModal({ request: req }); setCancelError(''); };
  const closeCancelModal = () => { setCancelModal(null); setCancelError(''); setCancelling(false); };

  const handleConfirmCancel = async () => {
    if (!cancelModal?.request) return;
    setCancelling(true);
    setCancelError('');
    try {
      await cancelRequest(cancelModal.request.id);
      closeCancelModal();
      loadData();
    } catch (err) {
      setCancelError(err.message || 'Failed to cancel request.');
      setCancelling(false);
    }
  };

  const toggleExpand = (id) => {
    setExpandedId((prev) => (prev === id ? null : id));
  };

  const handleEditRequest = (req) => {
    navigate('/make-request', { state: { editRequest: req } });
  };

  const openReceiptModal = (req) => {
    setReceiptModal(req);
    setReceiptPreview('');
    setReceiptError('');
  };

  const closeReceiptModal = () => {
    if (receiptSubmitting) return;
    setReceiptModal(null);
    setReceiptPreview('');
    setReceiptError('');
  };

  const handleReceiptChange = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setReceiptError('Please choose an invoice image.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setReceiptError('Invoice image must be 5 MB or smaller.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setReceiptPreview(String(reader.result));
      setReceiptError('');
    };
    reader.onerror = () => setReceiptError('Unable to read the invoice image.');
    reader.readAsDataURL(file);
  };

  const handleReceiptSubmit = async () => {
    if (!receiptModal || !receiptPreview || !user?.id) {
      setReceiptError('Please select an invoice image first.');
      return;
    }
    setReceiptSubmitting(true);
    setReceiptError('');
    try {
      await submitDownpaymentReceipt(receiptModal.id, user.id, receiptPreview);
      setReceiptModal(null);
      setReceiptPreview('');
      loadData();
    } catch (err) {
      setReceiptError(err.message || 'Unable to send the invoice image.');
    } finally {
      setReceiptSubmitting(false);
    }
  };

  // ── Render ────────────────────────────────────────────────────────────────────

  return (
    <>
      {/* ── Filter Tabs ── */}
      <div className="mr-tabs-bar-wrap" ref={tabsWrapRef}>
        <div className="mr-tabs-bar" id="filterTabs" ref={tabsBarRef}>
          {STATUS_TABS.map((tab) => {
            const count = countFor(tab.key);
            return (
              <button
                key={tab.key}
                id={`tab-${tab.key}`}
                className={`mr-tab ${activeTab === tab.key ? 'active' : ''}`}
                onClick={() => { setActiveTab(tab.key); setExpandedId(null); setSearchId(''); }}
              >
                {tab.label}
                {count > 0 && <span className="mr-tab-count">{count}</span>}
              </button>
            );
          })}
        </div>
      </div>

      {/* ── Search Highlight Banner ── */}
      {searchId && (
        <div className="mr-search-banner">
          <span>📌 Showing: <strong>{searchId}</strong></span>
          <button onClick={() => setSearchId('')}>Clear</button>
        </div>
      )}

      {/* ── Cards ── */}
      <div className="requests-wrapper" id="requestsWrapper">
        {loading && (
          <div className="empty-state">
            <div className="mr-empty-icon">
              <svg className="nav-icon" viewBox="0 0 24 24">
                <path d="M6 2v6h.01L6 8.01 10 12l-4 4 .01.01H6V22h12v-5.99h-.01L18 16l-4-4 4-3.99-.01-.01H18V2H6zm10 14.5V20H8v-3.5l4-4 4 4zm-4-5l-4-4V4h8v3.5l-4 4z" fill="currentColor" />
              </svg>
            </div>
            <div>Loading your requests…</div>
          </div>
        )}
        {error && (
          <div className="empty-state">
            <div className="mr-empty-icon">
              <svg className="nav-icon" viewBox="0 0 24 24">
                <path d="M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z" fill="currentColor" />
              </svg>
            </div>
            <div>{error}</div>
          </div>
        )}

        {!loading && !error && filteredRequests.length === 0 && (
          <div className="empty-state" id="emptyState">
            <div className="mr-empty-icon">
              {EMPTY_TAB_ICONS[activeTab] || EMPTY_TAB_ICONS.all}
            </div>
            <div>
              {activeTab === 'all' ? 'No requests yet.' : `No ${activeTab} requests.`}
            </div>
          </div>
        )}

        {!loading && !error && filteredRequests.map((req) => {
          const isHighlighted = searchId && req.id === searchId;
          const isExpanded    = expandedId === req.id;
          return (
            <div
              key={req.id}
              ref={isHighlighted ? highlightRef : null}
            >
              <RequestCard
                req={req}
                isExpanded={isExpanded}
                isHighlighted={isHighlighted}
                onToggle={() => toggleExpand(req.id)}
                onCancel={openCancelModal}
                onEdit={handleEditRequest}
                onNavigate={(target, req) => target === 'receipt' ? openReceiptModal(req) : navigate(target)}
              />
            </div>
          );
        })}
      </div>

      {/* ── Cancel Confirmation Modal ── */}
      {cancelModal && (
        <div className="mr-modal-overlay" id="cancelModal">
          <div className="mr-modal">
            <div className="mr-modal-icon">
              <svg className="nav-icon" viewBox="0 0 24 24">
                <path d="M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z" fill="currentColor" />
              </svg>
            </div>
            <h2 className="mr-modal-title">Cancel this booking?</h2>
            <p className="mr-modal-desc">
              Are you sure you want to cancel your request for{' '}
              <strong>{cancelModal.request.event?.title}</strong>?
              <br />
              This action cannot be undone. The admin will be notified.
            </p>
            {cancelError && <div className="mr-modal-error">{cancelError}</div>}
            <div className="mr-modal-actions">
              <button
                className="mr-modal-back"
                onClick={closeCancelModal}
                disabled={cancelling}
                id="cancelModalBack"
              >
                Keep Booking
              </button>
              <button
                className="mr-modal-confirm"
                onClick={handleConfirmCancel}
                disabled={cancelling}
                id="cancelModalConfirm"
              >
                {cancelling ? 'Cancelling…' : 'Yes, Cancel'}
              </button>
            </div>
          </div>
        </div>
      )}
      {receiptModal && (
        <div className="mr-modal-overlay" onClick={closeReceiptModal}>
          <div className="mr-modal receipt-modal" onClick={(event) => event.stopPropagation()}>
            <div className="mr-modal-icon receipt-modal-icon">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-7 14H7v-2h5v2zm5-4H7v-2h10v2zm0-4H7V7h10v2z" fill="currentColor" />
              </svg>
            </div>
            <h2 className="mr-modal-title">Send Downpayment Receipt</h2>
            <p className="mr-modal-desc">
              Attach a clear invoice or payment receipt for <strong>{receiptModal.id}</strong>.
              It will be sent to the admin chat for verification.
            </p>
            {!receiptPreview && (
              <div className="payment-method-window">
                <div className="payment-method-title">Admin Payment Details</div>
                {getPaymentMethods(paymentInfo).map((method, index) => (
                  <div className="payment-method-option" key={`receipt-payment-${index}`}>
                    {method.label && <strong className="payment-method-label">{method.label}</strong>}
                    {method.qr && <img className="payment-method-qr" src={method.qr} alt={`${method.label || 'Payment'} QR code`} />}
                    {(method.bank_name || method.bank_account_number || method.bank_account_name) && (
                      <div className="payment-method-details">
                        {method.bank_name && <div><strong>Bank / Wallet:</strong> {method.bank_name}</div>}
                        {method.bank_account_name && <div><strong>Account Name:</strong> {method.bank_account_name}</div>}
                        {method.bank_account_number && <div><strong>Account Number:</strong> {method.bank_account_number}</div>}
                      </div>
                    )}
                  </div>
                ))}
                {getPaymentMethods(paymentInfo).length === 0 && (
                  <div className="billing-note">Payment details are available through the admin chat.</div>
                )}
              </div>
            )}
            <label className="receipt-upload-label">
              Choose Invoice Image
              <input type="file" accept="image/*" onChange={handleReceiptChange} />
            </label>
            {receiptPreview && <img className="receipt-preview" src={receiptPreview} alt="Invoice preview" />}
            {receiptError && <div className="mr-modal-error">{receiptError}</div>}
            <div className="mr-modal-actions">
              <button className="mr-modal-back" onClick={closeReceiptModal} disabled={receiptSubmitting}>Cancel</button>
              <button className="mr-modal-confirm receipt-submit-confirm" onClick={handleReceiptSubmit} disabled={receiptSubmitting}>
                {receiptSubmitting ? 'Sending…' : 'Send Receipt'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
