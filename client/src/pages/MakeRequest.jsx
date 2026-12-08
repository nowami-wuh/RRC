import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { createRequest, fetchAboutInfo, fetchEvents, fetchInventory, fetchPackages } from '../api/api';
import { formatDisplayDate, timeToMinutes } from '../utils/dateTime';
import { getPackagesForGuestCount, recommendPackage } from '../utils/packageRecommendation';
import { getPackageAvailability } from '../utils/packageAvailability';
import '../styles/make-request.css';

function generateId(prefix = 'BK') {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const random = () => letters[Math.floor(Math.random() * letters.length)];
  const number = String(Math.floor(1 + Math.random() * 9999)).padStart(4, '0');
  return `${prefix}-${random()}${random()}${number}`;
}

const EMPTY_FORM = { title: '', venue: '', address: '', packageSuggestion: '', pax: '', date: '', endDate: '', timeStart: '', timeEnd: '' };
const REQUEST_DRAFT_PREFIX = 'rrc-request-draft:';
const DEFAULT_SERVICE_AGREEMENT = 'By submitting a booking request, I confirm that the event details I provided are accurate. I understand that this request is subject to RRC availability and admin approval; submitting it does not confirm the booking. RRC will confirm the package, price, payment schedule, and event arrangements with me. I agree to coordinate with RRC and follow the final agreed terms.';

const MARINDUQUE_LOCATIONS = {
  Boac: ['Agot', 'Agumaymayan', 'Amoingon', 'Apitong', 'Balagasan', 'Balaring', 'Balimbing', 'Balogo', 'Bamban', 'Bangbangalon', 'Bantad', 'Bantay', 'Bayuti', 'Binunga', 'Boi', 'Boton', 'Buliasnin', 'Bunganay', 'Caganhao', 'Canat', 'Catubugan', 'Cawit', 'Daig', 'Daypay', 'Duyay', 'Hinapulan', 'Ihatub', 'Isok I', 'Isok II Poblacion', 'Laylay', 'Lupac', 'Mahinhin', 'Mainit', 'Malbog', 'Maligaya', 'Malusak', 'Mansiwat', 'Mataas na Bayan', 'Maybo', 'Mercado', 'Murallon', 'Ogbac', 'Pawa', 'Pili', 'Poctoy', 'Poras', 'Puting Buhangin', 'Puyog', 'Sabong', 'San Miguel', 'Santol', 'Sawi', 'Tabi', 'Tabigue', 'Tagwak', 'Tambunan', 'Tampus', 'Tanza', 'Tugos', 'Tumagabok', 'Tumapon'],
  Gasan: ['Antipolo', 'Bachao Ibaba', 'Bachao Ilaya', 'Bacongbacong', 'Bahi', 'Bangbang', 'Banot', 'Banuyo', 'Barangay I', 'Barangay II', 'Barangay III', 'Bognuyan', 'Cabugao', 'Dawis', 'Dili', 'Libtangin', 'Mahunig', 'Mangiliol', 'Masiga', 'Matandang Gasan', 'Pangi', 'Pingan', 'Tabionan', 'Tapuyan', 'Tiguion'],
  Mogpog: ['Anapog-Sibucao', 'Argao', 'Balanacan', 'Banto', 'Bintakay', 'Bocboc', 'Butansapa', 'Candahon', 'Capayang', 'Danao', 'Dulong Bayan', 'Gitnang Bayan', 'Guisian', 'Hinadharan', 'Hinanggayon', 'Ino', 'Janagdong', 'Lamesa', 'Laon', 'Magapua', 'Malayak', 'Malusak', 'Mampaitan', 'Mangyan-Mababad', 'Market Site', 'Mataas na Bayan', 'Mendez', 'Nangka I', 'Nangka II', 'Paye', 'Pili', 'Puting Buhangin', 'Sayao', 'Silangan', 'Sumangga', 'Tarug', 'Villa Mendez'],
  'Sta. Cruz': ['Alobo', 'Angas', 'Aturan', 'Bagong Silang Poblacion', 'Baguidbirin', 'Baliis', 'Balogo', 'Banahaw Poblacion', 'Bangcuangan', 'Banogbog', 'Biga', 'Botilao', 'Buyabod', 'Dating Bayan', 'Devilla', 'Dolores', 'Haguimit', 'Hupi', 'Ipil', 'Jolo', 'Kaganhao', 'Kalangkang', 'Kamandugan', 'Kasily', 'Kilo-kilo', 'Kinyaman', 'Labo', 'Lamesa', 'Landy', 'Lapu-lapu Poblacion', 'Libjo', 'Lipa', 'Lusok', 'Maharlika Poblacion', 'Makulapnit', 'Maniwaya', 'Manlibunan', 'Masaguisi', 'Masalukot', 'Matalaba', 'Mongpong', 'Morales', 'Napo', 'Pag-asa Poblacion', 'Pantayin', 'Polo', 'Pulong-Parang', 'Punong', 'San Antonio', 'San Isidro', 'Tagum', 'Tamayo', 'Tambangan', 'Tawiran', 'Taytay'],
  Buenavista: ['Bagacay', 'Bagtingon', 'Barangay I', 'Barangay II', 'Barangay III', 'Barangay IV', 'Bicas-bicas', 'Caigangan', 'Daykitin', 'Libas', 'Malbog', 'Sihi', 'Timbo', 'Tungib-Lipata', 'Yook'],
  Torrijos: ['Bangwayin', 'Bayakbakin', 'Bolo', 'Bonliw', 'Buangan', 'Cabuyo', 'Cagpo', 'Dampulan', 'Kay Duke', 'Mabuhay', 'Makawayan', 'Malibago', 'Malinao', 'Maranlig', 'Marlangga', 'Matuyatuya', 'Nangka', 'Pakaskasan', 'Payanas', 'Poblacion', 'Poctoy', 'Sibuyao', 'Suha', 'Talawan', 'Tigwi'],
};

