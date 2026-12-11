import { execute, query, safeJson, transaction } from './db.js';
import { getPasswordLength, hashPassword } from './passwords.js';
import { DEFAULT_DAILY_BOOKING_LIMIT } from './bookingCapacity.js';
import { parseEquipmentList, releaseEquipmentStock } from './inventoryHelpers.js';

async function releasePendingRequestReservations() {
  await transaction(async (connection) => {
    const [migration] = await connection.execute(
      'INSERT IGNORE INTO schema_migrations (migration_key) VALUES (?)',
      ['pending_inventory_reservations_released'],
    );
    if (!migration.affectedRows) return;

    await connection.execute('SELECT id FROM inventory_items ORDER BY id ASC FOR UPDATE');
    const [pendingRequests] = await connection.execute(
      "SELECT equipment_json FROM requests WHERE LOWER(status) = 'pending' FOR UPDATE",
    );
    for (const request of pendingRequests) {
      await releaseEquipmentStock(parseEquipmentList(request.equipment_json), connection);
    }
  });
}

async function addColumnIfMissing(sql) {
  try {
    await execute(sql);
  } catch (error) {
    if (error.code !== 'ER_DUP_FIELDNAME') throw error;
  }
}

export async function assertRequestStatusSchema() {
  const rows = await query(
    `SELECT 1
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'requests'
       AND COLUMN_NAME = 'status_updated_at'
     LIMIT 1`,
  );
  if (rows.length === 0) {
    throw new Error('Database schema is missing requests.status_updated_at.');
  }
}

