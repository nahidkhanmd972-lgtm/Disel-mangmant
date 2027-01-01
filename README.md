# Nahid AI Fuel Manager

Commercial fleet diesel accounting web app with Excel-style multi-vehicle entry (200+ rows), automatic meter chaining, tank refill & balance carry-forward, daily CSV/PDF receipts, PWA install support, and **Nahid AI** smart notebook scanning & Q&A.

## Free Standalone Website Link (No Billing / No Card)

1. Push this repository to **GitHub** (use the **GitHub** button inside AI Studio).
2. Create a free account at [Render](https://render.com) (no credit card required).
3. Click **New → Blueprint** (or **New → Web Service**) and select your GitHub repository.
   - If using **Web Service** manually:
     - **Build Command:** `npm install --include=dev --legacy-peer-deps && npm run build`
     - **Start Command:** `npx tsx server.ts`
     - **Plan:** `Free`
4. In Render **Environment Variables**, add your secret keys (never commit them to GitHub):
   - `NODE_ENV` = `production`
   - `GEMINI_API_KEY` = *(your server key for Nahid AI & Smart Notebook Scanner)*
   - `GROQ_API_KEY` = *(optional backup server key for faster Nahid AI replies)*
5. Click **Deploy**. Your free standalone link (`https://...onrender.com`) opens directly in Chrome for everyone and can be installed on Android phones via **Install App / Add to Home Screen**.

> **Keep it awake 24/7 for free (no sleep screen):** Render free web services sleep after ~15 minutes of inactivity. Create a free monitor at [UptimeRobot](https://uptimerobot.com) targeting `https://YOUR-APP.onrender.com/api/ping` every **10 minutes** so the app stays awake for your team.

## Local Development

```bash
npm install
cp .env.example .env
# Add your keys inside .env
npm run dev
```

Open `http://localhost:3000`.

## Production Check

```bash
npm run build
NODE_ENV=production npx tsx server.ts
```

## Support

- Email: nahidkhanmd972@gmail.com
- WhatsApp: +60149627791
