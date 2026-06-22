const express = require('express');
const cors = require('cors');
const nodemailer = require('nodemailer');
const cron = require('node-cron');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(express.json());
app.use(cors());
app.use(express.static(path.join(__dirname, 'public')));

// ─── File-based database ───────────────────────────────────────────────────
const DB_PATH = path.join(__dirname, 'data.json');

function readDB() {
  if (!fs.existsSync(DB_PATH)) return { users: [], predictions: {}, rankHistory: {} };
  try { return JSON.parse(fs.readFileSync(DB_PATH, 'utf8')); }
  catch(e) { return { users: [], predictions: {}, rankHistory: {} }; }
}

function writeDB(data) {
  fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2));
}

// Initialize DB if empty
if (!fs.existsSync(DB_PATH)) writeDB({ users: [], predictions: {}, rankHistory: {} });

// ─── World Cup 2026 live data — openfootball/worldcup.json ────────────────
// Free, public-domain, NO API KEY REQUIRED. Auto-updated by the openfootball
// project as results come in. Source: https://github.com/openfootball/worldcup.json
const WORLDCUP_JSON_URL = 'https://raw.githubusercontent.com/openfootball/worldcup.json/master/2026/worldcup.json';

let matchCache = { data: null, fetchedAt: 0 };
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes — gentle on GitHub's raw CDN

const COUNTRY_CODES = {
  'Mexico':'MX','South Africa':'ZA','South Korea':'KR','Czech Republic':'CZ','Czechia':'CZ',
  'Canada':'CA','Bosnia & Herzegovina':'BA','Qatar':'QA','Switzerland':'CH',
  'Brazil':'BR','Morocco':'MA','Haiti':'HT','Scotland':'GB-SCT',
  'USA':'US','United States':'US','Paraguay':'PY','Australia':'AU','Turkey':'TR','Türkiye':'TR',
  'Germany':'DE','Curaçao':'CW','Ivory Coast':'CI','Ecuador':'EC',
  'Netherlands':'NL','Japan':'JP','Sweden':'SE','Tunisia':'TN',
  'Belgium':'BE','Egypt':'EG','Iran':'IR','New Zealand':'NZ',
  'Spain':'ES','Cape Verde':'CV','Saudi Arabia':'SA','Uruguay':'UY',
  'France':'FR','Senegal':'SN','Iraq':'IQ','Norway':'NO',
  'Argentina':'AR','Algeria':'DZ','Austria':'AT','Jordan':'JO',
  'Portugal':'PT','DR Congo':'CD','Uzbekistan':'UZ','Colombia':'CO',
  'England':'GB-ENG','Croatia':'HR','Ghana':'GH','Panama':'PA'
};

function teamFlag(name) {
  const code = COUNTRY_CODES[name];
  if (!code) return null;
  if (code.includes('-')) {
    // England/Scotland don't have standard emoji flag codes — fall back to the UK flag
    return '🇬🇧';
  }
  return code.replace(/./g, c => String.fromCodePoint(127397 + c.charCodeAt(0)));
}

async function fetchFIFAMatches() {
  const now = Date.now();
  if (matchCache.data && (now - matchCache.fetchedAt) < CACHE_TTL_MS) {
    return matchCache.data;
  }
  try {
    const fetch = require('node-fetch');
    const res = await fetch(WORLDCUP_JSON_URL);
    if (!res.ok) throw new Error('openfootball fetch failed: ' + res.status);
    const data = await res.json();

    const today = new Date();
    const matches = data.matches.map((m, idx) => {
      const kickoff = parseKickoff(m.date, m.time);
      const hasScore = m.score && m.score.ft && m.score.ft.length === 2;
      const status = hasScore ? 'finished' : (isLiveNow(kickoff) ? 'live' : 'upcoming');
      const result = hasScore ? (m.score.ft[0] > m.score.ft[1] ? 'home' : m.score.ft[0] < m.score.ft[1] ? 'away' : 'draw') : null;
      return {
        id: m.num || (idx + 1),
        home: m.team1,
        away: m.team2,
        homeFlag: teamFlag(m.team1),
        awayFlag: teamFlag(m.team2),
        date: kickoff ? kickoff.toISOString() : null,
        group: m.group || m.round,
        round: m.round,
        ground: m.ground,
        status,
        result,
        score: hasScore ? `${m.score.ft[0]}-${m.score.ft[1]}` : null,
        scorers: hasScore ? { home: (m.goals1||[]).map(g=>g.name+' '+g.minute+"'"), away: (m.goals2||[]).map(g=>g.name+' '+g.minute+"'") } : null
      };
    });

    matchCache = { data: matches, fetchedAt: now };
    return matches;
  } catch(e) {
    console.error('[FETCH] openfootball error:', e.message);
    if (matchCache.data) return matchCache.data; // serve stale cache over nothing
    return [];
  }
}

