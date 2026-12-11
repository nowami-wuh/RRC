import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { fetchUser, updateUserProfile, removeUserAvatar, changeUserPassword, initiateCustomerPasswordChange, verifyCustomerPasswordChange, checkUsernameAvailability, confirmAdminEmailChangePassword, initiateAdminEmailChange, verifyAdminEmailChange } from '../api/api';
import '../styles/my-account.css';

function isValidPhilippinePhone(phone) {
  const cleaned = phone.replace(/\D/g, '');
  return cleaned.length === 11 && cleaned.startsWith('09');
}

function sanitizePhilippinePhone(value) {
  const digits = value.replace(/\D/g, '').slice(0, 11);
  if (!digits) return '';
  if (digits.length === 1) {
    return digits === '0' ? '0' : '';
  }
  if (!digits.startsWith('09')) {
    if (digits[0] === '0') {
      return '0';
    }
    return '';
  }
  return digits;
}

async function prepareAvatar(file) {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please select a valid image file.');
  }

  const image = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 192 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));

    const context = canvas.getContext('2d');
    if (!context) throw new Error('Unable to process the selected image.');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.76));
    if (!blob) throw new Error('Unable to process the selected image.');

    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') resolve(reader.result);
        else reject(new Error('Unable to read the processed image.'));
      };
      reader.onerror = () => reject(new Error('Unable to read the processed image.'));
      reader.readAsDataURL(blob);
    });
  } finally {
    image.close();
  }
}

const EyeOpen = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
    <path d="M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z"/>
  </svg>
);

const EyeOff = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
    <path d="M12 7c2.76 0 5 2.24 5 5 0 .65-.13 1.26-.36 1.82l2.92 2.92c1.51-1.26 2.7-2.89 3.44-4.74-1.73-4.39-6-7.5-11-7.5-1.4 0-2.74.25-3.98.7l2.16 2.16C10.74 7.13 11.35 7 12 7zM2 4.27l2.28 2.28.46.46C3.08 8.3 1.78 10.02 1 12c1.73 4.39 6 7.5 11 7.5 1.55 0 3.03-.3 4.38-.84l.42.42L19.73 22 21 20.73 3.27 3 2 4.27zM7.53 9.8l1.55 1.55c-.05.21-.08.43-.08.65 0 1.66 1.34 3 3 3 .22 0 .44-.03.65-.08l1.55 1.55c-.67.33-1.41.53-2.2.53-2.76 0-5-2.24-5-5 0-.79.2-1.53.53-2.2zm4.34-4.3c-.62-.06-1.25-.06-1.87 0l2.67 2.67c.22-.05.44-.08.65-.08 1.66 0 3 1.34 3 3 0 .22-.03.44-.08.65l2.67 2.67c.06-.62.06-1.25 0-1.87z"/>
  </svg>
);