function normalizeLocation(value) {
  return String(value || '').trim().toLowerCase().replace(/[.,-]/g, ' ').replace(/\s+/g, ' ');
}

function findBarangay(city, value) {
  return (MARINDUQUE_LOCATIONS[city] || []).find((barangay) => normalizeLocation(barangay) === normalizeLocation(value));
}

function getLocalDateString() {
  const today = new Date();
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const day = String(today.getDate()).padStart(2, '0');
  return `${today.getFullYear()}-${month}-${day}`;
}

function getNextDateString(dateValue) {
  const [year, month, day] = String(dateValue || '').split('-').map(Number);
  if (!year || !month || !day) return '';
  const nextDate = new Date(year, month - 1, day + 1);
  return [
    nextDate.getFullYear(),
    String(nextDate.getMonth() + 1).padStart(2, '0'),
    String(nextDate.getDate()).padStart(2, '0'),
  ].join('-');
}

function getDateRange(startDate, endDate) {
  if (!startDate || !endDate || endDate < startDate) return [];
  const [year, month, day] = startDate.split('-').map(Number);
  const [endYear, endMonth, endDay] = endDate.split('-').map(Number);
  const current = new Date(year, month - 1, day);
  const end = new Date(endYear, endMonth - 1, endDay);
  const dates = [];
  while (current <= end) {
    dates.push([
      current.getFullYear(),
      String(current.getMonth() + 1).padStart(2, '0'),
      String(current.getDate()).padStart(2, '0'),
    ].join('-'));
    current.setDate(current.getDate() + 1);
  }
  return dates;
}

function isOvernightBooking(form) {
  const startMinutes = timeToMinutes(form.timeStart);
  const endMinutes = timeToMinutes(form.timeEnd);
  return startMinutes !== null && endMinutes !== null && endMinutes < startMinutes;
}

function readRequestDraft(userId) {
  try {
    return JSON.parse(sessionStorage.getItem(`${REQUEST_DRAFT_PREFIX}${userId || 'guest'}`) || 'null');
  } catch {
    return null;
  }
}