function parseKickoff(dateStr, timeStr) {
  if (!dateStr) return null;
  try {
    const tzMatch = (timeStr || '').match(/UTC([+-]\d+)/);
    const offsetHours = tzMatch ? parseInt(tzMatch[1], 10) : 0;
    const timePart = (timeStr || '00:00').split(' ')[0];
    const iso = `${dateStr}T${timePart}:00${offsetHours >= 0 ? '+' : '-'}${String(Math.abs(offsetHours)).padStart(2,'0')}:00`;
    return new Date(iso);
  } catch(e) { return new Date(dateStr); }
}

function isLiveNow(kickoff) {
  if (!kickoff) return false;
  const now = Date.now();
  const start = kickoff.getTime();
  const end = start + 2.5 * 60 * 60 * 1000; // ~2.5h match window
  return now >= start && now <= end;
}

// ─── Nodemailer setup ──────────────────────────────────────────────────────
function createTransporter() {
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: parseInt(process.env.SMTP_PORT || '587'),
    secure: false,
    auth: {
      user: process.env.SMTP_USER || '',
      pass: process.env.SMTP_PASS || ''
    }
  });
}

async function sendRankEmail(user, newRank, oldRank, points) {
  if (!process.env.SMTP_USER) return; // Skip if email not configured
  const direction = newRank < oldRank ? 'עלית' : 'ירדת';
  const emoji = newRank < oldRank ? '🎉' : '📉';
  const transporter = createTransporter();
  await transporter.sendMail({
    from: `"מונדיאל 2026 – חברה" <${process.env.SMTP_USER}>`,
    to: user.email,
    subject: `${emoji} ${direction} מקום בדירוג – אתה כעת #${newRank}`,
    html: `
      <div dir="rtl" style="font-family:Arial,sans-serif;max-width:480px;margin:auto;border:1px solid #eee;border-radius:12px;overflow:hidden">
        <div style="background:#1a472a;color:white;padding:20px 24px;text-align:center">
          <h2 style="margin:0;font-size:22px">⚽ מונדיאל 2026</h2>
          <p style="margin:4px 0 0;opacity:0.8;font-size:14px">עדכון דירוג</p>
        </div>
        <div style="padding:24px">
          <p style="font-size:16px">היי <strong>${user.name}</strong>,</p>
          <p style="font-size:15px">${emoji} ${direction} מקום בטבלה!</p>
          <div style="background:#f0f7f3;border-radius:8px;padding:16px;text-align:center;margin:16px 0">
            <div style="font-size:13px;color:#666;margin-bottom:4px">מקום נוכחי</div>
            <div style="font-size:36px;font-weight:bold;color:#1a472a">#${newRank}</div>
            <div style="font-size:13px;color:#666;margin-top:4px">${points} נקודות</div>
          </div>
          <p style="font-size:13px;color:#666">מקום קודם: #${oldRank}</p>
          <a href="${process.env.SITE_URL || 'http://localhost:3000'}" 
             style="display:block;background:#1a472a;color:white;text-decoration:none;padding:12px;text-align:center;border-radius:8px;font-size:14px;margin-top:16px">
            נחש את המשחק הבא ›
          </a>
        </div>
        <div style="padding:12px 24px;background:#f9f9f9;font-size:11px;color:#999;text-align:center">
          מועדון ניחושים פנים-ארגוני – לא הימורים אמיתיים
        </div>
      </div>`
  });
}

