import { useEffect, useRef, useState } from 'react';
import {
  fetchAdminPackages,
  createAdminPackage,
  updateAdminPackage,
  deleteAdminPackage,
  fetchAdminInventory,
} from '../../api/api';

// ─── helpers ────────────────────────────────────────────────────────────────
function peso(n) {
  return Number(n).toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function getPackagePax(note) {
  const text = String(note || '');
  const explicit = text.match(/^PAX:\s*(.*?)\s*$/im);
  const existing = text.match(/(?:less than\s+\d+|\d+\s*[-–]\s*\d+|\d+\s+above|up to\s+\d+)\s+pax/i);
  const value = explicit ? explicit[1] : existing?.[0];
  return value ? value.replace(/\s*pax$/i, '').trim() : '';
}

function getPackageNotes(note) {
  return String(note || '').replace(/^PAX:.*(?:\r?\n|$)/gim, '').trim();
}

function formatPackageNote(pax, notes) {
  const lines = [];
  const capacity = pax.trim().replace(/\s*pax$/i, '').trim();
  if (capacity) lines.push(`PAX: ${capacity} pax`);
  if (notes.trim()) lines.push(notes.trim());
  return lines.join('\n');
}

function useToast() {
  const [toast, setToast] = useState({ show: false, msg: '', isError: false });
  const timerRef = useRef(null);

  function show(msg, isError = false) {
    clearTimeout(timerRef.current);
    setToast({ show: true, msg, isError });
    timerRef.current = setTimeout(
      () => setToast({ show: false, msg: '', isError: false }),
      3000
    );
  }

  return { toast, show };
}

// Modal backdrop click helper
function Overlay({ active, onClose, children }) {
  return (
    <div
      className={`apm-overlay${active ? ' active' : ''}`}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      {children}
    </div>
  );
}

// ─── SECTION KEYS ───────────────────────────────────────────────────────────
const SECTION_COSUPPLIER = 'cosupplier';
const SECTION_EQUIPMENT  = 'equipment';
const SECTION_EFFECTS    = 'effects';
const SECTION_MISC       = 'misc';

// ─── MAIN COMPONENT ─────────────────────────────────────────────────────────
export default function AdminPackages() {
  const { toast, show: showToast } = useToast();

  // ── data ──
  const [allPackages, setAllPackages]     = useState([]);
  const [inventoryList, setInventoryList] = useState([]);
  const [loading, setLoading]             = useState(true);
  const [error, setError]                 = useState('');

  // ── tabs: 'packages' | 'addons' | 'misc' ──
  const [activeTab, setActiveTab] = useState('packages');

  // ── collapsed package IDs ──
  const [collapsed, setCollapsed] = useState(new Set());

  // ── Edit Package Header modal ──
  const HEADER_EMPTY = { show: false, pkgId: null, name: '', title: '', occasion: '', pax: '', notes: '', imageUrl: '', price: '', promo: '', err: '' };
  const [headerModal, setHeaderModal] = useState(HEADER_EMPTY);

  // ── Add/Edit Equipment modal (inside a package) ──
  const EQUIP_EMPTY = { show: false, pkgId: null, groupIndex: null, itemIndex: null, inventoryId: '', name: '', category: 'SOUNDS', qty: '1', unit: 'pc', err: '' };
  const [equipModal, setEquipModal] = useState(EQUIP_EMPTY);

  // ── Add/Edit Add-On modal ──
  const ADDON_EMPTY = { show: false, id: null, section: SECTION_EQUIPMENT, name: '', description: '', price: '', promo: '', err: '' };
  const [addonModal, setAddonModal] = useState(ADDON_EMPTY);

  // ── Edit Misc modal ──
  const MISC_EMPTY = { show: false, id: null, label: '', value: '', err: '' };
  const [miscModal, setMiscModal] = useState(MISC_EMPTY);

  // ── Delete confirm ──
  const [deleteConfirm, setDeleteConfirm] = useState({ show: false, id: null, label: '' });

  // ── saving flag to prevent double-submit ──
  const [saving, setSaving] = useState(false);

  // ── load ──
  useEffect(() => { load(); }, []);

  async function load() {
    setLoading(true);
    setError('');
    try {
      const [pkgData, invData] = await Promise.all([
        fetchAdminPackages(),
        fetchAdminInventory().catch(() => ({ items: [] })),
      ]);
      setAllPackages(pkgData.packages || []);
      setInventoryList(invData.items || []);
    } catch (e) {
      setError(e.message || 'Failed to load packages');
    } finally {
      setLoading(false);
    }
  }

  function getAvailable(name) {
    if (!name) return null;
    const match = inventoryList.find(
      (inv) => inv.name.toLowerCase().trim() === name.toLowerCase().trim()
    );
    if (!match) return null;
    return Number(match.stock) || 0;
  }

  // ── derived slices ──
  const mainPackages    = allPackages.filter((p) => p.section === SECTION_COSUPPLIER);
  const equipmentAddons = allPackages.filter((p) => p.section === SECTION_EQUIPMENT);
  const effectsAddons   = allPackages.filter((p) => p.section === SECTION_EFFECTS);
  const miscItems       = allPackages.filter((p) => p.section === SECTION_MISC);

  // ── toggle collapse ──
  function toggleCollapse(id) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  // ════════════════════════════════════════════
  // PACKAGE HEADER MODAL
  // ════════════════════════════════════════════
  function openHeaderModal(pkg) {
    setHeaderModal({
      show: true,
      pkgId: pkg.id,
      name: pkg.name || '',
      title: pkg.subtitle || '',
      occasion: pkg.occasion || '',
      pax: getPackagePax(pkg.note),
      notes: getPackageNotes(pkg.note),
      imageUrl: pkg.imageUrl || '',
      price: pkg.price != null ? String(pkg.price) : '',
      promo: pkg.promo != null ? String(pkg.promo) : '',
      err: '',
    });
  }

  async function saveHeader() {
    const { pkgId, name, title, occasion, pax, notes, imageUrl, price, promo } = headerModal;
    if (!name.trim()) { setHeaderModal((p) => ({ ...p, err: 'Package name is required.' })); return; }
    if (!title.trim()) { setHeaderModal((p) => ({ ...p, err: 'Title is required.' })); return; }
    const capacity = pax.trim().replace(/\s*pax$/i, '').trim();
    if (capacity && !/^(?:less than\s+\d+|\d+\s*[-–]\s*\d+|\d+\s+above|up to\s+\d+)$/i.test(capacity)) {
      setHeaderModal((p) => ({ ...p, err: 'Enter PAX as “less than 100”, “100-250”, “250 above”, or “up to 500”.' }));
      return;
    }
    const range = capacity.match(/^(\d+)\s*[-–]\s*(\d+)$/);
    if (range && Number(range[2]) < Number(range[1])) {
      setHeaderModal((p) => ({ ...p, err: 'The maximum PAX must be greater than or equal to the minimum.' }));
      return;
    }
    if (imageUrl.trim() && !/^https:\/\/\S+$/i.test(imageUrl.trim())) {
      setHeaderModal((p) => ({ ...p, err: 'Use a valid HTTPS image URL.' }));
      return;
    }
    const priceNum = parseFloat(price);
    if (isNaN(priceNum) || priceNum < 0) { setHeaderModal((p) => ({ ...p, err: 'Enter a valid price.' })); return; }
    setSaving(true);
    try {
      const pkg = allPackages.find((p) => p.id === pkgId);
      const payload = {
        name: name.trim(),
        subtitle: title.trim(),
        occasion: occasion.trim(),
        note: formatPackageNote(pax, notes),
        imageUrl: imageUrl.trim(),
        price: priceNum,
        promo: promo ? parseFloat(promo) : 0,
        groups: pkg?.groups || [{ category: 'SOUNDS', items: [] }],
      };
      if (pkgId) {
        await updateAdminPackage(pkgId, payload);
      } else {
        await createAdminPackage({
          section: SECTION_COSUPPLIER,
          color: 'blue',
          ...payload,
        });
      }
      await load();
      setHeaderModal(HEADER_EMPTY);
      showToast(pkgId ? `"${title.trim()}" updated.` : `"${name.trim()}" created.`);
    } catch (e) {
      setHeaderModal((p) => ({ ...p, err: e.message || 'Failed to save.' }));
    } finally {
      setSaving(false);
    }
  }

  // ════════════════════════════════════════════
  // EQUIPMENT MODAL (within a main package)
  // ════════════════════════════════════════════
  function openAddEquip(pkgId) {
    setEquipModal({ show: true, pkgId, groupIndex: null, itemIndex: null, inventoryId: '', name: '', category: 'SOUNDS', qty: '1', unit: 'pc', err: '' });
  }

  function openEditEquip(pkgId, groupIndex, itemIndex) {
    const pkg  = allPackages.find((p) => p.id === pkgId);
    const group = pkg?.groups?.[groupIndex];
    const item  = group?.items?.[itemIndex];
    if (!item) return;
    // qty is stored as e.g. "2 pc" — split
    const parts = item.qty.split(' ');
    const qtyNum  = parts[0] || '1';
    const unitStr = parts.slice(1).join(' ') || 'pc';
    const inventoryItem = inventoryList.find((inv) =>
      inv.id === item.inventoryId
      || inv.name.toLowerCase().trim() === item.name.toLowerCase().trim()
    );
    setEquipModal({
      show: true,
      pkgId,
      groupIndex,
      itemIndex,
      inventoryId: inventoryItem?.id || '',
      name: inventoryItem?.name || item.name,
      category: group.category,
      qty: qtyNum,
      unit: unitStr,
      err: '',
    });
  }

  async function saveEquip() {
    const { pkgId, groupIndex, itemIndex, inventoryId, category, qty, unit } = equipModal;
    const inventoryItem = inventoryList.find((item) => item.id === inventoryId);
    if (!inventoryItem) { setEquipModal((p) => ({ ...p, err: 'Select an equipment item from inventory to link it to this package.' })); return; }
    const qtyNum = parseInt(qty, 10);
    if (isNaN(qtyNum) || qtyNum < 1) { setEquipModal((p) => ({ ...p, err: 'Enter a valid quantity.' })); return; }

    const pkg = allPackages.find((p) => p.id === pkgId);
    if (!pkg) return;
    const groups = JSON.parse(JSON.stringify(pkg.groups || []));

    if (itemIndex !== null) {
      // edit existing
      groups[groupIndex].items[itemIndex] = {
        ...groups[groupIndex].items[itemIndex],
        qty: `${qtyNum} ${unit}`,
        name: inventoryItem.name,
        inventoryId: inventoryItem.id,
      };
    } else {
      // add new — find or create group for this category
      let gIdx = groups.findIndex((g) => g.category === category);
      if (gIdx === -1) { groups.push({ category, items: [] }); gIdx = groups.length - 1; }
      groups[gIdx].items.push({
        qty: `${qtyNum} ${unit}`,
        name: inventoryItem.name,
        inventoryId: inventoryItem.id,
      });
    }

    setSaving(true);
    try {
      await updateAdminPackage(pkgId, { groups });
      await load();
      setEquipModal(EQUIP_EMPTY);
      showToast('Equipment saved.');
    } catch (e) {
      setEquipModal((p) => ({ ...p, err: e.message || 'Failed to save.' }));
    } finally {
      setSaving(false);
    }
  }

  async function removeEquip(pkgId, groupIndex, itemIndex) {
    const pkg = allPackages.find((p) => p.id === pkgId);
    if (!pkg) return;
    const groups = JSON.parse(JSON.stringify(pkg.groups || []));
    groups[groupIndex].items.splice(itemIndex, 1);
    // Remove empty group
    const cleanedGroups = groups.filter((g) => g.items.length > 0);
    try {
      await updateAdminPackage(pkgId, { groups: cleanedGroups });
      await load();
      showToast('Equipment removed.');
    } catch (e) {
      showToast(e.message || 'Failed to remove.', true);
    }
  }

  async function changeQty(pkgId, groupIndex, itemIndex, delta) {
    const pkg = allPackages.find((p) => p.id === pkgId);
    if (!pkg) return;
    const groups = JSON.parse(JSON.stringify(pkg.groups || []));
    const item = groups[groupIndex]?.items?.[itemIndex];
    if (!item) return;
    const parts  = item.qty.split(' ');
    const cur    = Math.max(1, parseInt(parts[0], 10) + delta);
    const unit   = parts.slice(1).join(' ') || 'pc';
    item.qty = `${cur} ${unit}`;
    try {
      await updateAdminPackage(pkgId, { groups });
      await load();
    } catch (e) {
      showToast(e.message || 'Failed.', true);
    }
  }

  // ════════════════════════════════════════════
  // ADD PACKAGE
  // ════════════════════════════════════════════
  function addPackage() {
    setHeaderModal({
      ...HEADER_EMPTY,
      show: true,
      name: `PACKAGE ${String.fromCharCode(65 + mainPackages.length)}`,
    });
  }

  // ════════════════════════════════════════════
  // DELETE PACKAGE (with confirm)
  // ════════════════════════════════════════════
  function confirmDelete(pkg) {
    setDeleteConfirm({ show: true, id: pkg.id, label: `${pkg.name} — ${pkg.subtitle}` });
  }

  async function executeDelete() {
    const { id, label } = deleteConfirm;
    setSaving(true);
    try {
      await deleteAdminPackage(id);
      setDeleteConfirm({ show: false, id: null, label: '' });
      await load();
      showToast(`"${label}" deleted.`);
    } catch (e) {
      showToast(e.message || 'Failed to delete.', true);
    } finally {
      setSaving(false);
    }
  }

  // ════════════════════════════════════════════
  // ADD-ON MODAL
  // ════════════════════════════════════════════
  function openAddAddon(section) {
    setAddonModal({ show: true, id: null, section, name: '', description: '', price: '', promo: '', err: '' });
  }

  function openEditAddon(pkg) {
    setAddonModal({
      show: true,
      id: pkg.id,
      section: pkg.section,
      name: pkg.name || '',
      description: pkg.subtitle || '',
      price: pkg.price != null ? String(pkg.price) : '',
      promo: pkg.promo != null ? String(pkg.promo) : '',
      err: '',
    });
  }

  async function saveAddon() {
    const { id, section, name, description, price, promo } = addonModal;
    if (!name.trim()) { setAddonModal((p) => ({ ...p, err: 'Name is required.' })); return; }
    const priceNum = parseFloat(price);
    if (isNaN(priceNum) || priceNum < 0) { setAddonModal((p) => ({ ...p, err: 'Enter a valid price.' })); return; }
    setSaving(true);
    try {
      if (id) {
        await updateAdminPackage(id, {
          name: name.trim(),
          subtitle: description.trim(),
          price: priceNum,
          promo: promo ? parseFloat(promo) : 0,
        });
        showToast('Add-on updated.');
      } else {
        await createAdminPackage({
          section,
          name: name.trim(),
          subtitle: description.trim(),
          occasion: 'Addon',
          note: description.trim(),
          price: priceNum,
          promo: promo ? parseFloat(promo) : 0,
          color: 'blue',
          groups: [],
        });
        showToast('Add-on created.');
      }
      await load();
      setAddonModal(ADDON_EMPTY);
    } catch (e) {
      setAddonModal((p) => ({ ...p, err: e.message || 'Failed to save.' }));
    } finally {
      setSaving(false);
    }
  }

  async function deleteAddon(pkg) {
    if (!window.confirm(`Delete "${pkg.name}"?`)) return;
    try {
      await deleteAdminPackage(pkg.id);
      await load();
      showToast(`"${pkg.name}" deleted.`);
    } catch (e) {
      showToast(e.message || 'Failed to delete.', true);
    }
  }

  // ════════════════════════════════════════════
  // MISC MODAL
  // ════════════════════════════════════════════
  function openMiscModal(pkg) {
    setMiscModal({ show: true, id: pkg.id, label: pkg.name, value: pkg.subtitle || '', err: '' });
  }

  async function saveMisc() {
    const { id, value } = miscModal;
    if (!value.trim()) { setMiscModal((p) => ({ ...p, err: 'Value is required.' })); return; }
    setSaving(true);
    try {
      await updateAdminPackage(id, { subtitle: value.trim() });
      await load();
      setMiscModal(MISC_EMPTY);
      showToast('Miscellaneous value updated.');
    } catch (e) {
      setMiscModal((p) => ({ ...p, err: e.message || 'Failed to save.' }));
    } finally {
      setSaving(false);
    }
  }

  // ════════════════════════════════════════════
  // RENDER
  // ════════════════════════════════════════════
  const tabPositions = { packages: '0%', addons: '33.333%', misc: '66.666%' };

  return (
    <section className="main-content apm-root">

      {/* ── Top Tabs ── */}
      <div className="apm-top-tabs">
        <button
          className={`apm-top-tab apm-tab-0${activeTab === 'packages' ? ' active' : ''}`}
          onClick={() => setActiveTab('packages')}
        >
          PACKAGES
        </button>
        <button
          className={`apm-top-tab apm-tab-1${activeTab === 'addons' ? ' active' : ''}`}
          onClick={() => setActiveTab('addons')}
        >
          ADD-ONS
        </button>
        <button
          className={`apm-top-tab apm-tab-2${activeTab === 'misc' ? ' active' : ''}`}
          onClick={() => setActiveTab('misc')}
        >
          MISCELLANEOUS
        </button>
      </div>
      <div className="apm-tab-track">
        <div
          className="apm-tab-indicator"
          style={{ left: tabPositions[activeTab] }}
        />
      </div>

      {/* ── Tab Body ── */}
      <div className="apm-tab-body">

        {/* ══════════ PACKAGES TAB ══════════ */}
        {activeTab === 'packages' && (
          <div className="apm-panel">
            {loading && <p className="apm-loading">Loading…</p>}
            {error   && <p className="apm-error-msg">{error}</p>}

            <div className="apm-pkg-list">
              {mainPackages.map((pkg) => {
                const isCollapsed = collapsed.has(pkg.id);
                return (
                  <div key={pkg.id} className={`apm-card${isCollapsed ? ' collapsed' : ''}`}>
                    {/* Card label tab */}
                    <div
                      className="apm-card-tab"
                      onClick={() => toggleCollapse(pkg.id)}
                      role="button"
                    >
                      {pkg.name}
                    </div>

                    {/* Header strip */}
                    <div className="apm-header-strip" onClick={() => toggleCollapse(pkg.id)}>
                      <svg
                        className="apm-chevron"
                        viewBox="0 0 24 24" width="20" height="20" fill="currentColor"
                      >
                        <path d="M7 10l5 5 5-5z" />
                      </svg>
                      <div className="apm-header-info">
                        <div className="apm-pkg-title">{pkg.subtitle}</div>
                        <div className="apm-pkg-occasion">{pkg.occasion}</div>
                      </div>
                      <button
                        className="apm-btn-edit"
                        onClick={(e) => { e.stopPropagation(); openHeaderModal(pkg); }}
                      >
                        Edit
                      </button>
                      <div className="apm-price-block">
                        <div className="apm-price">₱{peso(pkg.price)}</div>
                        {pkg.promo > 0 && (
                          <div className="apm-promo">(promo ₱{peso(pkg.promo)})</div>
                        )}
                      </div>
                    </div>

                    {/* Expandable content */}
                    <div className="apm-content">
                      {/* Equipment groups */}
                      {(pkg.groups || []).map((group, gIdx) => (
                        <div key={gIdx} className="apm-equip-section">
                          <div className="apm-cat-sidebar">{group.category}</div>
                          <div className="apm-equip-table">
                            <div className="apm-equip-head">
                              <span />
                              <span>Equipment Type</span>
                              <span>Qty. Needed / Available</span>
                              <span />
                              <span>Unit</span>
                            </div>
                            {(group.items || []).map((item, iIdx) => {
                              const parts     = item.qty.split(' ');
                              const qNum      = parseInt(parts[0], 10) || 1;
                              const qUnit     = parts.slice(1).join(' ') || 'pc';
                              const available = item.available == null ? getAvailable(item.name) : Number(item.available) || 0;
                              const ok        = available === null ? null : qNum <= available;
                              return (
                                <div key={iIdx} className="apm-equip-row">
                                  <button
                                    className="apm-remove-x"
                                    title="Remove"
                                    onClick={() => removeEquip(pkg.id, gIdx, iIdx)}
                                  >
                                    &times;
                                  </button>
                                  <span
                                    className="apm-equip-name"
                                    onClick={() => openEditEquip(pkg.id, gIdx, iIdx)}
                                  >
                                    {item.name}
                                  </span>
                                  <span className="apm-qty-wrap">
                                    <span className="apm-stepper">
                                      <button className="apm-step" onClick={() => changeQty(pkg.id, gIdx, iIdx, 1)}>▲</button>
                                      <button className="apm-step" onClick={() => changeQty(pkg.id, gIdx, iIdx, -1)}>▼</button>
                                    </span>
                                    <span className="apm-qty-val">{qNum} / {available === null ? '—' : available}</span>
                                  </span>
                                  <span className={`apm-qty-check${ok === null ? '' : ok ? ' ok' : ' no'}`}>
                                    {ok === null ? '?' : ok ? '✓' : '✗'}
                                  </span>
                                  <span className="apm-unit">{qUnit}</span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ))}

                      <button
                        className="apm-add-equip-link"
                        onClick={() => openAddEquip(pkg.id)}
                      >
                        <em>Add Equipments</em> <span>+</span>
                      </button>

                      {/* Notes */}
                      {pkg.note && (
                        <div className="apm-notes-block">
                          <span className="apm-notes-label">Notes:</span>
                          <div className="apm-notes-box">
                            <ul>
                              {pkg.note.split('\n').filter(Boolean).map((n, ni) => (
                                <li key={ni}>{n}</li>
                              ))}
                            </ul>
                          </div>
                        </div>
                      )}

                      {/* Delete */}
                      <div className="apm-card-actions">
                        <button
                          className="apm-btn-delete"
                          onClick={() => confirmDelete(pkg)}
                        >
                          Delete Package
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="apm-add-pkg-row">
              <button className="apm-btn-add-pkg" onClick={addPackage} disabled={saving}>
                Add Package
              </button>
            </div>
          </div>
        )}

        {/* ══════════ ADD-ONS TAB ══════════ */}
        {activeTab === 'addons' && (
          <div className="apm-panel">
            {loading && <p className="apm-loading">Loading…</p>}

            {/* Equipment add-ons */}
            <div className="apm-addon-card">
              <div className="apm-addon-header">
                <span>Equipment</span>
                <span>Price (Php)</span>
              </div>
              <div className="apm-addon-rows">
                {equipmentAddons.map((pkg) => (
                  <div key={pkg.id} className="apm-addon-row">
                    <div className="apm-addon-left">
                      <span className="apm-addon-name">{pkg.name}</span>
                      {pkg.subtitle && <span className="apm-addon-desc">{pkg.subtitle}</span>}
                    </div>
                    <div className="apm-addon-right">
                      <button className="apm-addon-edit" onClick={() => openEditAddon(pkg)}>Edit</button>
                      <div className="apm-addon-price-block">
                        <span className="apm-addon-price">₱{peso(pkg.price)}</span>
                        {pkg.promo > 0 && <span className="apm-addon-promo">Promo ₱{peso(pkg.promo)}</span>}
                      </div>
                      <button className="apm-addon-del" onClick={() => deleteAddon(pkg)} title="Delete">&times;</button>
                    </div>
                  </div>
                ))}
              </div>
              <button className="apm-add-row-btn" onClick={() => openAddAddon(SECTION_EQUIPMENT)}>
                <em>Add Equipment</em> <span>+</span>
              </button>
            </div>

            {/* Special Effects add-ons */}
            <div className="apm-addon-card">
              <div className="apm-addon-header">
                <span>Special Effects</span>
                <span>Price (Php)</span>
              </div>
              <div className="apm-addon-rows">
                {effectsAddons.map((pkg) => (
                  <div key={pkg.id} className="apm-addon-row">
                    <div className="apm-addon-left">
                      <span className="apm-addon-name">{pkg.name}</span>
                      {pkg.subtitle && <span className="apm-addon-desc">{pkg.subtitle}</span>}
                    </div>
                    <div className="apm-addon-right">
                      <button className="apm-addon-edit" onClick={() => openEditAddon(pkg)}>Edit</button>
                      <div className="apm-addon-price-block">
                        <span className="apm-addon-price">₱{peso(pkg.price)}</span>
                        {pkg.promo > 0 && <span className="apm-addon-promo">Promo ₱{peso(pkg.promo)}</span>}
                      </div>
                      <button className="apm-addon-del" onClick={() => deleteAddon(pkg)} title="Delete">&times;</button>
                    </div>
                  </div>
                ))}
              </div>
              <button className="apm-add-row-btn" onClick={() => openAddAddon(SECTION_EFFECTS)}>
                <em>Add Effect</em> <span>+</span>
              </button>
            </div>
          </div>
        )}

        {/* ══════════ MISCELLANEOUS TAB ══════════ */}
        {activeTab === 'misc' && (
          <div className="apm-panel">
            {loading && <p className="apm-loading">Loading…</p>}
            <div className="apm-misc-card">
              <div className="apm-misc-header">Miscellaneous</div>
              <div className="apm-misc-rows">
                {miscItems.map((pkg) => (
                  <div key={pkg.id} className="apm-misc-row">
                    <span className="apm-misc-name">{pkg.name}</span>
                    <div className="apm-misc-right">
                      <button className="apm-misc-edit" onClick={() => openMiscModal(pkg)}>Edit</button>
                      <span className="apm-misc-value">{pkg.subtitle}</span>
                    </div>
                  </div>
                ))}
                {miscItems.length === 0 && !loading && (
                  <p className="apm-empty">No miscellaneous items yet.</p>
                )}
              </div>
            </div>
          </div>
        )}

      </div>{/* /tab-body */}


      {/* ════ MODALS ════ */}

      {/* Edit Package Header */}
      <Overlay active={headerModal.show} onClose={() => setHeaderModal(HEADER_EMPTY)}>
        <div className="apm-modal">
          <div className="apm-modal-hd">
            <span className="apm-modal-title">{headerModal.pkgId ? 'Edit Package Details' : 'Create Package'}</span>
            <button className="apm-modal-x" onClick={() => setHeaderModal(HEADER_EMPTY)}>&times;</button>
          </div>
          <div className="apm-modal-bd">
            <label className="m-label">Package Name</label>
            <input
              className="m-input"
              value={headerModal.name}
              onChange={(e) => setHeaderModal((p) => ({ ...p, name: e.target.value }))}
              placeholder="e.g. PACKAGE A"
            />
            <label className="m-label">Package Title</label>
            <input
              className="m-input"
              value={headerModal.title}
              onChange={(e) => setHeaderModal((p) => ({ ...p, title: e.target.value }))}
              placeholder="e.g. BASIC PA"
            />
            <label className="m-label" style={{ marginTop: 14 }}>Occasion / Subtitle</label>
            <input
              className="m-input"
              value={headerModal.occasion}
              onChange={(e) => setHeaderModal((p) => ({ ...p, occasion: e.target.value }))}
              placeholder="e.g. for Wedding Ceremony Only"
            />
            <label className="m-label" style={{ marginTop: 14 }}>Guest Capacity (PAX)</label>
            <input
              className="m-input"
              value={headerModal.pax}
              onChange={(e) => setHeaderModal((p) => ({ ...p, pax: e.target.value }))}
              placeholder="e.g. less than 100, 100-250, 250 above"
            />
            <small>Shown on the public package pages and used for guest-count recommendations.</small>
            <label className="m-label" style={{ marginTop: 14 }}>Notes</label>
            <textarea
              className="m-input apm-textarea"
              rows={4}
              value={headerModal.notes}
              onChange={(e) => setHeaderModal((p) => ({ ...p, notes: e.target.value }))}
              placeholder="Package notes…"
            />
            <label className="m-label" style={{ marginTop: 14 }}>Package Photo URL (HTTPS)</label>
            <input
              type="url"
              className="m-input"
              value={headerModal.imageUrl}
              onChange={(e) => setHeaderModal((p) => ({ ...p, imageUrl: e.target.value }))}
              placeholder="https://…"
            />
            <div className="apm-mrow">
              <div style={{ flex: 1 }}>
                <label className="m-label" style={{ marginTop: 14 }}>Price (Php)</label>
                <input
                  type="number" className="m-input" min="0" step="0.01"
                  value={headerModal.price}
                  onChange={(e) => setHeaderModal((p) => ({ ...p, price: e.target.value }))}
                />
              </div>
              <div style={{ flex: 1 }}>
                <label className="m-label" style={{ marginTop: 14 }}>Promo Price (optional)</label>
                <input
                  type="number" className="m-input" min="0" step="0.01"
                  value={headerModal.promo}
                  onChange={(e) => setHeaderModal((p) => ({ ...p, promo: e.target.value }))}
                />
              </div>
            </div>
            {headerModal.err && <p className="m-error">{headerModal.err}</p>}
            <div className="m-actions">
              <button className="m-btn-cancel" onClick={() => setHeaderModal(HEADER_EMPTY)}>Cancel</button>
              <button className="m-btn-save" onClick={saveHeader} disabled={saving}>
                {headerModal.pkgId ? 'Save' : 'Create Package'}
              </button>
            </div>
          </div>
        </div>
      </Overlay>

      {/* Add/Edit Equipment (in package) */}
      <Overlay active={equipModal.show} onClose={() => setEquipModal(EQUIP_EMPTY)}>
        <div className="apm-modal">
          <div className="apm-modal-hd">
            <span className="apm-modal-title">{equipModal.itemIndex !== null ? 'Edit Equipment' : 'Add Equipment'}</span>
            <button className="apm-modal-x" onClick={() => setEquipModal(EQUIP_EMPTY)}>&times;</button>
          </div>
          <div className="apm-modal-bd">
            <label className="m-label">Equipment Name</label>
            <select
              className="m-input"
              value={equipModal.inventoryId}
              onChange={(e) => {
                const inventoryItem = inventoryList.find((item) => item.id === e.target.value);
                setEquipModal((p) => ({
                  ...p,
                  inventoryId: inventoryItem?.id || '',
                  name: inventoryItem?.name || '',
                }));
              }}
            >
              <option value="">Select from inventory…</option>
              {inventoryList.map((inv) => (
                <option key={inv.id || inv.itemCode || inv.name} value={inv.id}>
                  {inv.name} ({Number(inv.stock) || 0} available)
                </option>
              ))}
            </select>
            {equipModal.inventoryId && getAvailable(equipModal.name) !== null && (
              <p style={{ marginTop: 6, fontSize: '12.5px', fontStyle: 'italic', color: '#666' }}>
                Available stock in inventory: {getAvailable(equipModal.name)} units
              </p>
            )}
            <label className="m-label" style={{ marginTop: 14 }}>Category</label>
            <select
              className="m-input"
              value={equipModal.category}
              onChange={(e) => setEquipModal((p) => ({ ...p, category: e.target.value }))}
            >
              <option value="SOUNDS">SOUNDS</option>
              <option value="LIGHTS">LIGHTS</option>
            </select>
            <div className="apm-mrow">
              <div style={{ flex: 1 }}>
                <label className="m-label" style={{ marginTop: 14 }}>Qty</label>
                <input
                  type="number" className="m-input" min="1"
                  value={equipModal.qty}
                  onChange={(e) => setEquipModal((p) => ({ ...p, qty: e.target.value }))}
                />
              </div>
              <div style={{ flex: 1 }}>
                <label className="m-label" style={{ marginTop: 14 }}>Unit</label>
                <select
                  className="m-input"
                  value={equipModal.unit}
                  onChange={(e) => setEquipModal((p) => ({ ...p, unit: e.target.value }))}
                >
                  <option value="pc">pc</option>
                  <option value="pcs">pcs</option>
                  <option value="set">set</option>
                  <option value="unit">unit</option>
                </select>
              </div>
            </div>
            {equipModal.err && <p className="m-error">{equipModal.err}</p>}
            <div className="m-actions">
              <button className="m-btn-cancel" onClick={() => setEquipModal(EQUIP_EMPTY)}>Cancel</button>
              <button className="m-btn-save" onClick={saveEquip} disabled={saving}>Save</button>
            </div>
          </div>
        </div>
      </Overlay>

      {/* Add/Edit Add-On */}
      <Overlay active={addonModal.show} onClose={() => setAddonModal(ADDON_EMPTY)}>
        <div className="apm-modal">
          <div className="apm-modal-hd">
            <span className="apm-modal-title">{addonModal.id ? 'Edit Add-On' : 'Add Add-On'}</span>
            <button className="apm-modal-x" onClick={() => setAddonModal(ADDON_EMPTY)}>&times;</button>
          </div>
          <div className="apm-modal-bd">
            <label className="m-label">Name</label>
            <input
              className="m-input"
              value={addonModal.name}
              onChange={(e) => setAddonModal((p) => ({ ...p, name: e.target.value }))}
              placeholder="e.g. Smoke Machine"
            />
            <label className="m-label" style={{ marginTop: 14 }}>Description (optional)</label>
            <input
              className="m-input"
              value={addonModal.description}
              onChange={(e) => setAddonModal((p) => ({ ...p, description: e.target.value }))}
              placeholder="e.g. for 1 Acoustic Guitar..."
            />
            <div className="apm-mrow">
              <div style={{ flex: 1 }}>
                <label className="m-label" style={{ marginTop: 14 }}>Price (Php)</label>
                <input
                  type="number" className="m-input" min="0" step="0.01"
                  value={addonModal.price}
                  onChange={(e) => setAddonModal((p) => ({ ...p, price: e.target.value }))}
                />
              </div>
              <div style={{ flex: 1 }}>
                <label className="m-label" style={{ marginTop: 14 }}>Promo Price (optional)</label>
                <input
                  type="number" className="m-input" min="0" step="0.01"
                  value={addonModal.promo}
                  onChange={(e) => setAddonModal((p) => ({ ...p, promo: e.target.value }))}
                />
              </div>
            </div>
            {addonModal.err && <p className="m-error">{addonModal.err}</p>}
            <div className="m-actions">
              <button className="m-btn-cancel" onClick={() => setAddonModal(ADDON_EMPTY)}>Cancel</button>
              <button className="m-btn-save" onClick={saveAddon} disabled={saving}>Save</button>
            </div>
          </div>
        </div>
      </Overlay>

      {/* Edit Misc */}
      <Overlay active={miscModal.show} onClose={() => setMiscModal(MISC_EMPTY)}>
        <div className="apm-modal">
          <div className="apm-modal-hd">
            <span className="apm-modal-title">Edit Value</span>
            <button className="apm-modal-x" onClick={() => setMiscModal(MISC_EMPTY)}>&times;</button>
          </div>
          <div className="apm-modal-bd">
            <label className="m-label">{miscModal.label}</label>
            <input
              className="m-input"
              value={miscModal.value}
              onChange={(e) => setMiscModal((p) => ({ ...p, value: e.target.value }))}
              placeholder={
                miscModal.label.toLowerCase() === 'booking duration extension'
                  ? 'e.g. 2,500.00 per hour after 30 minutes'
                  : ''
              }
            />
            {miscModal.label.toLowerCase() === 'booking duration extension' && (
              <p style={{ marginTop: 6, fontSize: '12px', color: '#666' }}>
                Use the format “amount per hour after minutes”. This controls the extension fee and grace period on customer bills.
              </p>
            )}
            {miscModal.err && <p className="m-error">{miscModal.err}</p>}
            <div className="m-actions">
              <button className="m-btn-cancel" onClick={() => setMiscModal(MISC_EMPTY)}>Cancel</button>
              <button className="m-btn-save" onClick={saveMisc} disabled={saving}>Save</button>
            </div>
          </div>
        </div>
      </Overlay>

      {/* Delete Confirm */}
      <Overlay active={deleteConfirm.show} onClose={() => setDeleteConfirm({ show: false, id: null, label: '' })}>
        <div className="apm-modal apm-modal-sm">
          <div className="apm-modal-hd">
            <span className="apm-modal-title">Delete Package</span>
            <button className="apm-modal-x" onClick={() => setDeleteConfirm({ show: false, id: null, label: '' })}>&times;</button>
          </div>
          <div className="apm-modal-bd">
            <p className="confirm-msg">
              Are you sure you want to delete <strong>{deleteConfirm.label}</strong>? This action cannot be undone.
            </p>
            <div className="m-actions">
              <button className="m-btn-cancel" onClick={() => setDeleteConfirm({ show: false, id: null, label: '' })}>Cancel</button>
              <button className="apm-btn-confirm-del" onClick={executeDelete} disabled={saving}>Delete</button>
            </div>
          </div>
        </div>
      </Overlay>

      {/* Toast */}
      <div className={`apm-toast${toast.show ? ' show' : ''}${toast.isError ? ' is-error' : ''}`}>
        {toast.msg}
      </div>

    </section>
  );
}
