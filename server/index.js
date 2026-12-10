import './loadEnv.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import cors from 'cors';
import express from 'express';
import authRoutes from './routes/auth.js';
import eventsRoutes from './routes/events.js';
import requestsRoutes from './routes/requests.js';
import packagesRoutes from './routes/packages.js';
import userRoutes from './routes/user.js';
import chatRoutes from './routes/chat.js';
import adminRoutes from './routes/admin.js';
import debugRoutes from './routes/debug.js';
import aboutRoutes from './routes/about.js';
import {
  assertRequestStatusSchema,
  bootstrapDatabase,
  ensureDatabaseSchema,
} from './bootstrap.js';
import { closeDatabasePool, query } from './db.js';
import { verifyMailer } from './mailer.js';
import { startRequestExpiryJob } from './requestExpiry.js';
import { requireAuth, requireAdmin, scopeCustomerRequest } from './authMiddleware.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 4000;
const allowedOrigins = (process.env.CORS_ORIGINS || process.env.CLIENT_ORIGIN || 'https://rrc-client.vercel.app')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ limit: '10mb', extended: true }));
app.use(cors({
  origin: allowedOrigins.length > 0 ? allowedOrigins : true,
  credentials: true,
}));

app.get('/healthz', async (_req, res) => {
  try {
    await query('SELECT 1');
    await assertRequestStatusSchema();
    res.status(200).json({ ok: true });
  } catch (error) {
    console.error('Health check failed:', error.message);
    res.status(503).json({ ok: false });
  }
});

app.use('/api/auth', authRoutes);
app.use('/api/events', eventsRoutes);
app.use('/api/requests', requireAuth, scopeCustomerRequest, requestsRoutes);
app.use('/api/packages', packagesRoutes);
app.use('/api/user', requireAuth, scopeCustomerRequest, userRoutes);
app.use('/api/chat', requireAuth, scopeCustomerRequest, chatRoutes);
app.use('/api/admin', requireAuth, requireAdmin, adminRoutes);
if (process.env.NODE_ENV !== 'production' && process.env.ENABLE_DEBUG_ROUTES === 'true') {
  app.use('/api/debug', requireAuth, requireAdmin, debugRoutes);
}
app.use('/api/about', aboutRoutes);