// ─── Leaderboard calculator ────────────────────────────────────────────────
async function calcLeaderboard(matches) {
  const db = readDB();
  return db.users.map(u => {
    const preds = db.predictions[u.email] || {};
    const correct = matches.filter(m => m.status === 'finished' && preds[m.id] && preds[m.id] === m.result).length;
    const points = correct * 3;
    const total = Object.keys(preds).length;
    return { ...u, points, correct, total };
  }).sort((a,b) => b.points - a.points || b.total - a.total);
}

// ─── Routes ────────────────────────────────────────────────────────────────

// GET /api/matches – fetch live FIFA data
app.get('/api/matches', async (req, res) => {
  try {
    const matches = await fetchFIFAMatches();
    res.json(matches);
  } catch(e) {
    res.status(500).json({ error: e.message });
  }
});

// GET /api/leaderboard
app.get('/api/leaderboard', async (req, res) => {
  const matches = await fetchFIFAMatches();
  const lb = await calcLeaderboard(matches);
  res.json(lb);
});

// POST /api/register
app.post('/api/register', (req, res) => {
  const { name, email, dept } = req.body;
  if (!name || !email) return res.status(400).json({ error: 'שם ואימייל נדרשים' });
  const db = readDB();
  if (db.users.find(u => u.email === email)) {
    return res.json({ ok: true, user: db.users.find(u => u.email === email), existing: true });
  }
  const user = { name, email, dept: dept || '', joined: new Date().toISOString() };
  db.users.push(user);
  writeDB(db);
  res.json({ ok: true, user });
});

// POST /api/predict
app.post('/api/predict', async (req, res) => {
  const { email, matchId, prediction } = req.body;
  if (!email || !matchId || !prediction) return res.status(400).json({ error: 'חסרים פרטים' });

  const matches = await fetchFIFAMatches();
  const match = matches.find(m => m.id == matchId);
  if (!match) return res.status(404).json({ error: 'משחק לא נמצא' });
  if (match.status !== 'upcoming') return res.status(400).json({ error: 'ניחושים נסגרו למשחק זה' });

  const db = readDB();
  if (!db.users.find(u => u.email === email)) return res.status(403).json({ error: 'משתמש לא רשום' });
  if (!db.predictions[email]) db.predictions[email] = {};
  db.predictions[email][matchId] = prediction;
  writeDB(db);
  res.json({ ok: true });
});

// GET /api/my-predictions?email=...
app.get('/api/my-predictions', (req, res) => {
  const { email } = req.query;
  if (!email) return res.status(400).json({ error: 'email required' });
  const db = readDB();
  res.json(db.predictions[email] || {});
});

// POST /api/admin/update-result (manual override for testing)
app.post('/api/admin/update-result', (req, res) => {
  const { matchId, result, score, adminKey } = req.body;
  if (adminKey !== (process.env.ADMIN_KEY || 'mundial2026admin')) {
    return res.status(403).json({ error: 'Unauthorized' });
  }
  // Results update automatically every 5 minutes from the free openfootball feed
  res.json({ ok: true, message: 'תוצאות מתעדכנות אוטומטית כל 5 דקות מ-openfootball.json — אין צורך בעדכון ידני' });
});

// ─── Cron: check rank changes every 10 min ────────────────────────────────
let lastRanks = {};

cron.schedule('*/10 * * * *', async () => {
  console.log('[CRON] Checking rank changes...');
  try {
    const matches = await fetchFIFAMatches();
    const lb = await calcLeaderboard(matches);
    const db = readDB();

    for (let i = 0; i < lb.length; i++) {
      const u = lb[i];
      const newRank = i + 1;
      const oldRank = lastRanks[u.email];
      if (oldRank && oldRank !== newRank) {
        console.log(`[EMAIL] ${u.name}: rank ${oldRank} → ${newRank}`);
        await sendRankEmail(u, newRank, oldRank, u.points);
      }
      lastRanks[u.email] = newRank;
    }
  } catch(e) {
    console.error('[CRON] Error:', e.message);
  }
});

// ─── Start ─────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`\n⚽  Mundial 2026 Server running on port ${PORT}`);
  console.log(`📊  Dashboard: http://localhost:${PORT}`);
  console.log(`🔑  Admin key: ${process.env.ADMIN_KEY || 'mundial2026admin'}\n`);
});