export async function ensureDatabaseSchema() {
  await execute(`
    CREATE TABLE IF NOT EXISTS customers (
      id INT AUTO_INCREMENT PRIMARY KEY,
      public_id VARCHAR(40) NOT NULL UNIQUE,
      username VARCHAR(100) NOT NULL UNIQUE,
      email VARCHAR(255) NOT NULL UNIQUE,
      phone VARCHAR(50) NOT NULL,
      avatar LONGTEXT NULL,
      password_hash VARCHAR(255) NOT NULL,
      password_length INT UNSIGNED NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await execute(`
    CREATE TABLE IF NOT EXISTS pending_registrations (
      email VARCHAR(255) PRIMARY KEY,
      username VARCHAR(100) NOT NULL,
      phone VARCHAR(50) NOT NULL,
      password_hash VARCHAR(255) NOT NULL,
      password_length INT UNSIGNED NULL,
      code VARCHAR(6) NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
  `);

  await execute(`
    CREATE TABLE IF NOT EXISTS password_resets (
      email VARCHAR(255) PRIMARY KEY,
      code VARCHAR(6) NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
  `);

  await execute(`
    CREATE TABLE IF NOT EXISTS admins (
      id INT AUTO_INCREMENT PRIMARY KEY,
      username VARCHAR(100) NOT NULL UNIQUE,
      email VARCHAR(255) UNIQUE,
      email_verified TINYINT(1) NOT NULL DEFAULT 0,
      full_name VARCHAR(150) NOT NULL,
      avatar LONGTEXT NULL,
      password_hash VARCHAR(255) NOT NULL,
      password_length INT UNSIGNED NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
  await addColumnIfMissing('ALTER TABLE admins ADD COLUMN email_verified TINYINT(1) NOT NULL DEFAULT 0 AFTER email');
  await addColumnIfMissing('ALTER TABLE customers ADD COLUMN password_length INT UNSIGNED NULL AFTER password_hash');
  await addColumnIfMissing('ALTER TABLE pending_registrations ADD COLUMN password_length INT UNSIGNED NULL AFTER password_hash');
  await addColumnIfMissing('ALTER TABLE admins ADD COLUMN password_length INT UNSIGNED NULL AFTER password_hash');

  await execute(`
    CREATE TABLE IF NOT EXISTS admin_email_verifications (
      admin_id INT PRIMARY KEY,
      email VARCHAR(255) NOT NULL,
      code VARCHAR(6) NOT NULL,
      attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_admin_email_verifications_email (email)
    )
  `);

  await execute(`
    CREATE TABLE IF NOT EXISTS customer_password_change_verifications (
      customer_public_id VARCHAR(40) PRIMARY KEY,
      code VARCHAR(6) NOT NULL,
      attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
  `);

  await execute(`
    CREATE TABLE IF NOT EXISTS events (
      id INT AUTO_INCREMENT PRIMARY KEY,
      event_date DATE NOT NULL UNIQUE,
      events_json LONGTEXT NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await execute(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      migration_key VARCHAR(120) PRIMARY KEY,
      applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await execute(`
    CREATE TABLE IF NOT EXISTS booking_capacity (
      id TINYINT UNSIGNED PRIMARY KEY,
      max_bookings_per_day INT UNSIGNED NOT NULL DEFAULT ${DEFAULT_DAILY_BOOKING_LIMIT}
    )
  `);
  await execute(
    'INSERT IGNORE INTO booking_capacity (id, max_bookings_per_day) VALUES (1, ?)',
    [DEFAULT_DAILY_BOOKING_LIMIT],
  );

  await execute(`
    CREATE TABLE IF NOT EXISTS admin_settings (
      setting_key VARCHAR(100) PRIMARY KEY,
      setting_value VARCHAR(255) NOT NULL
    )
  `);
  await execute(
    "INSERT IGNORE INTO admin_settings (setting_key, setting_value) VALUES ('allow_same_day_approval', 'false')",
  );

  await execute(`
    CREATE TABLE IF NOT EXISTS packages (
      id INT AUTO_INCREMENT PRIMARY KEY,
      section VARCHAR(50) NOT NULL,
      name VARCHAR(120) NOT NULL,
      subtitle VARCHAR(120) NOT NULL,
      occasion VARCHAR(255) NOT NULL,
      note TEXT NOT NULL,
      price INT NOT NULL,
      promo INT NOT NULL,
      color VARCHAR(50) NOT NULL,
      groups_json LONGTEXT NOT NULL,
      image_url VARCHAR(1000) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
  await addColumnIfMissing('ALTER TABLE packages ADD COLUMN image_url VARCHAR(1000) NULL AFTER groups_json');

  await execute(`
    CREATE TABLE IF NOT EXISTS requests (
      id INT AUTO_INCREMENT PRIMARY KEY,
      request_code VARCHAR(40) NOT NULL UNIQUE,
      customer_public_id VARCHAR(40) NOT NULL,
      type VARCHAR(20) NOT NULL,
      status VARCHAR(40) NOT NULL DEFAULT 'pending',
      event_json LONGTEXT NOT NULL,
      package_json LONGTEXT NULL,
      equipment_json LONGTEXT NULL,
      billing_json LONGTEXT NULL,
      denial_reason TEXT NULL,
      additional_notes TEXT NULL,
      service_agreement_accepted TINYINT(1) NOT NULL DEFAULT 0,
      status_updated_at TIMESTAMP NULL DEFAULT NULL,
      inventory_released_at TIMESTAMP NULL DEFAULT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_requests_customer (customer_public_id),
      INDEX idx_requests_status (status)
    )
  `);

  await execute(`
    CREATE TABLE IF NOT EXISTS request_payments (
      id INT AUTO_INCREMENT PRIMARY KEY,
      request_code VARCHAR(40) NOT NULL UNIQUE,
      status VARCHAR(20) NOT NULL DEFAULT 'pending',
      amount DECIMAL(10, 2) NULL,
      payment_method VARCHAR(50) NULL,
      receipt_message_id INT NULL,
      recorded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_request_payments_status (status)
    )
  `);

  // Safe migrations for existing tables
  await addColumnIfMissing('ALTER TABLE requests ADD COLUMN billing_json LONGTEXT NULL AFTER equipment_json');
  await addColumnIfMissing('ALTER TABLE requests ADD COLUMN denial_reason TEXT NULL AFTER billing_json');
  await addColumnIfMissing('ALTER TABLE requests ADD COLUMN service_agreement_accepted TINYINT(1) NOT NULL DEFAULT 0 AFTER additional_notes');
  await addColumnIfMissing('ALTER TABLE requests ADD COLUMN status_updated_at TIMESTAMP NULL DEFAULT NULL AFTER service_agreement_accepted');
  await addColumnIfMissing('ALTER TABLE requests ADD COLUMN inventory_released_at TIMESTAMP NULL DEFAULT NULL AFTER status_updated_at');
  await execute(`
    UPDATE requests
    SET status_updated_at = CURRENT_TIMESTAMP
    WHERE status_updated_at IS NULL AND LOWER(status) IN ('approved', 'awaitingpayment')
  `);

  await execute(`
    CREATE TABLE IF NOT EXISTS notifications (
      id INT AUTO_INCREMENT PRIMARY KEY,
      customer_public_id VARCHAR(40) NOT NULL,
      request_code VARCHAR(40) NOT NULL,
      type VARCHAR(40) NOT NULL,
      message TEXT NOT NULL,
      is_read TINYINT(1) NOT NULL DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_notif_customer (customer_public_id)
    )
  `);

  await execute(`
    CREATE TABLE IF NOT EXISTS request_reminders (
      request_code VARCHAR(40) NOT NULL,
      pending_since DATETIME NOT NULL,
      business_day TINYINT UNSIGNED NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (request_code, pending_since, business_day)
    )
  `);

  await execute(`
    CREATE TABLE IF NOT EXISTS chat_messages (
      id INT AUTO_INCREMENT PRIMARY KEY,
      sender_role VARCHAR(20) NOT NULL,
      sender_name VARCHAR(150) NOT NULL,
      customer_public_id VARCHAR(40) NULL,
      text LONGTEXT NULL,
      image LONGTEXT NULL,
      time_label VARCHAR(40) NOT NULL,
      original_text LONGTEXT NULL,
      edited_at TIMESTAMP NULL,
      deleted_at TIMESTAMP NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await addColumnIfMissing('ALTER TABLE chat_messages ADD COLUMN customer_public_id VARCHAR(40) NULL AFTER sender_name');
  await addColumnIfMissing('ALTER TABLE chat_messages ADD COLUMN is_read TINYINT(1) NOT NULL DEFAULT 0 AFTER customer_public_id');
  await addColumnIfMissing('ALTER TABLE chat_messages ADD COLUMN reply_to_json LONGTEXT NULL AFTER time_label');
  await addColumnIfMissing('ALTER TABLE chat_messages ADD COLUMN original_text LONGTEXT NULL AFTER time_label');
  await addColumnIfMissing('ALTER TABLE chat_messages ADD COLUMN edited_at TIMESTAMP NULL AFTER original_text');
  await addColumnIfMissing('ALTER TABLE chat_messages ADD COLUMN deleted_at TIMESTAMP NULL AFTER edited_at');
  await addColumnIfMissing('ALTER TABLE request_payments ADD COLUMN receipt_image LONGTEXT NULL AFTER receipt_message_id');
  await addColumnIfMissing('ALTER TABLE customers ADD COLUMN avatar LONGTEXT NULL AFTER phone');
  await addColumnIfMissing('ALTER TABLE admins ADD COLUMN avatar LONGTEXT NULL AFTER full_name');

  await execute(`
    CREATE TABLE IF NOT EXISTS inventory_items (
      id INT AUTO_INCREMENT PRIMARY KEY,
      item_code VARCHAR(40) NOT NULL UNIQUE,
      category VARCHAR(80) NOT NULL,
      name VARCHAR(200) NOT NULL,
      stock INT NOT NULL DEFAULT 0,
      requires_auth TINYINT(1) NOT NULL DEFAULT 0,
      notes TEXT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await execute(`
    CREATE TABLE IF NOT EXISTS about_info (
      id INT PRIMARY KEY DEFAULT 1,
      description TEXT NOT NULL,
      facebook VARCHAR(255) NOT NULL,
      email VARCHAR(255) NOT NULL,
      phone VARCHAR(255) NOT NULL,
      location VARCHAR(255) NOT NULL,
      service_agreement LONGTEXT NULL,
      gcash_qr LONGTEXT NULL,
      bank_name VARCHAR(255) NULL,
      bank_account_number VARCHAR(100) NULL,
      bank_account_name VARCHAR(255) NULL,
      payment_methods LONGTEXT NULL,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
  `);

  for (const [column, definition] of [
    ['service_agreement', 'LONGTEXT NULL'],
    ['gcash_qr', 'LONGTEXT NULL'],
    ['bank_name', 'VARCHAR(255) NULL'],
    ['bank_account_number', 'VARCHAR(100) NULL'],
    ['bank_account_name', 'VARCHAR(255) NULL'],
    ['payment_methods', 'LONGTEXT NULL'],
  ]) {
    await addColumnIfMissing(`ALTER TABLE about_info ADD COLUMN ${column} ${definition}`);
  }
  await assertRequestStatusSchema();
  await releasePendingRequestReservations();
}

async function seedAuthData() {
  const adminRows = await query('SELECT 1 FROM admins LIMIT 1');
  if (adminRows.length === 0 && process.env.ADMIN_BOOTSTRAP_USERNAME && process.env.ADMIN_BOOTSTRAP_PASSWORD) {
    const authPasswordHash = await hashPassword(process.env.ADMIN_BOOTSTRAP_PASSWORD);
    await execute(
      'INSERT INTO admins (username, email, full_name, password_hash, password_length) VALUES (?, ?, ?, ?, ?)',
      [process.env.ADMIN_BOOTSTRAP_USERNAME, process.env.ADMIN_BOOTSTRAP_EMAIL || '', process.env.ADMIN_BOOTSTRAP_FULL_NAME || 'RRC Admin', authPasswordHash, getPasswordLength(process.env.ADMIN_BOOTSTRAP_PASSWORD)],
    );
  }
}

async function seedReferenceData() {
  const packageRows = await query('SELECT COUNT(*) AS count FROM packages');
  if (packageRows[0].count === 0) {

    const pkgSeed = [
      // ── Package A ──
      {
        section: 'cosupplier', name: 'Package A', subtitle: 'BASIC PA',
        occasion: 'for Wedding Ceremony Only',
        note: 'for indoor/outdoor with less than 100 pax at uniform venue for program ceremony only\n3 pax staff + 1 driver',
        price: 4000, promo: 3500, color: 'blue',
        groups: [
          { category: 'SOUNDS', items: [
            { qty: '2 pcs', name: 'Main Speaker (Kevler VRX932A Line Array Speaker)' },
            { qty: '1 pc',  name: 'Mixer (Presonus SL32)' },
            { qty: '2 pcs', name: 'Microphone (Shure Wireless Mic)' },
          ]},
        ],
      },
      // ── Package B ──
      {
        section: 'cosupplier', name: 'Package B', subtitle: 'BASIC L&S',
        occasion: 'for Wedding & Birthday Reception',
        note: 'for indoor/outdoor with less than 200 pax\n4 pax staff + 1 driver',
        price: 12000, promo: 10000, color: 'blue',
        groups: [
          { category: 'SOUNDS', items: [
            { qty: '2 pcs', name: 'Main Speaker (Kevler VRX932A Line Array Speaker)' },
            { qty: '1 pc',  name: 'Sub Speaker (VRX Sub Single 18)' },
            { qty: '1 pc',  name: 'Delay Speaker (Single 12 inch)' },
            { qty: '1 set', name: 'Mixer (16 channel Digital Audio Mixer)' },
            { qty: '2 pcs', name: 'Microphone (Shure Wireless Mic)' },
            { qty: '1 pc',  name: 'Audio Playback w/ Laptop' },
          ]},
          { category: 'LIGHTS', items: [
            { qty: '12 pcs', name: 'Dimmer (ParLED Frontlight/Mood Light/Uplight)' },
            { qty: '2 pcs', name: 'Moving Heads (Beam 230)' },
            { qty: '1 pc',  name: 'Controller (Tiger Touch 2)' },
            { qty: '1 pc',  name: 'Haze / Smoke Machine Effects' },
          ]},
        ],
      },
      // ── Package C ──
      {
        section: 'cosupplier', name: 'Package C', subtitle: 'FULL L&S',
        occasion: 'for Large Events & Concerts',
        note: 'for indoor/outdoor with 100-250 pax at uniform venue\n7 pax staff + 1 driver',
        price: 17000, promo: 15000, color: 'blue',
        groups: [
          { category: 'SOUNDS', items: [
            { qty: '2 pcs', name: 'Main Speaker (Single 15 inch)' },
            { qty: '1 pc',  name: 'Delay Speaker (Single 12 inch)' },
            { qty: '1 pc',  name: 'Sub Powered Speaker' },
            { qty: '1 set', name: 'Mixer (16 channel Digital Audio Mixer)' },
            { qty: '3 pcs', name: 'Microphone (Wireless)' },
            { qty: '1 pc',  name: 'Audio Playback w/ Laptop' },
          ]},
          { category: 'LIGHTS', items: [
            { qty: '18 pcs', name: 'Dimmer (ParLED Frontlight/Mood Light/Uplight)' },
            { qty: '4 pcs',  name: 'Moving Heads (Beam 230)' },
            { qty: '4 pcs',  name: 'Mac Aura / LED Zoom / LED Atomic / Stormy CC' },
            { qty: '1 pc',   name: 'Light Controller' },
            { qty: '1 pc',   name: 'Haze / Smoke Machine Effects' },
          ]},
        ],
      },
      // ── Package D ──
      {
        section: 'cosupplier', name: 'Package D', subtitle: 'UPGRADED L&S',
        occasion: 'for Wedding & Birthday Reception',
        note: 'for indoor/outdoor with 250 above pax at uniform venue\n8 pax staff + 1 driver',
        price: 22000, promo: 20000, color: 'blue',
        groups: [
          { category: 'SOUNDS', items: [
            { qty: '4 pcs', name: 'Main Speaker (Single 15 inch)' },
            { qty: '2 pcs', name: 'Delay Speaker (Single 12 inch)' },
            { qty: '2 pcs', name: 'Wedge Monitor Speaker (Single 12 inch)' },
            { qty: '2 pcs', name: 'Sub Powered Speaker' },
            { qty: '1 set', name: 'Mixer (16 channel Digital Mixer)' },
            { qty: '4 pcs', name: 'Microphone (Wireless)' },
            { qty: '1 pc',  name: 'Audio Playback w/ Laptop' },
          ]},
          { category: 'LIGHTS', items: [
            { qty: '24 pcs', name: 'Dimmer (ParLED Frontlight/Mood Light/Uplight)' },
            { qty: '8 pcs',  name: 'Moving Heads (Beam 230)' },
            { qty: '4 pcs',  name: 'Mac Aura / LED Zoom' },
            { qty: '4 pcs',  name: 'LED Atomic / Stormy CC or LED Bar' },
            { qty: '2 pcs',  name: 'Light Controller' },
            { qty: '1 pc',   name: 'Haze / Smoke Machine Effects' },
          ]},
        ],
      },
      // ── Add-On: Equipment ──
      { section: 'equipment', name: 'Acoustic Equipment',              subtitle: 'for 1 Acoustic Guitar/Keyboard, 1 Stage Monitor, 2 Microphone', occasion: 'Addon', note: '', price: 2000,  promo: 0,     color: 'blue', groups: [] },
      { section: 'equipment', name: 'Semi-Acoustic Equipment',         subtitle: 'for Acoustic Guitar + Keyboard, 2 Stage Monitors, 2 Microphone', occasion: 'Addon', note: '', price: 3000,  promo: 0,     color: 'blue', groups: [] },
      { section: 'equipment', name: 'Band Equipment/BackLine',         subtitle: 'Drumset, Guitar Amp, Bass Amp, Keyboard Amp & Monitors',          occasion: 'Addon', note: '', price: 6000,  promo: 0,     color: 'blue', groups: [] },
      { section: 'equipment', name: 'Projector + Wide Screen w/ HDMI Cable', subtitle: '',                                                         occasion: 'Addon', note: '', price: 2000,  promo: 0,     color: 'blue', groups: [] },
      { section: 'equipment', name: 'LED Wall',                        subtitle: '9x12ft or 2.5x3.5m – 35 panels (1 set)',                          occasion: 'Addon', note: '', price: 25000, promo: 23000, color: 'blue', groups: [] },
      { section: 'equipment', name: 'LED Wall 6.5x8ft or 2x2.5m',     subtitle: '20 panels (Half set)',                                              occasion: 'Addon', note: '', price: 15000, promo: 13500, color: 'blue', groups: [] },
      { section: 'equipment', name: 'LED Wall Reveal',                 subtitle: '',                                                                  occasion: 'Addon', note: '', price: 5000, promo: 0, color: 'blue', groups: [] },
      { section: 'equipment', name: 'Non Slip Aluminum Stage',         subtitle: '24 panels 16x24ft, Height: 2-3.5ft (1 set)',                        occasion: 'Addon', note: '', price: 15000, promo: 14000, color: 'blue', groups: [] },
      { section: 'equipment', name: 'Non Slip Aluminum Stage (Half Set)', subtitle: '12 panels 12x16ft, Height: 2-3.5ft',                            occasion: 'Addon', note: '', price: 8000, promo: 7500, color: 'blue', groups: [] },
      { section: 'equipment', name: 'Square Truss',                    subtitle: 'For ceiling treatment, Size: 40x40ft',                             occasion: 'Addon', note: '', price: 35000, promo: 33000, color: 'blue', groups: [] },
      { section: 'equipment', name: 'Aluminum Inverted U-Truss',       subtitle: 'Size: 15x40ft',                                                     occasion: 'Addon', note: '', price: 10000, promo: 8500, color: 'blue', groups: [] },
      { section: 'equipment', name: 'Aluminum Dome Truss',             subtitle: 'Size: 40x40x15ft',                                                  occasion: 'Addon', note: '', price: 75000, promo: 70000, color: 'blue', groups: [] },
      { section: 'equipment', name: 'Standby Generator 6.5KVA',         subtitle: 'Gasoline fuel excluded',                                            occasion: 'Addon', note: '', price: 2500, promo: 2000, color: 'blue', groups: [] },
      { section: 'equipment', name: 'Standby Generator Set 40KVA',      subtitle: 'Gasoline fuel excluded',                                            occasion: 'Addon', note: '', price: 15000, promo: 0, color: 'blue', groups: [] },
      { section: 'equipment', name: 'Steel Barriers',                  subtitle: '4x8ft',                                                             occasion: 'Addon', note: '', price: 800, promo: 600, color: 'blue', groups: [] },
      // ── Add-On: Special Effects ──
      { section: 'effects',   name: '2pcs Cold Sparkular',                     subtitle: '', occasion: 'Addon', note: '', price: 7000,  promo: 6500,  color: 'blue', groups: [] },
      { section: 'effects',   name: '4pcs Cold Sparkular',                     subtitle: '', occasion: 'Addon', note: '', price: 12000, promo: 11000, color: 'blue', groups: [] },
      { section: 'effects',   name: 'Fubbles (Fog + Bubbles) Machine Effects', subtitle: '', occasion: 'Addon', note: '', price: 6500,  promo: 6000,  color: 'blue', groups: [] },
      { section: 'effects',   name: 'Low Lying Fog Machine',                   subtitle: '', occasion: 'Addon', note: '', price: 3500,  promo: 3000,  color: 'blue', groups: [] },
      { section: 'effects',   name: 'Smoke Machine',                           subtitle: '', occasion: 'Addon', note: '', price: 750,   promo: 0,     color: 'blue', groups: [] },
      { section: 'effects',   name: 'Smoke Jet Effects (Fast Disappearing)',   subtitle: '', occasion: 'Addon', note: '', price: 15000, promo: 0,     color: 'blue', groups: [] },
      { section: 'effects',   name: 'Confetti Blaster Blizzard (CO2)',         subtitle: '', occasion: 'Addon', note: '', price: 15000, promo: 0,     color: 'blue', groups: [] },
      { section: 'effects',   name: 'Laser + Glittered Effects',              subtitle: '', occasion: 'Addon', note: '', price: 15000, promo: 13500, color: 'blue', groups: [] },
      { section: 'effects',   name: 'Foam Machine for Outdoor',                subtitle: '', occasion: 'Addon', note: '', price: 15000, promo: 0,     color: 'blue', groups: [] },
      { section: 'effects',   name: 'Follow Spot with Tripod',                 subtitle: '', occasion: 'Addon', note: '', price: 1500, promo: 0,      color: 'blue', groups: [] },
      { section: 'effects',   name: 'String Lights 200 Incandescent Bulbs',    subtitle: '65 meters', occasion: 'Addon', note: '', price: 5500, promo: 5000, color: 'blue', groups: [] },
      // ── Miscellaneous ──
      { section: 'misc', name: 'Booking Duration',               subtitle: '4 hours',           occasion: 'Misc', note: '', price: 4000, promo: 0, color: 'blue', groups: [] },
      { section: 'misc', name: 'Booking Duration Extension',     subtitle: '2,500.00 per hour after 30 minutes', occasion: 'Misc', note: '', price: 0, promo: 0, color: 'blue', groups: [] },
      { section: 'misc', name: 'Mobilization Fee (Boac)',        subtitle: '1,500.00',          occasion: 'Misc', note: '', price: 0, promo: 0, color: 'blue', groups: [] },
      { section: 'misc', name: 'Mobilization Fee (Gasan)',       subtitle: '2,000.00',          occasion: 'Misc', note: '', price: 0, promo: 0, color: 'blue', groups: [] },
      { section: 'misc', name: 'Mobilization Fee (Mogpog)',      subtitle: '2,000.00',          occasion: 'Misc', note: '', price: 0, promo: 0, color: 'blue', groups: [] },
      { section: 'misc', name: 'Mobilization Fee (Sta. Cruz)',   subtitle: '3,500.00',          occasion: 'Misc', note: '', price: 0, promo: 0, color: 'blue', groups: [] },
      { section: 'misc', name: 'Mobilization Fee (Buenavista)', subtitle: '3,000.00',          occasion: 'Misc', note: '', price: 0, promo: 0, color: 'blue', groups: [] },
      { section: 'misc', name: 'Mobilization Fee (Torrijos)',   subtitle: '5,000.00',          occasion: 'Misc', note: '', price: 0, promo: 0, color: 'blue', groups: [] },
    ];

    for (const pkg of pkgSeed) {
      await execute(
        'INSERT INTO packages (section, name, subtitle, occasion, note, price, promo, color, groups_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [pkg.section, pkg.name, pkg.subtitle, pkg.occasion, pkg.note, pkg.price, pkg.promo, pkg.color, safeJson(pkg.groups)],
      );
    }
  }

  // Only remove the known seed event dates so they can be re-inserted fresh.
  // Do NOT delete all requests — that would wipe real user bookings.
  const seedEventDates = ['2026-06-06', '2026-06-15', '2026-06-23'];
  for (const d of seedEventDates) {
    await execute('DELETE FROM events WHERE event_date = ?', [d]);
  }

  const events = [
    [
      '2026-06-06',
      [
        { time: '10:00AM - 2:00PM', title: 'Birthday Celebration', location: 'Amoingon, Boac', bookingId: 'AAA004' },
        { time: '4:00PM - 7:00PM', title: 'Wedding Reception', location: 'Bognuyan, Gasan', bookingId: 'AAA005' }
      ]
    ],
    [
      '2026-06-15',
      [
        { time: '11:00AM - 4:00PM', title: 'Christmas Party', location: 'Tanza, Boac', bookingId: 'AAA007' }
      ]
    ],
    [
      '2026-06-23',
      [
        { time: '7:00AM - 10:00AM', title: 'Birthday Party', location: 'Libas, Buenavista', bookingId: 'AAA008' },
        { time: '11:00AM - 4:00PM', title: 'Christmas Party', location: 'Libtangin, Gasan', bookingId: 'AAA010' },
        { time: '6:00PM - 10:00PM', title: 'Birthday Party', location: 'Tanza, Boac', bookingId: 'AAA012' }
      ]
    ]
  ];

  for (const [eventDate, payload] of events) {
    await execute('INSERT INTO events (event_date, events_json) VALUES (?, ?)', [eventDate, safeJson(payload)]);
  }

  const seedCustomer = 'RRC-000001';
  const requests = [
    ['AAA004', seedCustomer, 'book', 'awaitingpayment', { title: 'Birthday Celebration', date: 'June 6, 2026', timeStart: '10:00AM', timeEnd: '2:00PM', venue: 'Amoingon, Boac', pax: 80 }, { name: 'PACKAGE B' }],
    ['AAA005', seedCustomer, 'book', 'pending', { title: 'Wedding Reception', date: 'June 6, 2026', timeStart: '4:00PM', timeEnd: '7:00PM', venue: 'Bognuyan, Gasan', pax: 150 }, null],
    ['AAA007', seedCustomer, 'book', 'approved', { title: 'Christmas Party', date: 'June 15, 2026', timeStart: '11:00AM', timeEnd: '4:00PM', venue: 'Tanza, Boac', pax: 120 }, { name: 'PACKAGE A' }],
    ['AAA008', seedCustomer, 'book', 'approved', { title: 'Birthday Party', date: 'June 23, 2026', timeStart: '7:00AM', timeEnd: '10:00AM', venue: 'Libas, Buenavista', pax: 50 }, null],
    ['AAA010', seedCustomer, 'book', 'approved', { title: 'Christmas Party', date: 'June 23, 2026', timeStart: '11:00AM', timeEnd: '4:00PM', venue: 'Libtangin, Gasan', pax: 100 }, null],
    ['AAA012', seedCustomer, 'book', 'approved', { title: 'Birthday Party', date: 'June 23, 2026', timeStart: '6:00PM', timeEnd: '10:00PM', venue: 'Tanza, Boac', pax: 90 }, null],
    ['AAA003', seedCustomer, 'book', 'completed', { title: 'Wedding Ceremony', date: 'January 20, 2026', timeStart: '2:00PM', timeEnd: '7:00PM', venue: 'Capayang, Mogpog', pax: 100 }, { name: 'PACKAGE A' }],
  ];

  for (const [requestCode, customerPublicId, type, status, event, pkg] of requests) {
    await execute(
      'INSERT IGNORE INTO requests (request_code, customer_public_id, type, status, event_json, package_json, equipment_json, additional_notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [requestCode, customerPublicId, type, status, safeJson(event), pkg ? safeJson(pkg) : null, safeJson([]), null],
    );
  }

  const chatRows = await query('SELECT COUNT(*) AS count FROM chat_messages');
  if (chatRows[0].count === 0) {
    const messages = [
      ['customer', 'Sample User', seedCustomer, 'Sample Message', null, '11:34 PM'],
      ['admin', 'RRC Admin', null, 'Sample Message', null, '11:35 PM'],
    ];

    for (const [senderRole, senderName, customerPublicId, text, image, timeLabel] of messages) {
      await execute(
        'INSERT INTO chat_messages (sender_role, sender_name, customer_public_id, text, image, time_label) VALUES (?, ?, ?, ?, ?, ?)',
        [senderRole, senderName, customerPublicId, text, image, timeLabel],
      );
    }
  }

  const inventoryRows = await query('SELECT COUNT(*) AS count FROM inventory_items');
  if (inventoryRows[0].count === 0) {
    const inventorySeed = [
      // Audio – Mixers
      { code: 'INV-001', category: 'Audio – Mixer',        name: 'Mixer (Presonus SL32)',                           stock: 1  },
      { code: 'INV-002', category: 'Audio – Mixer',        name: 'Mixer (Midas M32 + DL32)',                        stock: 1  },
      // Audio – Main Speakers
      { code: 'INV-003', category: 'Audio – Main Speaker', name: 'Main Speaker (Kevler VRX932A Line Array Speaker)', stock: 10 },
      { code: 'INV-004', category: 'Audio – Main Speaker', name: 'Main Speaker (Ad Flex15A)',                       stock: 2  },
      { code: 'INV-005', category: 'Audio – Main Speaker', name: 'Main Speaker (XLine Dual 15 Passive)',            stock: 4  },
      // Audio – Sub Speakers
      { code: 'INV-006', category: 'Audio – Sub Speaker',  name: 'Sub Speaker (VRX Sub Single 18)',                 stock: 2  },
      { code: 'INV-007', category: 'Audio – Sub Speaker',  name: 'Sub Speaker (KV2 Dual 18 Passive)',               stock: 4  },
      { code: 'INV-008', category: 'Audio – Sub Speaker',  name: 'Sub Speaker (Subscoope Single 18)',               stock: 4  },
      // Audio – Monitor
      { code: 'INV-009', category: 'Audio – Monitor',      name: 'Monitor Speaker (Ad Wedge Monitor)',              stock: 4  },
      // Audio – Microphones
      { code: 'INV-010', category: 'Audio – Microphone',   name: 'Microphone (Shure Wireless Mic)',                 stock: 6  },
      { code: 'INV-011', category: 'Audio – Microphone',   name: 'Microphone (RBR Wireless Mic)',                   stock: 8  },
      { code: 'INV-012', category: 'Audio – Microphone',   name: 'Microphone (Sennheiser E835 Wired Mic)',          stock: 3  },
      { code: 'INV-013', category: 'Audio – Microphone',   name: 'Microphone (Ad M3 Wired Mic)',                    stock: 3  },
      { code: 'INV-014', category: 'Audio – Microphone',   name: 'Microphone (Shure SM57)',                         stock: 3  },
      { code: 'INV-015', category: 'Audio – Microphone',   name: 'Microphone (Shure SM81)',                         stock: 4  },
      { code: 'INV-016', category: 'Audio – Microphone',   name: 'Microphone (Shure Drum Mic PG Series)',           stock: 1  },
      { code: 'INV-017', category: 'Audio – Microphone',   name: 'Microphone (Shure Lapel/Headworn)',               stock: 6  },
      // Lights – Controllers
      { code: 'INV-018', category: 'Lights – Controller',  name: 'Controller (Mini Pearl)',                         stock: 1  },
      { code: 'INV-019', category: 'Lights – Controller',  name: 'Controller (Tiger Touch 2)',                      stock: 1  },
      // Lights – Moving Heads
      { code: 'INV-020', category: 'Lights – Moving Head', name: 'Moving Heads (Phantom Mini Beam230)',             stock: 8  },
      { code: 'INV-021', category: 'Lights – Moving Head', name: 'Moving Heads (Phantom BSW 380)',                  stock: 4  },
      { code: 'INV-022', category: 'Lights – Moving Head', name: 'Moving Heads (Weinas Beam250)',                   stock: 2  },
      { code: 'INV-023', category: 'Lights – Moving Head', name: 'Moving Heads (Weinas Beam260)',                   stock: 2  },
      { code: 'INV-024', category: 'Lights – Moving Head', name: 'Moving Heads (Kosmo Macaura)',                    stock: 4  },
      // Lights – Dimmers
      { code: 'INV-025', category: 'Lights – Dimmer',      name: 'Dimmer (Lumos Parled RGBWAU)',                   stock: 8  },
      { code: 'INV-026', category: 'Lights – Dimmer',      name: 'Dimmer (Weinas RGBW 4in1)',                      stock: 8  },
      { code: 'INV-027', category: 'Lights – Dimmer',      name: 'Dimmer (Weinas AW)',                             stock: 8  },
      { code: 'INV-028', category: 'Lights – Dimmer',      name: 'Dimmer (Weinas RGBW)',                           stock: 8  },
      { code: 'INV-029', category: 'Lights – Dimmer',      name: 'Dimmer (Phenomena RGBW)',                        stock: 16 },
      { code: 'INV-030', category: 'Lights – Dimmer',      name: 'Dimmer (Bigdeeper RGB 3in1)',                    stock: 8  },
      { code: 'INV-031', category: 'Lights – Dimmer',      name: 'Dimmer (Bigdeeper AW)',                          stock: 4  },
      { code: 'INV-032', category: 'Lights – Dimmer',      name: 'Dimmer (Phenomena Atomic LED)',                  stock: 4  },
      { code: 'INV-033', category: 'Lights – Dimmer',      name: 'Dimmer (Kosmo Stormy LED)',                      stock: 4  },
      { code: 'INV-034', category: 'Lights – Dimmer',      name: 'Dimmer (Lumos Ledbar)',                          stock: 8  },
      { code: 'INV-035', category: 'Lights – Dimmer',      name: 'Dimmer (Lumos Blinder 4eye)',                    stock: 4  },
      { code: 'INV-036', category: 'Audio – Main Speaker', name: 'Main Speaker (Single 15 inch)',                  stock: 4  },
      { code: 'INV-037', category: 'Audio – Delay Speaker', name: 'Delay Speaker (Single 12 inch)',                 stock: 2  },
      { code: 'INV-038', category: 'Audio – Monitor',       name: 'Wedge Monitor Speaker (Single 12 inch)',         stock: 2  },
      { code: 'INV-039', category: 'Audio – Sub Speaker',    name: 'Sub Powered Speaker',                            stock: 2  },
      { code: 'INV-040', category: 'Audio – Mixer',         name: 'Mixer (16 channel Digital Audio Mixer)',         stock: 1  },
      { code: 'INV-041', category: 'Audio – Playback',      name: 'Audio Playback w/ Laptop',                       stock: 1  },
      { code: 'INV-042', category: 'Lights – Dimmer',       name: 'Dimmer (ParLED Frontlight/Mood Light/Uplight)',  stock: 24 },
      { code: 'INV-043', category: 'Lights – Moving Head',  name: 'Moving Heads (Beam 230)',                        stock: 8  },
      { code: 'INV-044', category: 'Lights – Effects',      name: 'Mac Aura / LED Zoom / LED Atomic / Stormy CC',   stock: 4  },
      { code: 'INV-045', category: 'Lights – Controller',   name: 'Light Controller',                                stock: 2  },
      { code: 'INV-046', category: 'Effects',               name: 'Haze / Smoke Machine Effects',                   stock: 1  },
      { code: 'INV-047', category: 'Equipment Add-on',      name: 'LED Wall 9x12ft / 35 panels',                    stock: 1  },
      { code: 'INV-048', category: 'Equipment Add-on',      name: 'LED Wall 6.5x8ft / 20 panels',                   stock: 1  },
      { code: 'INV-049', category: 'Equipment Add-on',      name: 'Non Slip Aluminum Stage 24 panels',              stock: 1  },
      { code: 'INV-050', category: 'Equipment Add-on',      name: 'Square Truss 40x40ft',                           stock: 1  },
      { code: 'INV-051', category: 'Equipment Add-on',      name: 'Aluminum Inverted U-Truss 15x40ft',              stock: 1  },
      { code: 'INV-052', category: 'Equipment Add-on',      name: 'Aluminum Dome Truss 40x40x15ft',                 stock: 1  },
      { code: 'INV-053', category: 'Equipment Add-on',      name: 'Standby Generator 6.5KVA',                       stock: 1  },
      { code: 'INV-054', category: 'Equipment Add-on',      name: 'Standby Generator Set 40KVA',                    stock: 1  },
      { code: 'INV-055', category: 'Effects',               name: 'Cold Sparkular',                                 stock: 4  },
      { code: 'INV-056', category: 'Effects',               name: 'Fog + Bubble Machine',                           stock: 1  },
      { code: 'INV-057', category: 'Effects',               name: 'Low Lying Fog Machine',                          stock: 1  },
    ];

    for (const item of inventorySeed) {
      const units = Array.from({ length: item.stock }, (_, i) => ({
        id: `${item.code}-U${i + 1}`, name: `Unit ${i + 1}`, condition: 'Operational', inUse: false,
      }));
      await execute(
        'INSERT INTO inventory_items (item_code, category, name, stock, requires_auth, notes) VALUES (?, ?, ?, ?, ?, ?)',
        [item.code, item.category, item.name, item.stock, 0, JSON.stringify(units)],
      );
    }
  }

  const aboutRows = await query('SELECT COUNT(*) AS count FROM about_info');
  if (aboutRows[0].count === 0) {
    await execute(
      'INSERT INTO about_info (id, description, facebook, email, phone, location, service_agreement) VALUES (1, ?, ?, ?, ?, ?, ?)',
      [
        'RRC Professional Lights and Sounds is a service provider that caters to events such as weddings, concerts, corporate occasions, and private gatherings, providing services such as lights and sounds equipment rentals, as well as stage and truss setup, among others.',
        'RRC Professional Lights & Sounds',
        'ricson_duenas@yahoo.com',
        '0955-075-4117 / (042)332-1417',
        'Laylay, Boac, Marinduque',
        'By submitting a booking request, I confirm that the event details I provided are accurate. I understand that this request is subject to RRC availability and admin approval; submitting it does not confirm the booking. RRC will confirm the package, price, payment schedule, and event arrangements with me. I agree to coordinate with RRC and follow the final agreed terms.',
      ],
    );
  }
}

export async function bootstrapDatabase() {
  await ensureDatabaseSchema();
  await seedAuthData();
  await seedReferenceData();
}
