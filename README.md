# ⚽ מונדיאל 2026 – אתר ניחושים לחברה

אתר ניחושים פנים-ארגוני למשחקי המונדיאל 2026, כולל:
- שליפת תוצאות אוטומטית מ-API של FIFA
- ניחוש תוצאות לפני כל משחק
- טבלת דירוג בזמן אמת
- התראות מייל אוטומטיות על שינוי מקום בדירוג

---

## 🚀 הפעלה מהירה

### 1. התקן Node.js
הורד מ: https://nodejs.org (גרסה 18+)

### 2. הכן את הסביבה
```bash
# פתח terminal בתיקיית הפרויקט
npm install

# צור קובץ .env מהתבנית
cp .env.example .env
```

### 3. ערוך את קובץ `.env`
```
SMTP_USER=mundial2026@yourcompany.co.il
SMTP_PASS=your_app_password
SITE_URL=http://YOUR_SERVER_IP:3000
FOOTBALL_API_KEY=your_free_api_key
```

### 4. הפעל
```bash
node server.js
```

פתח בדפדפן: http://localhost:3000

---

## 📧 הגדרת מייל (Gmail)

1. היכנס לחשבון Google → Security → "2-Step Verification" (הפעל אם לא פעיל)
2. Security → "App passwords" → צור סיסמה חדשה לאפליקציה "Mail"
3. הכנס את הסיסמה שהתקבלה בשדה `SMTP_PASS` בקובץ `.env`

---

## ⚽ נתוני המונדיאל — אוטומטי לגמרי, ללא הגדרה

תוצאות, לוח משחקים, מבקיעים וסטטוסים נשלפים **אוטומטית כל 5 דקות**, ללא צורך במפתח API, ממאגר הנתונים הציבורי והחינמי:
[`openfootball/worldcup.json`](https://github.com/openfootball/worldcup.json)

זהו פרויקט קוד-פתוח שמתעדכן בעצמו עם תוצאות אמיתיות מכל משחקי המונדיאל — אין שום צעד הגדרה נדרש מצדך.

---

## ☁️ אירוח בחינם (אופציונלי)

### Railway (הכי קל)
```bash
npm install -g railway
railway login
railway init
railway up
```
הוסף משתני סביבה דרך dashboard.railway.app

### Render
1. GitHub → New Repo, העלה את הקוד
2. render.com → New Web Service → חבר Repo
3. הוסף Environment Variables

---

## 🏗️ מבנה הקוד

```
mundial-server/
├── server.js          # שרת Express + API + Cron jobs
├── public/
│   └── index.html     # כל ה-Frontend (HTML, CSS, JS)
├── data.json          # בסיס הנתונים (נוצר אוטומטית)
├── .env               # משתני סביבה (לא מועלה ל-Git!)
├── .env.example       # תבנית לקובץ .env
└── package.json
```

---

## 📡 API Endpoints

| Method | Path | תיאור |
|--------|------|-------|
| GET | /api/matches | רשימת משחקים + תוצאות |
| GET | /api/leaderboard | טבלת דירוג |
| POST | /api/register | רישום משתתף חדש |
| POST | /api/predict | שמירת ניחוש |
| GET | /api/my-predictions?email=... | ניחושים של משתמש |

---

## ⚠️ הערות

- ניחושים ננעלים אוטומטית עם תחילת המשחק
- תוצאות מתעדכנות אוטומטית כל 30 דקות
- מיילים נשלחים כשמשתתף עולה או יורד מקום

---

*נבנה על ידי Claude · אנתרופיק*