// ── ONE-TIME RESEED ENDPOINT ──────────────────────────────────────────────
// Protected by RESEED_SECRET env var. Call once, then remove this block.
// Usage: GET /api/reseed-packages?secret=YOUR_SECRET
app.get('/api/reseed-packages', async (req, res) => {
  const secret = process.env.RESEED_SECRET;
  if (!secret) return res.status(404).json({ error: 'Not found' });
  if (req.query.secret !== secret) {
    return res.status(403).json({ error: 'Forbidden – invalid or missing secret.' });
  }
  try {
    const { execute, safeJson } = await import('./db.js');
    const pkgSeed = [
      { section: 'cosupplier', name: 'Package A', subtitle: 'BASIC PA', occasion: 'for Wedding Ceremony Only', note: 'for indoor/outdoor with less than 100 pax at uniform venue for program ceremony only\n3 pax staff + 1 driver', price: 4000, promo: 3500, color: 'blue', groups: [{ category: 'SOUNDS', items: [{ qty: '2 pcs', name: 'Main Speaker (Kevler VRX932A Line Array Speaker)' }, { qty: '1 pc', name: 'Mixer (Presonus SL32)' }, { qty: '2 pcs', name: 'Microphone (Shure Wireless Mic)' }] }] },
      { section: 'cosupplier', name: 'Package B', subtitle: 'BASIC L&S', occasion: 'for Wedding & Birthday Reception', note: 'for indoor/outdoor with less than 200 pax\n4 pax staff + 1 driver', price: 12000, promo: 10000, color: 'blue', groups: [{ category: 'SOUNDS', items: [{ qty: '2 pcs', name: 'Main Speaker (Kevler VRX932A Line Array Speaker)' }, { qty: '1 pc', name: 'Sub Speaker (VRX Sub Single 18)' }, { qty: '1 pc', name: 'Delay Speaker (Single 12 inch)' }, { qty: '1 set', name: 'Mixer (16 channel Digital Audio Mixer)' }, { qty: '2 pcs', name: 'Microphone (Shure Wireless Mic)' }, { qty: '1 pc', name: 'Audio Playback w/ Laptop' }] }, { category: 'LIGHTS', items: [{ qty: '12 pcs', name: 'Dimmer (ParLED Frontlight/Mood Light/Uplight)' }, { qty: '2 pcs', name: 'Moving Heads (Beam 230)' }, { qty: '1 pc', name: 'Controller (Tiger Touch 2)' }, { qty: '1 pc', name: 'Haze / Smoke Machine Effects' }] }] },
      { section: 'cosupplier', name: 'Package C', subtitle: 'FULL L&S', occasion: 'for Wedding & Birthday Reception', note: 'for indoor/outdoor with 100-250 pax at uniform venue\n7 pax staff + 1 driver', price: 17000, promo: 15000, color: 'blue', groups: [{ category: 'SOUNDS', items: [{ qty: '2 pcs', name: 'Main Speaker (Single 15 inch)' }, { qty: '1 pc', name: 'Delay Speaker (Single 12 inch)' }, { qty: '1 pc', name: 'Sub Powered Speaker' }, { qty: '1 set', name: 'Mixer (16 channel Digital Audio Mixer)' }, { qty: '3 pcs', name: 'Microphone (Wireless)' }, { qty: '1 pc', name: 'Audio Playback w/ Laptop' }] }, { category: 'LIGHTS', items: [{ qty: '18 pcs', name: 'Dimmer (ParLED Frontlight/Mood Light/Uplight)' }, { qty: '4 pcs', name: 'Moving Heads (Beam 230)' }, { qty: '4 pcs', name: 'Mac Aura / LED Zoom / LED Atomic / Stormy CC' }, { qty: '1 pc', name: 'Light Controller' }, { qty: '1 pc', name: 'Haze / Smoke Machine Effects' }] }] },
      { section: 'cosupplier', name: 'Package D', subtitle: 'UPGRADED L&S', occasion: 'for Wedding & Birthday Reception', note: 'for indoor/outdoor with 250 above pax at uniform venue\n8 pax staff + 1 driver', price: 22000, promo: 20000, color: 'blue', groups: [{ category: 'SOUNDS', items: [{ qty: '4 pcs', name: 'Main Speaker (Single 15 inch)' }, { qty: '2 pcs', name: 'Delay Speaker (Single 12 inch)' }, { qty: '2 pcs', name: 'Wedge Monitor Speaker (Single 12 inch)' }, { qty: '2 pcs', name: 'Sub Powered Speaker' }, { qty: '1 set', name: 'Mixer (16 channel Digital Mixer)' }, { qty: '4 pcs', name: 'Microphone (Wireless)' }, { qty: '1 pc', name: 'Audio Playback w/ Laptop' }] }, { category: 'LIGHTS', items: [{ qty: '24 pcs', name: 'Dimmer (ParLED Frontlight/Mood Light/Uplight)' }, { qty: '8 pcs', name: 'Moving Heads (Beam 230)' }, { qty: '4 pcs', name: 'Mac Aura / LED Zoom' }, { qty: '4 pcs', name: 'LED Atomic / Stormy CC or LED Bar' }, { qty: '2 pcs', name: 'Light Controller' }, { qty: '1 pc', name: 'Haze / Smoke Machine Effects' }] }] },
      { section: 'equipment', name: 'Acoustic Equipment',                   subtitle: 'for 1 Acoustic Guitar/Keyboard, 1 Stage Monitor, 2 Microphone',    occasion: 'Addon', note: '', price: 2000,  promo: 0,     color: 'blue', groups: [] },
      { section: 'equipment', name: 'Semi-Acoustic Equipment',              subtitle: 'for Acoustic Guitar + Keyboard, 2 Stage Monitors, 2 Microphone',   occasion: 'Addon', note: '', price: 3000,  promo: 0,     color: 'blue', groups: [] },
      { section: 'equipment', name: 'Band Equipment/BackLine',              subtitle: 'Drumset, Guitar Amp, Bass Amp, Keyboard Amp & Monitors',             occasion: 'Addon', note: '', price: 6000,  promo: 0,     color: 'blue', groups: [] },
      { section: 'equipment', name: 'Projector + Wide Screen w/ HDMI Cable', subtitle: '',                                                                 occasion: 'Addon', note: '', price: 2000,  promo: 0,     color: 'blue', groups: [] },
      { section: 'equipment', name: 'LED Wall',                             subtitle: '9x12ft or 2.5x3.5m – 35 panels (1 set)',                             occasion: 'Addon', note: '', price: 25000, promo: 23000, color: 'blue', groups: [] },
      { section: 'equipment', name: 'LED Wall 6.5x8ft or 2x2.5m',          subtitle: '20 panels (Half set)',                                                  occasion: 'Addon', note: '', price: 15000, promo: 13500, color: 'blue', groups: [] },
      { section: 'equipment', name: 'LED Wall Reveal',                      subtitle: '',                                                                      occasion: 'Addon', note: '', price: 5000, promo: 0, color: 'blue', groups: [] },
      { section: 'equipment', name: 'Non Slip Aluminum Stage',              subtitle: '24 panels 16x24ft, Height: 2-3.5ft (1 set)',                            occasion: 'Addon', note: '', price: 15000, promo: 14000, color: 'blue', groups: [] },
      { section: 'equipment', name: 'Non Slip Aluminum Stage (Half Set)',   subtitle: '12 panels 12x16ft, Height: 2-3.5ft',                                    occasion: 'Addon', note: '', price: 8000, promo: 7500, color: 'blue', groups: [] },
      { section: 'equipment', name: 'Square Truss',                         subtitle: 'For ceiling treatment, Size: 40x40ft',                                  occasion: 'Addon', note: '', price: 35000, promo: 33000, color: 'blue', groups: [] },
      { section: 'equipment', name: 'Aluminum Inverted U-Truss',            subtitle: 'Size: 15x40ft',                                                         occasion: 'Addon', note: '', price: 10000, promo: 8500, color: 'blue', groups: [] },
      { section: 'equipment', name: 'Aluminum Dome Truss',                  subtitle: 'Size: 40x40x15ft',                                                      occasion: 'Addon', note: '', price: 75000, promo: 70000, color: 'blue', groups: [] },
      { section: 'equipment', name: 'Standby Generator 6.5KVA',              subtitle: 'Gasoline fuel excluded',                                                occasion: 'Addon', note: '', price: 2500, promo: 2000, color: 'blue', groups: [] },
      { section: 'equipment', name: 'Standby Generator Set 40KVA',          subtitle: 'Gasoline fuel excluded',                                                occasion: 'Addon', note: '', price: 15000, promo: 0, color: 'blue', groups: [] },
      { section: 'equipment', name: 'Steel Barriers',                       subtitle: '4x8ft',                                                                  occasion: 'Addon', note: '', price: 800, promo: 600, color: 'blue', groups: [] },
      { section: 'effects',   name: '2pcs Cold Sparkular',                  subtitle: '', occasion: 'Addon', note: '', price: 7000,  promo: 6500,  color: 'blue', groups: [] },
      { section: 'effects',   name: '4pcs Cold Sparkular',                  subtitle: '', occasion: 'Addon', note: '', price: 12000, promo: 11000, color: 'blue', groups: [] },
      { section: 'effects',   name: 'Fubbles (Fog + Bubbles) Machine Effects', subtitle: '', occasion: 'Addon', note: '', price: 6500, promo: 6000, color: 'blue', groups: [] },
      { section: 'effects',   name: 'Low Lying Fog Machine',                subtitle: '', occasion: 'Addon', note: '', price: 3500,  promo: 3000,  color: 'blue', groups: [] },
      { section: 'effects',   name: 'Smoke Machine',                        subtitle: '', occasion: 'Addon', note: '', price: 750,  promo: 0,     color: 'blue', groups: [] },
      { section: 'effects',   name: 'Smoke Jet Effects (Fast Disappearing)', subtitle: '', occasion: 'Addon', note: '', price: 15000, promo: 0, color: 'blue', groups: [] },
      { section: 'effects',   name: 'Confetti Blaster Blizzard (CO2)',      subtitle: '', occasion: 'Addon', note: '', price: 15000, promo: 0, color: 'blue', groups: [] },
      { section: 'effects',   name: 'Laser + Glittered Effects',             subtitle: '', occasion: 'Addon', note: '', price: 15000, promo: 13500, color: 'blue', groups: [] },
      { section: 'effects',   name: 'Foam Machine for Outdoor',               subtitle: '', occasion: 'Addon', note: '', price: 15000, promo: 0, color: 'blue', groups: [] },
      { section: 'effects',   name: 'Follow Spot with Tripod',                subtitle: '', occasion: 'Addon', note: '', price: 1500, promo: 0, color: 'blue', groups: [] },
      { section: 'effects',   name: 'String Lights 200 Incandescent Bulbs',   subtitle: '65 meters', occasion: 'Addon', note: '', price: 5500, promo: 5000, color: 'blue', groups: [] },
      { section: 'misc', name: 'Booking Duration',               subtitle: '4 hours',           occasion: 'Misc', note: '', price: 4000, promo: 0, color: 'blue', groups: [] },
      { section: 'misc', name: 'Booking Duration Extension',     subtitle: '2,500.00 per hour after 30 minutes', occasion: 'Misc', note: '', price: 0, promo: 0, color: 'blue', groups: [] },
      { section: 'misc', name: 'Mobilization Fee (Boac)',        subtitle: '1,500.00',          occasion: 'Misc', note: '', price: 0, promo: 0, color: 'blue', groups: [] },
      { section: 'misc', name: 'Mobilization Fee (Gasan)',       subtitle: '2,000.00',          occasion: 'Misc', note: '', price: 0, promo: 0, color: 'blue', groups: [] },
      { section: 'misc', name: 'Mobilization Fee (Mogpog)',      subtitle: '2,000.00',          occasion: 'Misc', note: '', price: 0, promo: 0, color: 'blue', groups: [] },
      { section: 'misc', name: 'Mobilization Fee (Sta. Cruz)',   subtitle: '3,500.00',          occasion: 'Misc', note: '', price: 0, promo: 0, color: 'blue', groups: [] },
      { section: 'misc', name: 'Mobilization Fee (Buenavista)', subtitle: '3,000.00',          occasion: 'Misc', note: '', price: 0, promo: 0, color: 'blue', groups: [] },
      { section: 'misc', name: 'Mobilization Fee (Torrijos)',   subtitle: '5,000.00',          occasion: 'Misc', note: '', price: 0, promo: 0, color: 'blue', groups: [] },
    ];
    const inventorySeed = [
      { code: 'INV-001', category: 'Audio – Mixer',        name: 'Mixer (Presonus SL32)',                           stock: 1  },
      { code: 'INV-002', category: 'Audio – Mixer',        name: 'Mixer (Midas M32 + DL32)',                        stock: 1  },
      { code: 'INV-003', category: 'Audio – Main Speaker', name: 'Main Speaker (Kevler VRX932A Line Array Speaker)', stock: 10 },
      { code: 'INV-004', category: 'Audio – Main Speaker', name: 'Main Speaker (Ad Flex15A)',                       stock: 2  },
      { code: 'INV-005', category: 'Audio – Main Speaker', name: 'Main Speaker (XLine Dual 15 Passive)',            stock: 4  },
      { code: 'INV-006', category: 'Audio – Sub Speaker',  name: 'Sub Speaker (VRX Sub Single 18)',                 stock: 2  },
      { code: 'INV-007', category: 'Audio – Sub Speaker',  name: 'Sub Speaker (KV2 Dual 18 Passive)',               stock: 4  },
      { code: 'INV-008', category: 'Audio – Sub Speaker',  name: 'Sub Speaker (Subscoope Single 18)',               stock: 4  },
      { code: 'INV-009', category: 'Audio – Monitor',      name: 'Monitor Speaker (Ad Wedge Monitor)',              stock: 4  },
      { code: 'INV-010', category: 'Audio – Microphone',   name: 'Microphone (Shure Wireless Mic)',                 stock: 6  },
      { code: 'INV-011', category: 'Audio – Microphone',   name: 'Microphone (RBR Wireless Mic)',                   stock: 8  },
      { code: 'INV-012', category: 'Audio – Microphone',   name: 'Microphone (Sennheiser E835 Wired Mic)',          stock: 3  },
      { code: 'INV-013', category: 'Audio – Microphone',   name: 'Microphone (Ad M3 Wired Mic)',                    stock: 3  },
      { code: 'INV-014', category: 'Audio – Microphone',   name: 'Microphone (Shure SM57)',                         stock: 3  },
      { code: 'INV-015', category: 'Audio – Microphone',   name: 'Microphone (Shure SM81)',                         stock: 4  },
      { code: 'INV-016', category: 'Audio – Microphone',   name: 'Microphone (Shure Drum Mic PG Series)',           stock: 1  },
      { code: 'INV-017', category: 'Audio – Microphone',   name: 'Microphone (Shure Lapel/Headworn)',               stock: 6  },
      { code: 'INV-018', category: 'Lights – Controller',  name: 'Controller (Mini Pearl)',                         stock: 1  },
      { code: 'INV-019', category: 'Lights – Controller',  name: 'Controller (Tiger Touch 2)',                      stock: 1  },
      { code: 'INV-020', category: 'Lights – Moving Head', name: 'Moving Heads (Phantom Mini Beam230)',             stock: 8  },
      { code: 'INV-021', category: 'Lights – Moving Head', name: 'Moving Heads (Phantom BSW 380)',                  stock: 4  },
      { code: 'INV-022', category: 'Lights – Moving Head', name: 'Moving Heads (Weinas Beam250)',                   stock: 2  },
      { code: 'INV-023', category: 'Lights – Moving Head', name: 'Moving Heads (Weinas Beam260)',                   stock: 2  },
      { code: 'INV-024', category: 'Lights – Moving Head', name: 'Moving Heads (Kosmo Macaura)',                    stock: 4  },
      { code: 'INV-025', category: 'Lights – Dimmer',      name: 'Dimmer (Lumos Parled RGBWAU)',                    stock: 8  },
      { code: 'INV-026', category: 'Lights – Dimmer',      name: 'Dimmer (Weinas RGBW 4in1)',                       stock: 8  },
      { code: 'INV-027', category: 'Lights – Dimmer',      name: 'Dimmer (Weinas AW)',                              stock: 8  },
      { code: 'INV-028', category: 'Lights – Dimmer',      name: 'Dimmer (Weinas RGBW)',                            stock: 8  },
      { code: 'INV-029', category: 'Lights – Dimmer',      name: 'Dimmer (Phenomena RGBW)',                         stock: 16 },
      { code: 'INV-030', category: 'Lights – Dimmer',      name: 'Dimmer (Bigdeeper RGB 3in1)',                     stock: 8  },
      { code: 'INV-031', category: 'Lights – Dimmer',      name: 'Dimmer (Bigdeeper AW)',                           stock: 4  },
      { code: 'INV-032', category: 'Lights – Dimmer',      name: 'Dimmer (Phenomena Atomic LED)',                   stock: 4  },
      { code: 'INV-033', category: 'Lights – Dimmer',      name: 'Dimmer (Kosmo Stormy LED)',                       stock: 4  },
      { code: 'INV-034', category: 'Lights – Dimmer',      name: 'Dimmer (Lumos Ledbar)',                           stock: 8  },
      { code: 'INV-035', category: 'Lights – Dimmer',      name: 'Dimmer (Lumos Blinder 4eye)',                     stock: 4  },
      { code: 'INV-036', category: 'Audio – Main Speaker', name: 'Main Speaker (Single 15 inch)',                  stock: 4  },
      { code: 'INV-037', category: 'Audio – Delay Speaker', name: 'Delay Speaker (Single 12 inch)',                 stock: 2  },
      { code: 'INV-038', category: 'Audio – Monitor',       name: 'Wedge Monitor Speaker (Single 12 inch)',         stock: 2  },
      { code: 'INV-039', category: 'Audio – Sub Speaker',    name: 'Sub Powered Speaker',                            stock: 2  },
      { code: 'INV-040', category: 'Audio – Mixer',         name: 'Mixer (16 channel Digital Audio Mixer)',         stock: 1  },
      { code: 'INV-041', category: 'Audio – Playback',      name: 'Audio Playback w/ Laptop',                       stock: 1  },
      { code: 'INV-042', category: 'Lights – Dimmer',       name: 'Dimmer (ParLED Frontlight/Mood Light/Uplight)',  stock: 24 },
      { code: 'INV-043', category: 'Lights – Moving Head',  name: 'Moving Heads (Beam 230)',                        stock: 8  },
      { code: 'INV-044', category: 'Lights – Effects',      name: 'Mac Aura / LED Zoom / LED Atomic / Stormy CC',   stock: 4  },
      { code: 'INV-045', category: 'Lights – Controller',   name: 'Light Controller',                               stock: 2  },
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

    await execute('DELETE FROM packages');
    for (const pkg of pkgSeed) {
      await execute(
        'INSERT INTO packages (section, name, subtitle, occasion, note, price, promo, color, groups_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [pkg.section, pkg.name, pkg.subtitle, pkg.occasion, pkg.note, pkg.price, pkg.promo, pkg.color, JSON.stringify(pkg.groups)],
      );
    }

    await execute('DELETE FROM inventory_items');
    for (const item of inventorySeed) {
      const units = Array.from({ length: item.stock }, (_, i) => ({
        id: `${item.code}-U${i + 1}`, name: `Unit ${i + 1}`, condition: 'Operational', inUse: false,
      }));
      await execute(
        'INSERT INTO inventory_items (item_code, category, name, stock, requires_auth, notes) VALUES (?, ?, ?, ?, ?, ?)',
        [item.code, item.category, item.name, item.stock, 0, JSON.stringify(units)],
      );
    }

    res.json({ ok: true, message: `Seeded ${pkgSeed.length} packages/addons/misc and ${inventorySeed.length} inventory items.` });
  } catch (err) {
    console.error('Reseed error:', err);
    res.status(500).json({ error: err.message });
  }
});
// ── END ONE-TIME RESEED ENDPOINT ─────────────────────────────────────────────

const clientDistPath = path.join(__dirname, '..', 'client', 'dist');
if (fs.existsSync(clientDistPath)) {
  app.use(express.static(clientDistPath));
  app.get('*', (req, res) => {
    res.sendFile(path.join(clientDistPath, 'index.html'));
  });
} else {
  app.get('/', (req, res) => {
    res.json({ success: true, message: 'RRC API is running.' });
  });
}

console.log('Server startup environment:');
console.log('MYSQL_HOST=', process.env.MYSQL_HOST);
console.log('MYSQL_PORT=', process.env.MYSQL_PORT);
console.log('MYSQL_USER set=', Boolean(process.env.MYSQL_USER));
console.log('MYSQL_PASSWORD set=', Boolean(process.env.MYSQL_PASSWORD));
console.log('MYSQL_DATABASE=', process.env.MYSQL_DATABASE);
console.log('MYSQL_SSL=', process.env.MYSQL_SSL);
console.log('BREVO_API_KEY set=', Boolean(process.env.BREVO_API_KEY));
console.log('EMAIL_USER=', process.env.EMAIL_USER || '(not set)');
console.log('NODE_ENV=', process.env.NODE_ENV);
console.log('CORS_ORIGINS=', process.env.CORS_ORIGINS || process.env.CLIENT_ORIGIN);

const startServer = () => {
  startRequestExpiryJob();
  app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
    // Verify SMTP connectivity at startup — check Render logs for ✅ or ❌
    verifyMailer().catch(() => {}); // errors already logged inside verifyMailer
  });
};

const skipDatabaseSeeding = String(process.env.SKIP_DATABASE_BOOTSTRAP).toLowerCase() === 'true';

async function initializeServer() {
  try {
    if (skipDatabaseSeeding) {
      console.log('Database seeding skipped by configuration; ensuring schema is current.');
      await ensureDatabaseSchema();
    } else {
      await bootstrapDatabase();
    }
    startServer();
  } catch (error) {
    console.error('Server startup aborted: database schema initialization failed:', error.message);
    try {
      await closeDatabasePool();
    } catch (closeError) {
      console.error('Unable to close the database pool after startup failure:', closeError.message);
    }
    process.exitCode = 1;
  }
}

initializeServer();
