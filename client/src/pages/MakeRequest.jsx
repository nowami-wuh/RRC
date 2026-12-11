import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { createRequest, fetchAboutInfo, fetchEvents, fetchInventory, fetchPackages, updateRequest } from '../api/api';
import { formatDisplayDate, timeToMinutes } from '../utils/dateTime';
import { getPackagePaxLabel, getPackagesForGuestCount, recommendPackage } from '../utils/packageRecommendation';
import { getPackageAvailability } from '../utils/packageAvailability';
import '../styles/make-request.css';

function generateId(prefix = 'BK') {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const random = () => letters[Math.floor(Math.random() * letters.length)];
  const number = String(Math.floor(1 + Math.random() * 9999)).padStart(4, '0');
  return `${prefix}-${random()}${random()}${number}`;
}

const EMPTY_FORM = { title: '', eventType: '', venue: '', address: '', packageSuggestion: '', pax: '', date: '', endDate: '', timeStart: '', timeEnd: '' };
const REQUEST_DRAFT_PREFIX = 'rrc-request-draft:';
const DEFAULT_SERVICE_AGREEMENT = 'By submitting a booking request, I confirm that the event details I provided are accurate. I understand that this request is subject to RRC availability and admin approval; submitting it does not confirm the booking. RRC will confirm the package, price, payment schedule, and event arrangements with me. I agree to coordinate with RRC and follow the final agreed terms.';
const EVENT_TYPES = [
  'Birthday',
  'Wedding',
  'Anniversary',
  'Corporate event',
  'School event',
  'Concert or live performance',
  'Community event',
  'Religious event',
  'Other',
];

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
    const key = `${REQUEST_DRAFT_PREFIX}${userId || 'guest'}`;
    const saved = localStorage.getItem(key) || sessionStorage.getItem(key);
    return JSON.parse(saved || 'null');
  } catch {
    return null;
  }
}

function removeRequestDraft(userId) {
  const key = `${REQUEST_DRAFT_PREFIX}${userId || 'guest'}`;
  try {
    localStorage.removeItem(key);
    sessionStorage.removeItem(key);
  } catch (draftError) {
    console.error('Unable to clear the request form draft:', draftError);
  }
}

function getSavedVenueLocation(venue) {
  const parts = String(venue || '').split(',').map((part) => part.trim());
  const city = Object.keys(MARINDUQUE_LOCATIONS).find((name) =>
    normalizeLocation(name) === normalizeLocation(parts[parts.length - 1]),
  ) || '';
  return {
    city,
    barangay: city ? findBarangay(city, parts.slice(0, -1).join(', ')) || '' : '',
  };
}

function getSelectedEquipmentMap(equipment) {
  const items = Array.isArray(equipment)
    ? equipment
    : equipment && typeof equipment === 'object'
      ? Object.values(equipment).flatMap((group) => Array.isArray(group) ? group : [])
      : [];
  return items.reduce((selected, item) => {
    const id = item?.id || item?.itemCode || item?.item_code || item?.code;
    const quantity = Number.parseInt(item?.qty ?? item?.quantity ?? 1, 10);
    if (id && quantity > 0) selected[String(id)] = quantity;
    return selected;
  }, {});
}