export default function MyAccount() {
  const { user: authUser, login: setAuthUser } = useAuth();
  const [user, setUser] = useState(authUser);
  const [loading, setLoading] = useState(!authUser?.id);
  const [error, setError] = useState('');
  const [editField, setEditField] = useState(null);
  const [fieldValue, setFieldValue] = useState('');
  // For password modal
  const [currentPassword, setCurrentPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [passwordCodeSent, setPasswordCodeSent] = useState(false);
  const [passwordCode, setPasswordCode] = useState('');
  const [passwordResendSeconds, setPasswordResendSeconds] = useState(0);
  const [message, setMessage] = useState({ text: '', type: '' });
  const [saving, setSaving] = useState(false);
  const [usernameAvail, setUsernameAvail] = useState({ status: 'idle', message: '' });
  const [avatarSaving, setAvatarSaving] = useState(false);
  const [adminEmailCodeSent, setAdminEmailCodeSent] = useState(false);
  const [adminEmailCode, setAdminEmailCode] = useState('');
  const [adminEmailPassword, setAdminEmailPassword] = useState('');
  const [adminEmailPasswordConfirmed, setAdminEmailPasswordConfirmed] = useState(false);
  const fileInputRef = useRef(null);

  const isAdmin = typeof authUser?.id === 'string' && authUser.id.startsWith('ADMIN-');
  const passwordMaskLength = Number.isSafeInteger(user?.passwordLength) && user.passwordLength > 0
    ? user.passwordLength
    : 6;

  useEffect(() => {
    if (!authUser?.id) {
      setError('Please sign in to view your account.');
      setLoading(false);
      return;
    }

    let active = true;
    setUser(authUser);
    setError('');
    setLoading(false);
    fetchUser(authUser.id)
      .then((data) => {
        if (active) setUser(data.user);
      })
      .catch((err) => {
        if (!active) return;
        console.error('Unable to refresh user profile:', err);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [authUser?.id]);

  useEffect(() => {
    if (passwordResendSeconds <= 0) return undefined;
    const timer = window.setTimeout(() => {
      setPasswordResendSeconds((seconds) => Math.max(0, seconds - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [passwordResendSeconds]);

  // Debounced username availability check — only runs when editing username
  useEffect(() => {
    if (editField !== 'username') {
      setUsernameAvail({ status: 'idle', message: '' });
      return undefined;
    }
    const trimmed = fieldValue.trim();
    // If unchanged from current username, no need to check
    if (!trimmed || trimmed === user?.username) {
      setUsernameAvail({ status: 'idle', message: '' });
      return undefined;
    }
    let active = true;
    const tid = window.setTimeout(async () => {
      setUsernameAvail({ status: 'checking', message: 'Checking username availability...' });
      try {
        const result = await checkUsernameAvailability(trimmed);
        if (!active) return;
        if (result.available) {
          setUsernameAvail({ status: 'available', message: 'Username is available.' });
        } else {
          setUsernameAvail({ status: 'taken', message: 'Username is already taken.' });
        }
      } catch { if (active) setUsernameAvail({ status: 'idle', message: '' }); }
    }, 350);
    return () => { active = false; window.clearTimeout(tid); };
  }, [fieldValue, editField, user?.username]);

  const showMsg = (text, type = 'success') => {
    setMessage({ text, type });
    window.setTimeout(() => setMessage({ text: '', type: '' }), 4000);
  };

  const closeModal = () => {
    setEditField(null);
    setCurrentPassword('');
    setShowCurrent(false);
    setShowNew(false);
    setPasswordCodeSent(false);
    setPasswordCode('');
    setPasswordResendSeconds(0);
    setUsernameAvail({ status: 'idle', message: '' });
    setAdminEmailCodeSent(false);
    setAdminEmailCode('');
    setAdminEmailPassword('');
    setAdminEmailPasswordConfirmed(false);
  };

  // ── Avatar: save immediately on file pick ─────────────────────────────────
  const handleAvatarChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setAvatarSaving(true);
    try {
      const avatar = await prepareAvatar(file);
      const updated = await updateUserProfile(authUser.id, { avatar });
      setUser(updated.user);
      setAuthUser({ ...authUser, ...updated.user });
      showMsg('Avatar updated successfully.');
    } catch (err) {
      showMsg(err.message || 'Failed to update avatar.', 'error');
    } finally {
      setAvatarSaving(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRemoveAvatar = async () => {
    if (!user?.avatar || avatarSaving) return;
    setAvatarSaving(true);
    try {
      const updated = await removeUserAvatar(authUser.id);
      setUser(updated.user);
      setAuthUser({ ...authUser, ...updated.user });
      showMsg('Profile photo removed.');
    } catch (err) {
      showMsg(err.message || 'Failed to remove profile photo.', 'error');
    } finally {
      setAvatarSaving(false);
    }
  };

  const handleSave = async () => {
    if (editField === 'username' && usernameAvail.status === 'taken') return;
    if (editField === 'email' && isAdmin && !adminEmailPasswordConfirmed) return;
    setSaving(true);
    try {
      if (editField === 'password') {
        if (!currentPassword) {
          showMsg('Please enter your current password.', 'error');
          return;
        }
        if (!fieldValue || fieldValue.length < 8) {
          showMsg('New password must be at least 8 characters.', 'error');
          return;
        }
        if (isAdmin) {
          const updated = await changeUserPassword(authUser.id, currentPassword, fieldValue);
          setUser((current) => ({ ...current, ...updated.user }));
          setAuthUser({ ...authUser, ...updated.user });
          showMsg('Password updated successfully.');
          closeModal();
        } else if (!passwordCodeSent) {
          await initiateCustomerPasswordChange(currentPassword);
          setPasswordCodeSent(true);
          setPasswordCode('');
          setPasswordResendSeconds(60);
          showMsg(`Verification code sent to ${user.email}.`);
        } else {
          if (!/^\d{6}$/.test(passwordCode.trim())) {
            showMsg('Enter the 6-digit verification code.', 'error');
            return;
          }
          const updated = await verifyCustomerPasswordChange(passwordCode.trim(), fieldValue);
          setUser((current) => ({ ...current, ...updated.user }));
          setAuthUser({ ...authUser, ...updated.user });
          showMsg('Password updated successfully.');
          closeModal();
        }
      } else {
        if (editField === 'phone') {
          if (!isValidPhilippinePhone(fieldValue)) {
            showMsg('Invalid phone number. Use format 09XXXXXXXXX (11 digits).', 'error');
            setSaving(false);
            return;
          }
        }
        if (editField === 'email') {
          const trimmed = fieldValue.trim().toLowerCase();
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
            showMsg('Please enter a valid email address.', 'error');
            setSaving(false);
            return;
          }
          if (isAdmin) {
            await initiateAdminEmailChange(trimmed, adminEmailPassword);
            setAdminEmailCode('');
            setAdminEmailCodeSent(true);
            showMsg(`Verification code sent to ${trimmed}.`);
            return;
          }
        }
        const payload = { [editField]: editField === 'email' ? fieldValue.trim().toLowerCase() : fieldValue };
        const updated = await updateUserProfile(authUser.id, payload);
        setUser(updated.user);
        setAuthUser({ ...authUser, ...updated.user });
        showMsg('Profile updated successfully.');
        closeModal();
      }
    } catch (err) {
      if (err.status === 429 && editField === 'password' && !isAdmin) {
        setPasswordCodeSent(true);
        setPasswordResendSeconds(60);
      }
      showMsg(err.message || 'Unable to save changes.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleResendPasswordCode = async () => {
    setSaving(true);
    try {
      await initiateCustomerPasswordChange(currentPassword);
      setPasswordCode('');
      setPasswordResendSeconds(60);
      showMsg('A new verification code was sent to your registered email.');
    } catch (err) {
      if (err.status === 429) setPasswordResendSeconds(60);
      showMsg(err.message || 'Unable to resend the verification code.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmAdminEmailPassword = async () => {
    if (!adminEmailPassword) {
      showMsg('Enter your current password first.', 'error');
      return;
    }

    setSaving(true);
    try {
      await confirmAdminEmailChangePassword(adminEmailPassword);
      setAdminEmailPasswordConfirmed(true);
    } catch (err) {
      showMsg(err.message || 'Unable to confirm current password.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleVerifyAdminEmail = async () => {
    if (!/^\d{6}$/.test(adminEmailCode.trim())) {
      showMsg('Enter the 6-digit verification code.', 'error');
      return;
    }

    setSaving(true);
    try {
      const result = await verifyAdminEmailChange(adminEmailCode.trim());
      const updatedUser = { ...user, ...result.user };
      setUser(updatedUser);
      setAuthUser({ ...authUser, ...result.user });
      showMsg('Admin email updated and verified successfully.');
      closeModal();
    } catch (err) {
      showMsg(err.message || 'Unable to verify the new email address.', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="event-item">Loading account…</div>;
  if (error) return <div className="event-item">{error}</div>;

  // Fields to show: hide phone for admin users
  const profileFields = isAdmin ? ['username', 'email'] : ['username', 'phone', 'email'];

  return (
    <>
      <div className="account-layout">
        <aside className="profile-col">
          <div className="profile-card">
            <div className="avatar-wrap" style={{ position: 'relative' }}>
              {user.avatar
                ? <img className="avatar-img visible" src={user.avatar} alt="Profile" />
                : <div className="avatar-placeholder"><svg viewBox="0 0 24 24" fill="currentColor" width="52" height="52"><path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z" /></svg></div>}
              {avatarSaving && (
                <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.45)', borderRadius: '50%' }}>
                  <span style={{ color: '#fff', fontSize: 12 }}>Saving…</span>
                </div>
              )}
            </div>
            <button className="pill-btn" type="button" disabled={avatarSaving} onClick={() => fileInputRef.current?.click()}>
              {avatarSaving ? 'Saving…' : 'Change Photo'}
            </button>
            {user.avatar && (
              <button className="pill-btn profile-remove-photo" type="button" disabled={avatarSaving} onClick={handleRemoveAvatar}>
                Remove Photo
              </button>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={handleAvatarChange}
            />
            <h2 className="profile-name">{user.username}</h2>
            <div className="user-id-pill">{user.id}</div>
          </div>
        </aside>

        <div className="info-col">
          <div className="info-section">
            <div className="section-label-row"><span>Profile</span></div>
            <div className="info-card">
              {profileFields.map((field) => (
                <div key={field} className="info-row">
                  <div className="info-left">
                    <span className="info-label">{field === 'username' ? 'Username' : field === 'phone' ? 'Phone Number' : 'Email Address'}</span>
                    <span className="info-value">
                      {user[field] || <em style={{ opacity: 0.45 }}>Not set</em>}
                      {isAdmin && field === 'email' && (
                        <small style={{ display: 'block', color: user.emailVerified ? 'var(--accent-green, #2a9d5c)' : 'var(--accent-red, #e05)' }}>
                          {user.emailVerified ? 'Verified' : 'Not verified'}
                        </small>
                      )}
                    </span>
                  </div>
                  <button className="pill-btn" onClick={() => {
                    setEditField(field);
                    setFieldValue(user[field] || '');
                    setAdminEmailCodeSent(false);
                    setAdminEmailCode('');
                    setAdminEmailPassword('');
                    setAdminEmailPasswordConfirmed(false);
                  }}>
                    Edit
                  </button>
                </div>
              ))}
            </div>
          </div>
          <div className="info-section">
            <div className="section-label-row"><span>Security</span></div>
            <div className="info-card">
              <div className="info-row">
                <div className="info-left">
                  <span className="info-label">Password</span>
                  <span className="info-value pw-dots">
                    {Array.from({ length: passwordMaskLength }, (_, index) => (
                      <span key={index} className="dot" />
                    ))}
                  </span>
                </div>
                <button className="pill-btn" onClick={() => {
                  setEditField('password');
                  setFieldValue('');
                  setCurrentPassword('');
                  setPasswordCodeSent(false);
                  setPasswordCode('');
                  setPasswordResendSeconds(0);
                }}>
                  Change
                </button>
              </div>
            </div>
          </div>
          {message.text && (
            <div
              className="event-item"
              style={{
                marginTop: 16,
                color: message.type === 'error' ? 'var(--accent-red, #e05)' : 'var(--accent-green, #2a9d5c)',
                background: message.type === 'error' ? 'rgba(220,30,60,0.08)' : 'rgba(42,157,92,0.08)',
                border: `1px solid ${message.type === 'error' ? 'rgba(220,30,60,0.25)' : 'rgba(42,157,92,0.25)'}`,
              }}
            >
              {message.type === 'error' ? '✕ ' : '✓ '}{message.text}
            </div>
          )}
        </div>
      </div>

      {/* Floating Edit Modal */}
      {editField && (
        <div className="modal-overlay active" onClick={(e) => { if (e.target === e.currentTarget) closeModal(); }}>
          <div className="modal">
            <div className="modal-header">
              <span className="modal-title">
                Update {editField === 'username' ? 'Username' : editField === 'phone' ? 'Phone Number' : editField === 'email' ? 'Email Address' : 'Password'}
              </span>
              <button className="modal-close" onClick={closeModal}>×</button>
            </div>
            <div className="modal-body">
              {/* Password modal: customer changes require an email code before saving */}
              {editField === 'password' ? (
                <>
                  <label className="m-label">Current Password</label>
                  <div style={{ position: 'relative', marginBottom: 12 }}>
                    <input
                      className="field-input"
                      type={showCurrent ? 'text' : 'password'}
                      value={currentPassword}
                      autoFocus
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="Enter current password"
                      style={{ width: '100%', boxSizing: 'border-box', paddingRight: 40 }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrent((v) => !v)}
                      style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', padding: 4, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748b', opacity: 0.75, transition: 'opacity 0.2s' }}
                      tabIndex={-1}
                      title={showCurrent ? "Hide password" : "Show password"}
                      aria-label={showCurrent ? "Hide password" : "Show password"}
                    >
                      {showCurrent ? <EyeOpen /> : <EyeOff />}
                    </button>
                  </div>
                  <label className="m-label">New Password</label>
                  <div style={{ position: 'relative' }}>
                    <input
                      className="field-input"
                      type={showNew ? 'text' : 'password'}
                      value={fieldValue}
                      onChange={(e) => setFieldValue(e.target.value)}
                      placeholder="Min. 8 characters"
                      style={{ width: '100%', boxSizing: 'border-box', paddingRight: 40 }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowNew((v) => !v)}
                      style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', padding: 4, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748b', opacity: 0.75, transition: 'opacity 0.2s' }}
                      tabIndex={-1}
                      title={showNew ? "Hide password" : "Show password"}
                      aria-label={showNew ? "Hide password" : "Show password"}
                    >
                      {showNew ? <EyeOpen /> : <EyeOff />}
                    </button>
                  </div>
                  {!isAdmin && passwordCodeSent && (
                    <>
                      <p className="account-field-status">
                        A 6-digit code was sent to {user.email}. It expires in 10 minutes.
                      </p>
                      <label className="m-label">Verification Code</label>
                      <input
                        className="field-input"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        value={passwordCode}
                        onChange={(e) => setPasswordCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        style={{ width: '100%', boxSizing: 'border-box' }}
                      />
                      <button
                        className="pill-btn"
                        type="button"
                        onClick={handleResendPasswordCode}
                        disabled={saving || passwordResendSeconds > 0}
                      >
                        {passwordResendSeconds > 0 ? `Resend code in ${passwordResendSeconds}s` : 'Resend code'}
                      </button>
                    </>
                  )}
                </>
              ) : editField === 'email' && isAdmin && !adminEmailPasswordConfirmed ? (
                <>
                  <label className="m-label">Current Password</label>
                  <input
                    className="field-input"
                    type="password"
                    autoFocus
                    value={adminEmailPassword}
                    onChange={(e) => setAdminEmailPassword(e.target.value)}
                    placeholder="Enter your current password to continue"
                    style={{ width: '100%', boxSizing: 'border-box' }}
                  />
                </>
              ) : (
                <>
                  <label className="m-label">
                    {editField === 'phone' ? 'Phone Number (09XXXXXXXXX)' : editField.charAt(0).toUpperCase() + editField.slice(1)}
                  </label>
                  <input
                    className={`field-input${editField === 'username' && usernameAvail.status === 'taken' ? ' field-input--error' : ''}`}
                    type={editField === 'phone' ? 'tel' : editField === 'email' ? 'email' : 'text'}
                    inputMode={editField === 'phone' ? 'numeric' : editField === 'email' ? 'email' : undefined}
                    pattern={editField === 'phone' ? '09[0-9]{9}' : undefined}
                    value={fieldValue}
                    autoFocus
                    disabled={editField === 'email' && isAdmin && adminEmailCodeSent}
                    onChange={(e) => {
                      let val = e.target.value;
                      if (editField === 'phone') {
                        val = sanitizePhilippinePhone(val);
                      }
                      if (editField === 'username') {
                        val = val.slice(0, 11);
                      }
                      setFieldValue(val);
                    }}
                    style={{ width: '100%', boxSizing: 'border-box' }}
                  />
                  {/* Username availability status */}
                  {editField === 'username' && usernameAvail.message && (
                    <span className={`account-field-status ${usernameAvail.status}`}>
                      {usernameAvail.status === 'checking' && '⏳ '}
                      {usernameAvail.status === 'available' && '✓ '}
                      {usernameAvail.status === 'taken' && '✕ '}
                      {usernameAvail.message}
                    </span>
                  )}
                </>
              )}
              {editField === 'email' && isAdmin && adminEmailCodeSent && (
                <>
                  <p className="account-field-status">
                    Enter the 6-digit code sent to {fieldValue.trim().toLowerCase()}. Your current email remains active until verification succeeds.
                  </p>
                  <label className="m-label">Verification Code</label>
                  <input
                    className="field-input"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={adminEmailCode}
                    autoFocus
                    onChange={(e) => setAdminEmailCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    style={{ width: '100%', boxSizing: 'border-box' }}
                  />
                  <button
                    className="pill-btn"
                    type="button"
                    onClick={() => {
                      setAdminEmailCodeSent(false);
                      setAdminEmailCode('');
                    }}
                  >
                    Change email address
                  </button>
                </>
              )}
              <div className="m-actions">
                <button className="m-btn-cancel" type="button" onClick={closeModal}>Cancel</button>
                <button
                  className="m-btn-save"
                  type="button"
                  onClick={
                    editField === 'email' && isAdmin
                      ? !adminEmailPasswordConfirmed
                        ? handleConfirmAdminEmailPassword
                        : adminEmailCodeSent
                          ? handleVerifyAdminEmail
                          : handleSave
                      : handleSave
                  }
                  disabled={
                    saving
                    || (editField === 'username' && usernameAvail.status === 'taken')
                    || (editField === 'email' && isAdmin && !adminEmailPasswordConfirmed && !adminEmailPassword)
                    || (editField === 'email' && isAdmin && adminEmailCodeSent && adminEmailCode.length !== 6)
                    || (editField === 'password' && !isAdmin && passwordCodeSent && passwordCode.length !== 6)
                  }
                  style={{
                    opacity: saving
                      || (editField === 'username' && usernameAvail.status === 'taken')
                      || (editField === 'email' && isAdmin && !adminEmailPasswordConfirmed && !adminEmailPassword)
                      || (editField === 'email' && isAdmin && adminEmailCodeSent && adminEmailCode.length !== 6)
                      || (editField === 'password' && !isAdmin && passwordCodeSent && passwordCode.length !== 6)
                      ? 0.5 : 1,
                  }}
                >
                  {saving
                    ? 'Saving…'
                    : editField === 'password' && !isAdmin
                      ? passwordCodeSent ? 'Verify & Change Password' : 'Send Verification Code'
                      : editField === 'email' && isAdmin
                      ? !adminEmailPasswordConfirmed
                        ? 'Continue'
                        : adminEmailCodeSent
                          ? 'Verify & Update'
                          : 'Send Verification Code'
                      : 'Save'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