export default function MakeRequest() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [requestDraft] = useState(() => readRequestDraft(user?.id));

  // Tab flip
  const [activeTab, setActiveTab] = useState(requestDraft?.activeTab || 'book'); // 'book' | 'rent'

  // Form state (shared event fields)
  const [bookForm, setBookForm] = useState(requestDraft?.bookForm || EMPTY_FORM);
  const [rentForm, setRentForm] = useState(requestDraft?.rentForm || EMPTY_FORM);
  const [venueLocation, setVenueLocation] = useState({
    book: requestDraft?.venueLocation?.book || { city: '', barangay: '' },
    rent: requestDraft?.venueLocation?.rent || { city: '', barangay: '' },
  });
  const [bookAdditional, setBookAdditional] = useState(requestDraft?.bookAdditional || '');
  const [rentAdditional, setRentAdditional] = useState(requestDraft?.rentAdditional || '');
  const [rentDeliveryMethod, setRentDeliveryMethod] = useState(requestDraft?.rentDeliveryMethod || 'pickup');
  const [bookingPackages, setBookingPackages] = useState([]);
  const [bookingPackagesLoading, setBookingPackagesLoading] = useState(true);
  const [bookingPackagesError, setBookingPackagesError] = useState('');
  const [bookingCountsByDate, setBookingCountsByDate] = useState({});
  const [dailyBookingLimit, setDailyBookingLimit] = useState(2);
  const [availabilityLoading, setAvailabilityLoading] = useState(true);
  const [availabilityError, setAvailabilityError] = useState('');

  // Generated IDs
  const [bookingId, setBookingId] = useState(() => requestDraft?.bookingId || generateId('BK'));
  const [requestId, setRequestId] = useState(() => requestDraft?.requestId || generateId('RQ'));

  // Inventory
  const [inventoryGroups, setInventoryGroups] = useState([]);
  const inventoryRequestId = useRef(0);
  const [inventoryLoading, setInventoryLoading] = useState(true);
  const [inventoryError, setInventoryError] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedEquipment, setSelectedEquipment] = useState(requestDraft?.selectedEquipment || {});
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [openGroups, setOpenGroups] = useState({});

  // Submission state
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(null); // { type, id }
  const [error, setError] = useState('');
  const [serviceAgreement, setServiceAgreement] = useState(DEFAULT_SERVICE_AGREEMENT);
  const [agreementLoading, setAgreementLoading] = useState(true);
  const [agreementLoadError, setAgreementLoadError] = useState('');
  const [agreementOpen, setAgreementOpen] = useState(false);
  const [agreementAccepted, setAgreementAccepted] = useState(false);

  useEffect(() => {
    try {
      sessionStorage.setItem(`${REQUEST_DRAFT_PREFIX}${user?.id || 'guest'}`, JSON.stringify({
        activeTab,
        bookForm,
        rentForm,
        venueLocation,
        bookAdditional,
        rentAdditional,
        rentDeliveryMethod,
        bookingId,
        requestId,
        selectedEquipment,
      }));
    } catch (draftError) {
      console.error('Unable to save the request form draft:', draftError);
    }
  }, [
    activeTab,
    bookAdditional,
    bookForm,
    bookingId,
    rentAdditional,
    rentDeliveryMethod,
    rentForm,
    requestId,
    selectedEquipment,
    user?.id,
    venueLocation,
  ]);

  const loadInventory = useCallback(async () => {
    const requestId = inventoryRequestId.current + 1;
    inventoryRequestId.current = requestId;
    setInventoryLoading(true);
    setInventoryError('');
    try {
      const startDate = rentForm.date;
      const endDate = rentForm.endDate || rentForm.date;
      const data = await fetchInventory(startDate, endDate);
      if (requestId !== inventoryRequestId.current) return;
      const grouped = {};
      (Array.isArray(data?.items) ? data.items : []).forEach((item) => {
        const category = String(item.category || 'Other');
        if (!grouped[category]) grouped[category] = [];
        grouped[category].push(item);
      });
      const groups = Object.entries(grouped).map(([group, items]) => ({ group, items }));
      setInventoryGroups(groups);
      const currentItems = new Map(groups.flatMap(({ items }) => items.map((item) => [item.id, item])));
      setSelectedEquipment((previous) => Object.entries(previous).reduce((next, [id, quantity]) => {
        const item = currentItems.get(id);
        const available = Math.max(0, Number(item?.availableForDate ?? item?.stock) || 0);
        if (item && available > 0) next[id] = Math.min(quantity, available);
        return next;
      }, {}));
      setOpenGroups((previous) => {
        const next = {};
        groups.forEach(({ group }) => { next[group] = previous[group] ?? true; });
        return next;
      });
    } catch (err) {
      if (requestId === inventoryRequestId.current) {
        setInventoryError(err.message || 'Unable to load equipment inventory.');
      }
    } finally {
      if (requestId === inventoryRequestId.current) setInventoryLoading(false);
    }
  }, [rentForm.date, rentForm.endDate]);

  useEffect(() => {
    loadInventory();
  }, [loadInventory]);

  useEffect(() => {
    let active = true;
    fetchEvents()
      .then((data) => {
        if (!active) return;
        setBookingCountsByDate(data.bookingCountsByDate || {});
        setDailyBookingLimit(Number(data.dailyBookingLimit) || 2);
      })
      .catch((err) => {
        if (active) setAvailabilityError(err.message || 'Unable to load booking availability.');
      })
      .finally(() => {
        if (active) setAvailabilityLoading(false);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    fetchAboutInfo()
      .then((data) => {
        const agreement = data?.about?.service_agreement;
        if (typeof agreement === 'string' && agreement.trim()) {
          setServiceAgreement(agreement);
        }
      })
      .catch((err) => setAgreementLoadError(err.message || 'Unable to load the service agreement.'))
      .finally(() => setAgreementLoading(false));
  }, []);

  useEffect(() => {
    let active = true;
    setBookingPackagesLoading(true);
    setBookingPackagesError('');
    fetchPackages(bookForm.date, bookForm.endDate || bookForm.date)
      .then((data) => {
        if (active) {
          const packages = Array.isArray(data?.packages) ? data.packages : [];
          setBookingPackages(packages
            .filter((item) => String(item.section || '').toLowerCase() === 'cosupplier'));
        }
      })
      .catch((err) => {
        if (active) setBookingPackagesError(err.message || 'Unable to load package suggestions.');
      })
      .finally(() => {
        if (active) setBookingPackagesLoading(false);
      });

    return () => { active = false; };
  }, [bookForm.date, bookForm.endDate]);

  // All flat inventory items (for lookup)
  const allItems = useMemo(() =>
    inventoryGroups.flatMap(g => g.items),
    [inventoryGroups]
  );

  // Filtered groups by search
  const filteredGroups = useMemo(() => {
    const q = searchTerm.toLowerCase().trim();
    if (!q) return inventoryGroups;
    return inventoryGroups
      .map(g => ({ ...g, items: g.items.filter(i => String(i.name || '').toLowerCase().includes(q)) }))
      .filter(g => g.items.length > 0);
  }, [searchTerm, inventoryGroups]);

  // Selected items array with quantity
  const selectedItems = useMemo(() =>
    Object.keys(selectedEquipment).map(id => {
      const item = allItems.find(x => x.id === id);
      return item ? { ...item, qty: selectedEquipment[id] } : null;
    }).filter(Boolean),
    [selectedEquipment, allItems]
  );

  const packageRecommendation = useMemo(
    () => recommendPackage(
      bookingPackages.filter((pkg) => getPackageAvailability(pkg).available),
      bookForm.pax,
    ),
    [bookForm.pax, bookingPackages],
  );
  const packageOptions = useMemo(
    () => getPackagesForGuestCount(bookingPackages, bookForm.pax),
    [bookForm.pax, bookingPackages],
  );

  const handleToggleEquipment = (item) => {
    setSelectedEquipment(prev => {
      const next = { ...prev };
      if (next[item.id]) {
        delete next[item.id];
      } else {
        next[item.id] = 1;
      }
      return next;
    });
  };

  const handleQty = (itemId, change) => {
    const item = allItems.find(x => x.id === itemId);
    const maxStock = item?.availableForDate ?? item?.stock ?? 99;
    setSelectedEquipment(prev => {
      const current = prev[itemId] ?? 1;
      const next = Math.min(maxStock, Math.max(1, current + change));
      return { ...prev, [itemId]: next };
    });
  };

  const toggleGroup = (group) => {
    setOpenGroups(prev => ({ ...prev, [group]: !prev[group] }));
  };

  const toggleEquipmentDropdown = () => {
    const willOpen = !dropdownOpen;
    setDropdownOpen(willOpen);
    if (willOpen) loadInventory();
  };

  const resetFormState = () => {
    setBookForm(EMPTY_FORM);
    setRentForm(EMPTY_FORM);
    setVenueLocation({ book: { city: '', barangay: '' }, rent: { city: '', barangay: '' } });
    setBookAdditional('');
    setRentAdditional('');
    setRentDeliveryMethod('pickup');
    setSelectedEquipment({});
    setSearchTerm('');
    setDropdownOpen(false);
    setError('');
    setBookingId(generateId('BK'));
    setRequestId(generateId('RQ'));
  };

  const handleSubmit = async (type, hasAcceptedAgreement = false) => {
    const form = type === 'book' ? bookForm : rentForm;
    const additional = type === 'book' ? bookAdditional : rentAdditional;
    if (!user?.id) {
      setError('Please sign in before submitting a request.');
      return;
    }
    if (!form.title || !form.venue || !form.date || !form.timeStart || !form.timeEnd) {
      setError('Please fill out all required event details.');
      return;
    }
    if (type === 'book') {
      const startMinutes = timeToMinutes(form.timeStart);
      const endMinutes = timeToMinutes(form.timeEnd);
      if (startMinutes === null || endMinutes === null || endMinutes === startMinutes) {
        setError('The booking start and end times must be different.');
        return;
      }
    }
    if (type === 'book' && !/^\d+$/.test(String(form.pax))) {
      setError('Please enter a whole, non-negative number of guests.');
      return;
    }
    if (type === 'book' && form.packageSuggestion) {
      const selectedPackage = bookingPackages.find((pkg) => pkg.name === form.packageSuggestion);
      if (!selectedPackage || !getPackageAvailability(selectedPackage).available) {
        setError('That package is unavailable because its included equipment is out of stock or not linked to inventory. Please choose another package.');
        return;
      }
      if (!getPackagesForGuestCount(bookingPackages, form.pax).some((pkg) => pkg.id === selectedPackage.id)) {
        setError('That package does not fit the number of guests. Please choose a package with enough capacity.');
        return;
      }
    }
    const location = venueLocation[type];
    const barangay = findBarangay(location.city, location.barangay);
    if (!location.city || !barangay) {
      setError('Please choose a city and select a valid barangay from the suggestions.');
      return;
    }
    if (form.date < getLocalDateString()) {
      setError('Please choose today or a future event date.');
      return;
    }
    if (form.endDate && form.endDate < form.date) {
      setError('The event end date must be on or after the start date.');
      return;
    }
    if (type === 'book') {
      const selectedEndDate = form.endDate || form.date;
      const effectiveEndDate = isOvernightBooking(form) && selectedEndDate === form.date
        ? getNextDateString(form.date)
        : selectedEndDate;
      const fullDate = getDateRange(form.date, effectiveEndDate)
        .find((date) => (bookingCountsByDate[date] || 0) >= dailyBookingLimit);
      if (fullDate) {
        setError(`The event date ${formatDisplayDate(fullDate)} is fully booked. Please choose another date.`);
        return;
      }
    }
    if (type === 'rent' && selectedItems.length === 0) {
      setError('Please select at least one equipment item.');
      return;
    }
    if (type === 'book' && agreementLoadError) {
      setError('The service agreement could not be loaded. Please refresh the page before booking.');
      return;
    }
    if (type === 'book' && agreementLoading) {
      setError('Please wait while the service agreement loads.');
      return;
    }
    if (type === 'book' && !hasAcceptedAgreement) {
      setAgreementAccepted(false);
      setAgreementOpen(true);
      return;
    }
    if (type === 'book' && !agreementAccepted) {
      return;
    }

    const id = type === 'book' ? bookingId : requestId;
    const overnight = type === 'book' && isOvernightBooking(form);
    const requestedEndDate = form.endDate || form.date;
    const endDate = overnight && requestedEndDate === form.date
      ? getNextDateString(form.date)
      : requestedEndDate;
    const payload = {
      type,
      id,
      customerId: user.id,
      title: form.title,
      venue: `${barangay}, ${location.city}`,
      ...(type === 'rent' ? { deliveryMethod: rentDeliveryMethod } : {}),
      ...(type === 'book' ? { pax: form.pax } : {}),
      date: form.date,
      endDate,
      address: form.address,
      ...(type === 'book' ? {
        packageSuggestion: form.packageSuggestion,
      } : {}),
      timeStart: form.timeStart,
      timeEnd: form.timeEnd,
      additional,
      equipment: type === 'rent' ? selectedItems : [],
      serviceAgreementAccepted: type === 'book' && agreementAccepted,
    };

    setSubmitting(true);
    setError('');
    setAgreementOpen(false);
    try {
      await createRequest(payload);
      sessionStorage.removeItem(`${REQUEST_DRAFT_PREFIX}${user?.id || 'guest'}`);
      setSubmitted({ type, id });
    } catch (err) {
      setError(err.message || 'Unable to submit request. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  // ── Success Screen ──────────────────────────────────────────────────────────
  if (submitted) {
    const isBook = submitted.type === 'book';
    return (
      <div className="request-wrapper">
        <div className="card-scene">
          <div className="success-card">
            <div className="success-icon-wrap">
              <svg viewBox="0 0 52 52" className="success-checkmark">
                <circle className="success-circle" cx="26" cy="26" r="25" fill="none" />
                <path className="success-check" fill="none" d="M14.1 27.2l7.1 7.2 16.7-16.8" />
              </svg>
            </div>
            <h2 className="success-title">Request Submitted!</h2>
            <p className="success-subtitle">
              Your {isBook ? 'booking' : 'rent'} request has been sent to the admin for evaluation.
            </p>
            <div className="success-id-box">
              <span className="success-id-label">{isBook ? 'Booking ID' : 'Request ID'}</span>
              <span className="success-id-value">{submitted.id}</span>
            </div>
            <p className="success-note">
              Please keep your {isBook ? 'Booking ID' : 'Request ID'} for reference. The admin will review your request and get back to you soon.
            </p>
            <div className="success-actions">
              <button
                className="success-btn primary"
                onClick={() => navigate('/my-requests')}
              >
                View My Requests
              </button>
              <button
                className="success-btn secondary"
                onClick={() => {
                  setSubmitted(null);
                  resetFormState();
                }}
              >
                Make Another Request
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ── Form Fields renderer ────────────────────────────────────────────────────
  const renderFields = (formValues, setForm, formKey) => (
    <div className="form-fields">
      {[
        { label: 'Title of Event', key: 'title', type: 'text' },
        ...(formKey === 'book' ? [{ label: 'No. of Guests', key: 'pax', type: 'number' }] : []),
        { label: formKey === 'book' ? 'Day Start' : 'Rental Start Date', key: 'date', type: 'date' },
        { label: formKey === 'book' ? 'Day End' : 'Rental End Date', key: 'endDate', type: 'date' },
        { label: 'Time Start', key: 'timeStart', type: 'time' },
        { label: 'Time End', key: 'timeEnd', type: 'time' },
      ].map(({ label, key, type }) => (
        <div className="field-row" key={key}>
          <label className="field-label" htmlFor={`${formKey}-${key}`}>{label}</label>
          <input
            id={`${formKey}-${key}`}
            className="field-input"
            type={type}
            value={formValues[key]}
            min={key === 'date'
              ? getLocalDateString()
              : key === 'endDate'
                ? formValues.date || getLocalDateString()
                : key === 'pax' ? '0' : undefined}
            step={key === 'pax' ? '1' : undefined}
            inputMode={key === 'pax' ? 'numeric' : undefined}
            onChange={(e) => {
              if (key === 'pax' && !/^\d*$/.test(e.target.value)) return;
              const value = e.target.value;
              setForm((prev) => ({
                ...prev,
                [key]: value,
                ...(key === 'date'
                  ? { endDate: value && prev.endDate >= value ? prev.endDate : value }
                  : {}),
              }));
            }}
            required
          />
        </div>
      ))}
      {formKey === 'book' && formValues.date && (() => {
        const selectedEndDate = formValues.endDate || formValues.date;
        const effectiveEndDate = isOvernightBooking(formValues) && selectedEndDate === formValues.date
          ? getNextDateString(formValues.date)
          : selectedEndDate;
        const dates = getDateRange(formValues.date, effectiveEndDate);
        const fullDates = dates.filter((date) => (bookingCountsByDate[date] || 0) >= dailyBookingLimit);
        return (
          <div className={`field-help${fullDates.length ? ' booking-capacity-full' : ''}`} role="status">
            {availabilityLoading
              ? 'Loading booking availability…'
              : availabilityError
                ? 'Availability could not be loaded. We will verify it when you submit.'
                : fullDates.length
                  ? `Fully booked: ${fullDates.map(formatDisplayDate).join(', ')}. Please choose another date.`
                  : effectiveEndDate > formValues.date
                    ? `This booking runs through ${formatDisplayDate(effectiveEndDate)}.`
                    : `Bookings per day: ${bookingCountsByDate[formValues.date] || 0}/${dailyBookingLimit}.`}
          </div>
        );
      })()}
      <div className="field-row venue-field-row">
        <label className="field-label" htmlFor={`${formKey}-venue-barangay`}>
          {formKey === 'rent' ? 'Event / Pickup Location' : 'Venue'}
        </label>
        <div className="venue-fields">
          <select
            className="field-input venue-city-input"
            value={venueLocation[formKey].city}
            onChange={(event) => {
              const city = event.target.value;
              setVenueLocation((previous) => ({
                ...previous,
                [formKey]: { city, barangay: '' },
              }));
              setForm((previous) => ({ ...previous, venue: '' }));
            }}
            required
          >
            <option value="">Select location</option>
            {Object.keys(MARINDUQUE_LOCATIONS).map((city) => <option key={city} value={city}>{city}</option>)}
          </select>
          <input
            id={`${formKey}-venue-barangay`}
            className="field-input venue-barangay-input"
            type="text"
            list={`${formKey}-barangay-options`}
            placeholder={venueLocation[formKey].city ? 'Start typing barangay...' : 'Select a location first'}
            value={venueLocation[formKey].barangay}
            disabled={!venueLocation[formKey].city}
            onChange={(event) => {
              const barangayValue = event.target.value;
              const city = venueLocation[formKey].city;
              const cityBarangays = MARINDUQUE_LOCATIONS[city] || [];
              const selectedBarangay = findBarangay(city, barangayValue);
              const isValidPrefix = !barangayValue || cityBarangays.some((barangay) =>
                normalizeLocation(barangay).startsWith(normalizeLocation(barangayValue)),
              );
              if (!isValidPrefix) return;
              setVenueLocation((previous) => ({
                ...previous,
                [formKey]: { ...previous[formKey], barangay: barangayValue },
              }));
              setForm((previous) => ({
                ...previous,
                venue: selectedBarangay ? `${selectedBarangay}, ${city}` : '',
              }));
            }}
            onBlur={() => {
              const city = venueLocation[formKey].city;
              const selectedBarangay = findBarangay(city, venueLocation[formKey].barangay);
              if (selectedBarangay) return;
              setVenueLocation((previous) => ({
                ...previous,
                [formKey]: { ...previous[formKey], barangay: '' },
              }));
              setForm((previous) => ({ ...previous, venue: '' }));
            }}
            required
          />
          <datalist id={`${formKey}-barangay-options`}>
            {(MARINDUQUE_LOCATIONS[venueLocation[formKey].city] || []).map((barangay) => (
              <option key={barangay} value={barangay} />
            ))}
          </datalist>
        </div>
      </div>
      <div className="field-row">
        <label className="field-label" htmlFor={`${formKey}-address`}>Landmark / Full Address</label>
        <input
          id={`${formKey}-address`}
          className="field-input"
          type="text"
          placeholder="Street address, building, or nearby landmark (optional)"
          value={formValues.address || ''}
          onChange={(event) => setForm((previous) => ({ ...previous, address: event.target.value }))}
        />
      </div>
      {formKey === 'book' && (
        <>
          <div className="field-row">
            <label className="field-label" htmlFor="book-package-suggestion">Package Suggestion</label>
            <select
              id="book-package-suggestion"
              className="field-input"
              disabled={bookingPackagesLoading || Boolean(bookingPackagesError)}
              value={formValues.packageSuggestion || ''}
              onChange={(event) => setForm((previous) => ({ ...previous, packageSuggestion: event.target.value }))}
            >
              <option value="">No preference</option>
              {bookingPackagesLoading && <option disabled>Loading packages...</option>}
              {packageOptions.map((pkg) => (
                <option
                  key={pkg.id}
                  value={pkg.name}
                  disabled={!getPackageAvailability(pkg).available}
                >
                  {pkg.name.toUpperCase()}
                  {!getPackageAvailability(pkg).available
                    ? ' (Unavailable)'
                    : pkg.id === packageRecommendation?.pkg.id ? ' (Recommended)' : ''}
                </option>
              ))}
            </select>
            {bookForm.pax && packageOptions.length === 0 && (
              <div className="field-help">
                No package with a listed capacity can accommodate {bookForm.pax} guests. Contact RRC for a custom setup.
              </div>
            )}
          </div>
          {(() => {
            const selectedPackage = bookingPackages.find((pkg) => pkg.name === formValues.packageSuggestion);
            const packageToShow = selectedPackage || packageRecommendation?.pkg;
            if (!packageToShow) {
              return (
                <div className="package-suggestion-hint">
                  {formValues.pax
                    ? 'Package recommendations are unavailable for the current package list.'
                    : 'Enter the number of guests to see the best-fit package.'}
                </div>
              );
            }

            const isRecommended = packageToShow.id === packageRecommendation?.pkg.id;
            return (
              <section className={`package-suggestion-card${isRecommended ? ' recommended' : ''}`}>
                <div className="package-suggestion-heading">
                  <div>
                    <span className="package-suggestion-eyebrow">
                      {isRecommended
                        ? formValues.packageSuggestion === packageToShow.name
                          ? 'Recommended package selected'
                          : 'Best fit for your guest count'
                        : 'Selected package details'}
                    </span>
                    <h3>{packageToShow.name} - {packageToShow.subtitle}</h3>
                    {packageToShow.occasion && <p>{packageToShow.occasion}</p>}
                    {isRecommended && formValues.packageSuggestion !== packageToShow.name && (
                      <button
                        type="button"
                        className="package-select-recommendation"
                        onClick={() => setForm((previous) => ({
                          ...previous,
                          packageSuggestion: packageToShow.name,
                        }))}
                      >
                        Use this package
                      </button>
                    )}
                  </div>
                  {(packageToShow.imageUrl || packageToShow.photo) && (
                    <img
                      className="package-suggestion-photo"
                      src={packageToShow.imageUrl || packageToShow.photo}
                      alt={`${packageToShow.name} equipment setup`}
                    />
                  )}
                  <div className="package-suggestion-price">
                    <strong>Php {Number(packageToShow.price || 0).toLocaleString('en-PH')}</strong>
                    {Number(packageToShow.promo) > 0 && (
                      <span>Promo: Php {Number(packageToShow.promo).toLocaleString('en-PH')}</span>
                    )}
                  </div>
                </div>
                {packageRecommendation?.exceedsCapacity && isRecommended && (
                  <p className="package-capacity-warning">
                    This package lists a capacity of up to {packageRecommendation.capacity} guests. Your event exceeds that; please contact RRC to confirm a suitable setup.
                  </p>
                )}
                {!isRecommended && packageRecommendation && (
                  <p className="package-recommendation-note">
                    Best fit for {formValues.pax} guests: {packageRecommendation.pkg.name} (up to {packageRecommendation.capacity} guests).
                    <button
                      type="button"
                      onClick={() => setForm((previous) => ({ ...previous, packageSuggestion: '' }))}
                    >
                      Show recommendation
                    </button>
                  </p>
                )}
                <div className="package-inclusions">
                  <strong>Included equipment and availability</strong>
                  {!getPackageAvailability(packageToShow).available && (
                    <p className="package-capacity-warning">
                      This package cannot be selected because one or more included items are unavailable or not linked to inventory.
                    </p>
                  )}
                  {(packageToShow.groups || []).length === 0 ? (
                    <p>Package equipment details are not listed.</p>
                  ) : (
                    packageToShow.groups.map((group) => (
                      <div className="package-inclusion-group" key={group.category}>
                        <span>{group.category}</span>
                        <ul>
                          {(group.items || []).map((item, index) => {
                            const itemAvailability = getPackageAvailability({ groups: [{ items: [item] }] });
                            const required = itemAvailability.unavailableItems[0]?.required;
                            return (
                              <li key={`${item.name}-${index}`}>
                                <span>{item.name}</span>
                                <span className={itemAvailability.available ? '' : 'out-of-stock'}>
                                  {item.qty || 'Included'} · {item.available == null
                                    ? 'not linked to inventory'
                                    : `${item.available} available`}
                                  {required && Number(item.available) < required ? ` (needs ${required})` : ''}
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    ))
                  )}
                </div>
                {packageToShow.note && <p className="package-suggestion-note">{packageToShow.note}</p>}
              </section>
            );
          })()}
          {bookingPackagesError && (
            <div className="field-help">Package suggestions are temporarily unavailable. You can still submit your request.</div>
          )}
        </>
      )}
      </div>
  );

  // ── Main Render ─────────────────────────────────────────────────────────────
  return (
    <div className="request-wrapper">
      <div className="card-scene single-card">

        {/* Tab Bar */}
        <div className="form-tab-bar">
          <div
            className={`tab ${activeTab === 'book' ? 'active-tab' : 'inactive-tab'}`}
            onClick={() => { setActiveTab('book'); setError(''); }}
          >
            BOOKING REQUEST
          </div>
          <div
            className={`tab ${activeTab === 'rent' ? 'active-tab' : 'inactive-tab'}`}
            onClick={() => { setActiveTab('rent'); setError(''); }}
          >
            RENT REQUEST
          </div>
        </div>

        {/* ── BOOKING REQUEST FORM ── */}
        {activeTab === 'book' && (
          <div className="form-body">
            <div className="form-id-row">
              <span className="form-id-label">Booking ID</span>
              <span className="form-id-value">{bookingId}</span>
            </div>
            <hr className="form-divider" />

            <div className="form-section-note">
              <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z"/></svg>
              You may suggest a package, but the admin will confirm the best fit or recommend a different option.
            </div>

            <p className="form-instruction"><em>Kindly fill out the following event details.</em></p>
            {renderFields(bookForm, setBookForm, 'book')}

            <p className="form-instruction additional-label"><em>If you have any additional requirements, please specify.</em></p>
            <textarea
              className="additional-input"
              rows="3"
              placeholder="e.g. Need extra extension cords, specific microphone setups, etc."
              value={bookAdditional}
              onChange={(e) => setBookAdditional(e.target.value)}
            />

            {error && <div className="form-error">{error}</div>}
            {agreementLoadError && (
              <div className="form-error">{agreementLoadError} Refresh the page to try again.</div>
            )}

            <div className="form-footer">
              <button
                type="button"
                className="confirm-btn"
                onClick={() => handleSubmit('book')}
                disabled={submitting || agreementLoading || Boolean(agreementLoadError)}
              >
                {agreementLoading ? 'LOADING AGREEMENT...' : submitting ? 'SUBMITTING...' : 'CONFIRM BOOKING REQUEST'}
              </button>
            </div>
          </div>
        )}

        {/* ── RENT REQUEST FORM ── */}
        {activeTab === 'rent' && (
          <div className="form-body">
            <div className="form-id-row">
              <span className="form-id-label">Request ID</span>
              <span className="form-id-value">{requestId}</span>
            </div>
            <hr className="form-divider" />

            <p className="form-instruction"><em>Kindly fill out the following event details.</em></p>
            <div className="rent-fulfillment-row">
              <div className="rent-fulfillment-options">
                <label className="field-choice">
                  <input
                    type="radio"
                    name="rent-delivery-method"
                    value="pickup"
                    checked={rentDeliveryMethod === 'pickup'}
                    onChange={() => setRentDeliveryMethod('pickup')}
                  />
                  Customer pickup
                </label>
                <label className="field-choice">
                  <input
                    type="radio"
                    name="rent-delivery-method"
                    value="delivery"
                    checked={rentDeliveryMethod === 'delivery'}
                    onChange={() => setRentDeliveryMethod('delivery')}
                  />
                  Deliver to me
                </label>
              </div>
            </div>
            {renderFields(rentForm, setRentForm, 'rent')}

            {/* Equipment Dropdown */}
            <div className="equipment-dropdown-wrapper">
              <div
                className="equipment-dropdown-header"
                onClick={toggleEquipmentDropdown}
              >
                <div>
                  <div>Select equipment for rent</div>
                  <div className="equipment-dropdown-subtitle">
                    <em>(<span className="auth-star">*</span> = requires RRC operator to avoid equipment damage or misuse)</em>
                  </div>
                </div>
                <span className={`dropdown-arrow ${dropdownOpen ? 'open' : ''}`}>▼</span>
              </div>

              {dropdownOpen && (
                <div className="equipment-dropdown-body open">
                  {/* Search */}
                  <div className="equip-search-wrapper">
                    <svg className="equip-search-icon" viewBox="0 0 24 24">
                      <path d="M15.5 14h-.79l-.28-.27A6.471 6.471 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"/>
                    </svg>
                    <input
                      type="text"
                      className="equip-search-input"
                      placeholder="Search equipment..."
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                    />
                    {searchTerm && (
                      <button className="equip-clear-btn" onClick={() => setSearchTerm('')}>✕</button>
                    )}
                  </div>

                  {inventoryLoading && inventoryGroups.length === 0 ? (
                    <div className="equip-loading">Loading equipment...</div>
                  ) : inventoryError && inventoryGroups.length === 0 ? (
                    <div className="equip-load-error" role="alert">
                      <span>{inventoryError}</span>
                      <button type="button" onClick={loadInventory}>Try again</button>
                    </div>
                  ) : filteredGroups.length === 0 ? (
                    <div className="equip-no-results">
                      {inventoryError
                        ? `Could not refresh inventory: ${inventoryError}`
                        : searchTerm
                          ? 'No equipment matching your search.'
                          : 'No equipment is currently listed in inventory.'}
                    </div>
                  ) : (
                    <div id="equipmentList">
                      {inventoryLoading && <div className="equip-loading">Refreshing inventory...</div>}
                      {inventoryError && <div className="equip-load-error" role="alert">{inventoryError}</div>}
                      {filteredGroups.map((group) => (
                        <div key={group.group}>
                          <div
                            className="equip-group-header"
                            onClick={() => toggleGroup(group.group)}
                          >
                            <span className="equip-group-name">{group.group}</span>
                            <span className="equip-group-count">{group.items.length} items</span>
                            <span className={`equip-group-chevron ${openGroups[group.group] ? 'open' : ''}`}>▶</span>
                          </div>
                          {openGroups[group.group] && group.items.map((item) => {
                            const available = Math.max(0, Number(item.availableForDate ?? item.stock) || 0);
                            return (
                              <label
                                key={item.id}
                                className={`equipment-item ${selectedEquipment[item.id] ? 'checked' : ''} ${available === 0 ? 'out-of-stock' : ''}`}
                              >
                                <input
                                  type="checkbox"
                                  checked={Boolean(selectedEquipment[item.id])}
                                  onChange={() => available > 0 && handleToggleEquipment(item)}
                                  disabled={available === 0}
                                />
                                <span className="equipment-name">
                                  {item.name}
                                  {item.requiresAuth && <span className="equipment-auth-badge"> *</span>}
                                </span>
                                <span className="equipment-stock">
                                  {available} available
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Selected Equipment Summary */}
            {selectedItems.length > 0 && (
              <div className="selected-equip-section">
                <div className="selected-equip-label">
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>
                  Selected Equipment ({selectedItems.length} item{selectedItems.length > 1 ? 's' : ''})
                </div>
                <div className="selected-equip-chips">
                  {selectedItems.map((item) => (
                    <div key={item.id} className={`equip-chip ${item.requiresAuth ? 'chip-auth' : ''}`}>
                      <div className="chip-info">
                        <span className="chip-name">{item.name}</span>
                        {item.requiresAuth && (
                          <span className="chip-auth-note">Requires RRC operator</span>
                        )}
                      </div>
                      <div className="chip-stepper">
                        <button
                          type="button"
                          className="stepper-btn minus"
                          onClick={() => handleQty(item.id, -1)}
                          disabled={item.qty <= 1}
                        >−</button>
                        <span className="stepper-qty">{item.qty}</span>
                        <button
                          type="button"
                          className="stepper-btn plus"
                          onClick={() => handleQty(item.id, 1)}
                          disabled={item.qty >= (item.availableForDate ?? item.stock)}
                          title={item.qty >= (item.availableForDate ?? item.stock)
                            ? `Max available: ${item.availableForDate ?? item.stock}`
                            : `Add more (max ${item.availableForDate ?? item.stock})`}
                        >+</button>
                      </div>
                      <button
                        type="button"
                        className="chip-remove"
                        onClick={() => handleToggleEquipment(item)}
                        title="Remove"
                      >✕</button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <p className="form-instruction additional-label"><em>If you have any additional requirements, please specify.</em></p>
            <textarea
              className="additional-input"
              rows="3"
              placeholder="e.g. Delivery instructions, setup notes, etc."
              value={rentAdditional}
              onChange={(e) => setRentAdditional(e.target.value)}
            />

            {error && <div className="form-error">{error}</div>}

            <div className="form-footer">
              <button
                type="button"
                className="confirm-btn"
                onClick={() => handleSubmit('rent')}
                disabled={submitting}
              >
                {submitting ? 'SUBMITTING...' : 'CONFIRM RENT REQUEST'}
              </button>
            </div>
          </div>
        )}

        {agreementOpen && (
          <div className="agreement-modal-backdrop" role="presentation">
            <section
              className="agreement-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="agreement-modal-title"
            >
              <button
                type="button"
                className="agreement-modal-close"
                aria-label="Close service agreement"
                onClick={() => setAgreementOpen(false)}
              >
                ×
              </button>
              <h2 id="agreement-modal-title">Service Agreement</h2>
              <div className="agreement-modal-copy">{serviceAgreement}</div>
              <label className="agreement-accept-row">
                <input
                  type="checkbox"
                  checked={agreementAccepted}
                  onChange={(event) => setAgreementAccepted(event.target.checked)}
                />
                <span>I have read and agree to the service agreement.</span>
              </label>
              <div className="agreement-modal-actions">
                <button
                  type="button"
                  className="agreement-cancel-btn"
                  onClick={() => setAgreementOpen(false)}
                  disabled={submitting}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="agreement-accept-btn"
                  onClick={() => handleSubmit('book', true)}
                  disabled={!agreementAccepted || submitting}
                >
                  {submitting ? 'SUBMITTING...' : 'AGREE & SUBMIT BOOKING'}
                </button>
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