export default function MakeRequest() {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const editingRequest = location.state?.editRequest || null;
  const [requestDraft] = useState(() => readRequestDraft(user?.id));
  const savedEditRequestId = editingRequest?.id || requestDraft?.editRequestId || '';
  const savedEditRequestType = editingRequest?.type || requestDraft?.editRequestType || '';
  const editingEvent = editingRequest?.event || {};

  // Tab flip
  const [activeTab, setActiveTab] = useState(editingRequest?.type || requestDraft?.activeTab || 'book');

  // Form state (shared event fields)
  const [bookForm, setBookForm] = useState(() => editingRequest?.type === 'book'
    ? {
      ...EMPTY_FORM,
      title: editingEvent.title || '',
      eventType: editingEvent.eventType || '',
      venue: editingEvent.venue || '',
      address: editingEvent.address || '',
      packageSuggestion: editingEvent.packageSuggestion || '',
      pax: String(editingEvent.pax ?? ''),
      date: editingEvent.date || '',
      endDate: editingEvent.endDate || '',
      timeStart: editingEvent.timeStart || '',
      timeEnd: editingEvent.timeEnd || '',
    }
    : { ...EMPTY_FORM, ...(requestDraft?.bookForm || {}) });
  const [rentForm, setRentForm] = useState(() => editingRequest?.type === 'rent'
    ? {
      ...EMPTY_FORM,
      title: editingEvent.title || '',
      eventType: editingEvent.eventType || '',
      venue: editingEvent.venue || '',
      address: editingEvent.address || '',
      date: editingEvent.date || '',
      endDate: editingEvent.endDate || '',
      timeStart: editingEvent.timeStart || '',
      timeEnd: editingEvent.timeEnd || '',
    }
    : { ...EMPTY_FORM, ...(requestDraft?.rentForm || {}) });
  const [venueLocation, setVenueLocation] = useState({
    book: editingRequest?.type === 'book'
      ? getSavedVenueLocation(editingEvent.venue)
      : requestDraft?.venueLocation?.book || { city: '', barangay: '' },
    rent: editingRequest?.type === 'rent'
      ? getSavedVenueLocation(editingEvent.venue)
      : requestDraft?.venueLocation?.rent || { city: '', barangay: '' },
  });
  const [bookAdditional, setBookAdditional] = useState(() => editingRequest?.type === 'book'
    ? editingRequest.additional || ''
    : requestDraft?.bookAdditional || '');
  const [rentAdditional, setRentAdditional] = useState(() => editingRequest?.type === 'rent'
    ? editingRequest.additional || ''
    : requestDraft?.rentAdditional || '');
  const [rentDeliveryMethod, setRentDeliveryMethod] = useState(
    editingEvent.deliveryMethod || requestDraft?.rentDeliveryMethod || 'pickup',
  );
  const [bookingPackages, setBookingPackages] = useState([]);
  const [pricingCatalog, setPricingCatalog] = useState([]);
  const [packageManuallySelected, setPackageManuallySelected] = useState(
    Boolean(editingEvent.packageSuggestion || requestDraft?.packageManuallySelected),
  );
  const [bookingPackagesLoading, setBookingPackagesLoading] = useState(true);
  const [bookingPackagesError, setBookingPackagesError] = useState('');
  const [bookingCountsByDate, setBookingCountsByDate] = useState({});
  const [dailyBookingLimit, setDailyBookingLimit] = useState(3);
  const [availabilityLoading, setAvailabilityLoading] = useState(true);
  const [availabilityError, setAvailabilityError] = useState('');

  // Generated IDs
  const [bookingId, setBookingId] = useState(() => editingRequest?.type === 'book'
    ? editingRequest.id
    : requestDraft?.bookingId || generateId('BK'));
  const [requestId, setRequestId] = useState(() => editingRequest?.type === 'rent'
    ? editingRequest.id
    : requestDraft?.requestId || generateId('RQ'));
  const [editRequestId, setEditRequestId] = useState(savedEditRequestId);
  const [editRequestType, setEditRequestType] = useState(savedEditRequestType);

  // Inventory
  const [inventoryGroups, setInventoryGroups] = useState([]);
  const inventoryRequestId = useRef(0);
  const [inventoryLoading, setInventoryLoading] = useState(true);
  const [inventoryError, setInventoryError] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedEquipment, setSelectedEquipment] = useState(() => editingRequest
    ? getSelectedEquipmentMap(editingRequest.equipment)
    : requestDraft?.selectedEquipment || {});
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
  const [agreementRead, setAgreementRead] = useState(false);
  const agreementCopyRef = useRef(null);

  useEffect(() => {
    if (submitted) return;
    try {
      const key = `${REQUEST_DRAFT_PREFIX}${user?.id || 'guest'}`;
      localStorage.setItem(key, JSON.stringify({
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
        packageManuallySelected,
        editRequestId,
        editRequestType,
      }));
      sessionStorage.removeItem(key);
    } catch (draftError) {
      console.error('Unable to save the request form draft:', draftError);
    }
  }, [
    activeTab,
    bookAdditional,
    bookForm,
    bookingId,
    packageManuallySelected,
    editRequestId,
    editRequestType,
    rentAdditional,
    rentDeliveryMethod,
    rentForm,
    requestId,
    selectedEquipment,
    submitted,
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
      const data = await fetchInventory(
        startDate,
        endDate,
        editRequestId,
        rentForm.timeStart,
        rentForm.timeEnd,
      );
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
  }, [editRequestId, rentForm.date, rentForm.endDate, rentForm.timeStart, rentForm.timeEnd]);

  useEffect(() => {
    loadInventory();
  }, [loadInventory]);

  useEffect(() => {
    let active = true;
    fetchEvents()
      .then((data) => {
        if (!active) return;
        setBookingCountsByDate(data.bookingCountsByDate || {});
        setDailyBookingLimit(Number(data.dailyBookingLimit) || 3);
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
    if (!agreementOpen || !agreementCopyRef.current) return;
    const agreementCopy = agreementCopyRef.current;
    agreementCopy.scrollTop = 0;
    setAgreementRead(agreementCopy.scrollHeight <= agreementCopy.clientHeight + 1);
  }, [agreementOpen, serviceAgreement]);

  useEffect(() => {
    let active = true;
    setBookingPackagesLoading(true);
    setBookingPackagesError('');
    fetchPackages(bookForm.date, bookForm.endDate || bookForm.date, bookForm.timeStart, bookForm.timeEnd)
      .then((data) => {
        if (active) {
          const packages = Array.isArray(data?.packages) ? data.packages : [];
          setPricingCatalog(packages);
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
  }, [bookForm.date, bookForm.endDate, bookForm.timeStart, bookForm.timeEnd]);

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
  const rentalEstimate = useMemo(() => {
    const equipmentPrices = pricingCatalog.filter((item) =>
      ['equipment', 'effects'].includes(String(item.section || '').toLowerCase()),
    );
    return selectedItems.reduce((estimate, item) => {
      const match = equipmentPrices.find((price) =>
        String(price.name || '').trim().toLowerCase() === String(item.name || '').trim().toLowerCase(),
      );
      if (!match) return { ...estimate, unpricedItems: estimate.unpricedItems + 1 };
      return {
        total: estimate.total + (Number(match.price) || 0) * item.qty,
        unpricedItems: estimate.unpricedItems,
      };
    }, { total: 0, unpricedItems: 0 });
  }, [pricingCatalog, selectedItems]);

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

  useEffect(() => {
    const selectedPackage = bookingPackages.find((pkg) => pkg.name === bookForm.packageSuggestion);
    if (!packageRecommendation) {
      const hasValidPax = /^\d+$/.test(String(bookForm.pax));
      const noCapacityMatch = !bookingPackagesLoading
        && !bookingPackagesError
        && bookingPackages.length > 0
        && hasValidPax
        && packageOptions.length === 0;
      const selectedPackageUnavailable = !bookingPackagesLoading
        && !bookingPackagesError
        && Boolean(bookForm.packageSuggestion)
        && (!selectedPackage
          || !packageOptions.some((pkg) => pkg.id === selectedPackage.id)
          || !getPackageAvailability(selectedPackage).available);
      if (noCapacityMatch || selectedPackageUnavailable) {
        setPackageManuallySelected(false);
        setBookForm((previous) => previous.packageSuggestion
          ? { ...previous, packageSuggestion: '' }
          : previous);
      }
      return;
    }

    const stillFits = selectedPackage
      && packageOptions.some((pkg) => pkg.id === selectedPackage.id)
      && getPackageAvailability(selectedPackage).available;
    if (packageManuallySelected && stillFits) return;
    if (packageManuallySelected && !stillFits) setPackageManuallySelected(false);
    setBookForm((previous) => previous.packageSuggestion === packageRecommendation.pkg.name
      ? previous
      : { ...previous, packageSuggestion: packageRecommendation.pkg.name });
  }, [
    bookForm.packageSuggestion,
    bookForm.pax,
    bookingPackages,
    bookingPackagesError,
    bookingPackagesLoading,
    packageManuallySelected,
    packageOptions,
    packageRecommendation,
  ]);

  const requestEstimate = useMemo(() => {
    const selectedPackage = bookingPackages.find((pkg) => pkg.name === bookForm.packageSuggestion)
      || packageRecommendation?.pkg;
    if (!selectedPackage || !packageOptions.some((pkg) => pkg.id === selectedPackage.id)) return null;

    const city = venueLocation.book.city;
    const mobilization = city ? pricingCatalog.find((item) => (
      String(item.section || '').toLowerCase() === 'misc'
      && String(item.name || '').toLowerCase().includes('mobilization fee')
      && normalizeLocation(item.name).includes(normalizeLocation(city))
    )) : null;
    const mobilizationFee = Number(String(mobilization?.subtitle || '').replace(/[^0-9.]/g, '')) || 0;
    const durationConfig = pricingCatalog.find((item) => (
      String(item.name || '').trim().toLowerCase() === 'booking duration'
    ));
    const extensionConfig = pricingCatalog.find((item) => (
      String(item.name || '').trim().toLowerCase() === 'booking duration extension'
    ));
    const baseHours = Number(String(durationConfig?.subtitle || '').match(/[\d.]+/)?.[0]) || 4;
    const extensionRate = Number(extensionConfig?.price)
      || Number(String(extensionConfig?.subtitle || '').replace(/,/g, '').match(/[\d.]+/)?.[0])
      || 2500;
    const startMinutes = timeToMinutes(bookForm.timeStart);
    const endMinutes = timeToMinutes(bookForm.timeEnd);
    const durationMinutes = startMinutes === null || endMinutes === null
      ? 0
      : (endMinutes >= startMinutes ? endMinutes : endMinutes + 24 * 60) - startMinutes;
    const extensionHours = Math.max(0, Math.ceil((durationMinutes - baseHours * 60) / 60));
    const extensionFee = extensionHours * extensionRate;
    const packagePrice = Number(selectedPackage.price) || 0;

    return {
      packageName: selectedPackage.name,
      packagePrice,
      mobilizationFee,
      extensionHours,
      extensionFee,
      total: packagePrice + mobilizationFee + extensionFee,
    };
  }, [bookForm.packageSuggestion, bookForm.timeEnd, bookForm.timeStart, bookingPackages, packageRecommendation, pricingCatalog, venueLocation.book.city]);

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
    setOpenGroups({});
    setPackageManuallySelected(false);
    setError('');
    setBookingId(generateId('BK'));
    setRequestId(generateId('RQ'));
    setEditRequestId('');
    setEditRequestType('');
    removeRequestDraft(user?.id);
  };

  const handleSubmit = async (type, hasAcceptedAgreement = false) => {
    const form = type === 'book' ? bookForm : rentForm;
    const additional = type === 'book' ? bookAdditional : rentAdditional;
    if (!user?.id) {
      setError('Please sign in before submitting a request.');
      return;
    }
    if (!form.title || !form.eventType || !form.venue || !form.date || !form.timeStart || !form.timeEnd) {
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
      setError('Please choose a city and barangay.');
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
    if (type === 'book' && !editRequestId && agreementLoadError) {
      setError('The service agreement could not be loaded. Please refresh the page before booking.');
      return;
    }
    if (type === 'book' && !editRequestId && agreementLoading) {
      setError('Please wait while the service agreement loads.');
      return;
    }
    if (type === 'book' && !editRequestId && !hasAcceptedAgreement) {
      setAgreementAccepted(false);
      setAgreementRead(false);
      setAgreementOpen(true);
      return;
    }
    if (type === 'book' && !editRequestId && (!agreementAccepted || !agreementRead)) {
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
      eventType: form.eventType,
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
      serviceAgreementAccepted: type === 'book' && !editRequestId && agreementAccepted,
    };

    const wasUpdate = Boolean(editRequestId);
    setSubmitting(true);
    setError('');
    setAgreementOpen(false);
    try {
      if (editRequestId && editRequestType === type) {
        const event = {
          title: form.title,
          eventType: form.eventType,
          venue: `${barangay}, ${location.city}`,
          ...(type === 'rent' ? { deliveryMethod: rentDeliveryMethod } : {}),
          ...(type === 'book' ? { pax: form.pax, packageSuggestion: form.packageSuggestion } : {}),
          date: form.date,
          endDate,
          address: form.address,
          timeStart: form.timeStart,
          timeEnd: form.timeEnd,
        };
        await updateRequest(editRequestId, {
          event,
          additional,
          equipment: type === 'rent' ? selectedItems : [],
        });
      } else {
        await createRequest(payload);
      }
      resetFormState();
      setSubmitted({ type, id, updated: wasUpdate });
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
            <h2 className="success-title">{submitted.updated ? 'Request Updated!' : 'Request Submitted!'}</h2>
            <p className="success-subtitle">
              {submitted.updated
                ? `Your ${isBook ? 'booking' : 'rent'} request changes were saved.`
                : `Your ${isBook ? 'booking' : 'rent'} request has been sent to the admin for evaluation.`}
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
        { label: 'Event name / title', key: 'title', type: 'text' },
        { label: 'Event type', key: 'eventType', type: 'select' },
        ...(formKey === 'book' ? [{ label: 'No. of Guests', key: 'pax', type: 'number' }] : []),
        { label: formKey === 'book' ? 'Day Start' : 'Rental Start Date', key: 'date', type: 'date' },
        { label: formKey === 'book' ? 'Day End' : 'Rental End Date', key: 'endDate', type: 'date' },
        { label: 'Time Start', key: 'timeStart', type: 'time' },
        { label: 'Time End', key: 'timeEnd', type: 'time' },
      ].map(({ label, key, type }) => (
        <div className="field-row" key={key}>
          <label className="field-label" htmlFor={`${formKey}-${key}`}>{label}</label>
          {type === 'select' ? (
            <select
              id={`${formKey}-${key}`}
              className="field-input"
              value={formValues[key] || ''}
              onChange={(event) => setForm((prev) => ({ ...prev, [key]: event.target.value }))}
              required
            >
              <option value="">Select event type</option>
              {EVENT_TYPES.map((eventType) => (
                <option key={eventType} value={eventType}>{eventType}</option>
              ))}
            </select>
          ) : (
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
          )}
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
          <select
            id={`${formKey}-venue-barangay`}
            className="field-input venue-barangay-input"
            value={venueLocation[formKey].barangay}
            disabled={!venueLocation[formKey].city}
            onChange={(event) => {
              const barangayValue = event.target.value;
              const city = venueLocation[formKey].city;
              const selectedBarangay = findBarangay(city, barangayValue);
              setVenueLocation((previous) => ({
                ...previous,
                [formKey]: { ...previous[formKey], barangay: barangayValue },
              }));
              setForm((previous) => ({
                ...previous,
                venue: selectedBarangay ? `${selectedBarangay}, ${city}` : '',
              }));
            }}
            required
          >
            <option value="">
              {venueLocation[formKey].city ? 'Select barangay' : 'Select a city first'}
            </option>
            {(MARINDUQUE_LOCATIONS[venueLocation[formKey].city] || []).map((barangay) => (
              <option key={barangay} value={barangay}>{barangay}</option>
            ))}
          </select>
        </div>
      </div>
      <div className="field-row address-field-row">
        <label className="field-label" htmlFor={`${formKey}-address`}>Nearby landmark / directions (optional)</label>
        <input
          id={`${formKey}-address`}
          className="field-input"
          type="text"
          placeholder="Add a landmark to help us find the selected barangay"
          value={formValues.address || ''}
          onChange={(event) => setForm((previous) => ({ ...previous, address: event.target.value }))}
        />
        <div className="field-help">Choose the city and barangay above for the event address.</div>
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
              onChange={(event) => {
                setPackageManuallySelected(Boolean(event.target.value));
                setForm((previous) => ({ ...previous, packageSuggestion: event.target.value }));
              }}
            >
              <option value="">Automatic best-fit package</option>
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
            {bookForm.pax && /^\d+$/.test(String(bookForm.pax)) && packageOptions.length === 0
              && !bookingPackagesLoading && !bookingPackagesError && bookingPackages.length > 0 && (
              <div className="field-help">
                No listed package matches {bookForm.pax} guests. Double-check your guest count. If it is correct, contact RRC through chat so an admin can recommend a package or combined setup.
              </div>
            )}
          </div>
          {(() => {
            const selectedPackage = bookingPackages.find((pkg) => pkg.name === formValues.packageSuggestion);
            const packageToShow = selectedPackage
              && packageOptions.some((pkg) => pkg.id === selectedPackage.id)
              ? selectedPackage
              : packageRecommendation?.pkg;
            if (!packageToShow) {
              if (bookForm.pax && packageOptions.length === 0) return null;
              return (
                <div className="package-suggestion-hint">
                  {formValues.pax
                    ? 'No package is currently available for the selected event time. Please contact RRC through chat for assistance.'
                    : 'Enter the number of guests to see the best-fit package.'}
                </div>
              );
            }

            const isRecommended = packageToShow.id === packageRecommendation?.pkg.id;
            const paxLabel = getPackagePaxLabel(packageToShow.note);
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
                    {paxLabel && (
                      <p className="package-suggestion-capacity">Caters for {paxLabel}</p>
                    )}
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
                {!isRecommended && packageRecommendation && (
                  <p className="package-recommendation-note">
                    Best fit for {formValues.pax} guests: {packageRecommendation.pkg.name} ({getPackagePaxLabel(packageRecommendation.pkg.note)}).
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
          {requestEstimate && (
            <section className="request-estimate-card" aria-live="polite">
              <h3>Estimated Bill</h3>
              <div><span>{requestEstimate.packageName}</span><strong>Php {requestEstimate.packagePrice.toLocaleString('en-PH')}</strong></div>
              {venueLocation.book.city && (
                <div><span>Estimated mobilization</span><strong>Php {requestEstimate.mobilizationFee.toLocaleString('en-PH')}</strong></div>
              )}
              {requestEstimate.extensionHours > 0 && (
                <div>
                  <span>Estimated duration extension ({requestEstimate.extensionHours} hr)</span>
                  <strong>Php {requestEstimate.extensionFee.toLocaleString('en-PH')}</strong>
                </div>
              )}
              <div className="request-estimate-total">
                <span>Estimated total</span>
                <strong>Php {requestEstimate.total.toLocaleString('en-PH')}</strong>
              </div>
              <p>Final pricing may change if you request extra equipment or services. The admin will confirm the final bill before approval.</p>
            </section>
          )}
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
          <button
            type="button"
            className={`tab ${activeTab === 'book' ? 'active-tab' : 'inactive-tab'}`}
            onClick={() => { setActiveTab('book'); setError(''); }}
          >
            BOOKING REQUEST
          </button>
          <button
            type="button"
            className={`tab ${activeTab === 'rent' ? 'active-tab' : 'inactive-tab'}`}
            onClick={() => { setActiveTab('rent'); setError(''); }}
          >
            RENT REQUEST
          </button>
        </div>

        {/* ── BOOKING REQUEST FORM ── */}
        {activeTab === 'book' && (
          <div className="form-body">
            <div className="form-id-row">
              <span className="form-id-label">{editRequestId ? 'Editing Booking ID' : 'Booking ID'}</span>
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
                disabled={submitting || (!editRequestId && (agreementLoading || Boolean(agreementLoadError)))}
              >
                {agreementLoading && !editRequestId ? 'LOADING AGREEMENT...' : submitting ? 'SAVING...' : editRequestId ? 'SAVE BOOKING CHANGES' : 'CONFIRM BOOKING REQUEST'}
              </button>
            </div>
          </div>
        )}

        {/* ── RENT REQUEST FORM ── */}
        {activeTab === 'rent' && (
          <div className="form-body">
            <div className="form-id-row">
              <span className="form-id-label">{editRequestId ? 'Editing Request ID' : 'Request ID'}</span>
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
              <button
                type="button"
                className="equipment-dropdown-header"
                onClick={toggleEquipmentDropdown}
              >
                <div>
                  <div>{selectedItems.length ? 'Add or change equipment' : 'Browse and add equipment'}</div>
                  <div className="equipment-dropdown-subtitle">
                    <em>(<span className="auth-star">*</span> = requires RRC operator to avoid equipment damage or misuse)</em>
                  </div>
                </div>
                <span className={`dropdown-arrow ${dropdownOpen ? 'open' : ''}`}>▼</span>
              </button>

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
                                  <button
                                    type="button"
                                    className="equip-group-header"
                                    onClick={() => toggleGroup(group.group)}
                                  >
                            <span className="equip-group-name">{group.group}</span>
                            <span className="equip-group-count">{group.items.length} items</span>
                            <span className={`equip-group-chevron ${openGroups[group.group] ? 'open' : ''}`}>▶</span>
                                  </button>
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
            {selectedItems.length > 0 && (
              <section className="request-estimate-card" aria-live="polite">
                <h3>Estimated Rental Bill</h3>
                {rentalEstimate.unpricedItems < selectedItems.length ? (
                  <div className="request-estimate-total">
                    <span>Priced catalog items</span>
                    <strong>Php {rentalEstimate.total.toLocaleString('en-PH')}</strong>
                  </div>
                ) : (
                  <p>No online rental rates are listed for these items yet; the admin will provide an estimate before approval.</p>
                )}
                {rentalEstimate.unpricedItems > 0 && (
                  <p>{rentalEstimate.unpricedItems} selected item{rentalEstimate.unpricedItems === 1 ? ' does' : 's do'} not have an online rental rate yet; the admin will include them in the confirmed quote.</p>
                )}
                <p>This estimate excludes any delivery or service fees that the admin confirms with you.</p>
              </section>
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
                {submitting ? 'SAVING...' : editRequestId ? 'SAVE RENT REQUEST CHANGES' : 'CONFIRM RENT REQUEST'}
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
              <div
                className="agreement-modal-copy"
                ref={agreementCopyRef}
                onScroll={(event) => {
                  const copy = event.currentTarget;
                  if (copy.scrollTop + copy.clientHeight >= copy.scrollHeight - 2) {
                    setAgreementRead(true);
                  }
                }}
              >
                {serviceAgreement}
              </div>
              {!agreementRead && (
                <p className="agreement-scroll-hint">Scroll to the end of the agreement to continue.</p>
              )}
              <label className="agreement-accept-row">
                <input
                  type="checkbox"
                  checked={agreementAccepted}
                  disabled={!agreementRead || submitting}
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
                  disabled={!agreementRead || !agreementAccepted || submitting}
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
