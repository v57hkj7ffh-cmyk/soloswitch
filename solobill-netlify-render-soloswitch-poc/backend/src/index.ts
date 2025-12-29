import express from "express";
import cors from "cors";
import { chromium, Browser } from "playwright";

type Offer = {
  category: "internet";
  provider: string;
  plan: string;
  monthly: number;
  rating: number | null;
  sourceUrl: string;
  fetchedAt: string;
  expiresAt: string;
};

const app = express();
app.use(cors({ origin: "*", methods: ["GET", "POST", "OPTIONS"] }));
app.use(express.json({ limit: "2mb" }));

const PORT = Number(process.env.PORT || 3001);

// Allowlisted providers for POC (expand later)
const PROVIDERS: Array<{
  provider: string;
  url: string;
  // Optional plan naming conventions
  planLabel: string;
  rating: number | null;
}> = [
  {
    provider: "Aussie Broadband",
    url: "https://www.aussiebroadband.com.au/internet/nbn-plans/",
    planLabel: "NBN",
    rating: 4.3
  },
  {
    provider: "Superloop",
    url: "https://www.superloop.com/internet/nbn/",
    planLabel: "NBN",
    rating: 4.1
  },
  {
    provider: "Tangerine",
    url: "https://www.tangerine.com.au/nbn/nbn-broadband",
    planLabel: "NBN",
    rating: 4.0
  }
];

function speedFromQuery(speedRaw: string | undefined): { down: number; up: number; label: string } {
  if (!speedRaw) return { down: 500, up: 50, label: "500/50" };
  const m = speedRaw.match(/^(\d{2,4})[_\/](\d{1,3})$/);
  if (!m) return { down: 500, up: 50, label: "500/50" };
  return { down: Number(m[1]), up: Number(m[2]), label: `${m[1]}/${m[2]}` };
}

function addDaysISO(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString();
}

// A generic text-based extractor: find the first $ amount within N chars of the speed label.
// This is intentionally simple for POC.
function extractMonthlyPrice(text: string, speedLabel: string): number | null {
  const escaped = speedLabel.replace("/", "\\/");
  const re = new RegExp(`${escaped}[\\s\\S]{0,220}?\\$\\s*([0-9]{1,3}(?:\\.[0-9]{1,2})?)\\s*(?:\\/|per)?\\s*(?:mth|month|mo)`, "i");
  const m = text.match(re);
  if (m && m[1]) return Number(m[1]);

  // Fallback: speedLabel then any $ amount (no /mth token)
  const re2 = new RegExp(`${escaped}[\\s\\S]{0,220}?\\$\\s*([0-9]{1,3}(?:\\.[0-9]{1,2})?)`, "i");
  const m2 = text.match(re2);
  if (m2 && m2[1]) return Number(m2[1]);

  return null;
}

let browser: Browser | null = null;

async function getBrowser(): Promise<Browser> {
  if (browser) return browser;
  browser = await chromium.launch({
    headless: true
  });
  return browser;
}

async function scrapeProvider(url: string, speedLabel: string): Promise<number | null> {
  const b = await getBrowser();
  const page = await b.newPage({
    userAgent: "SoloSwitchBot/0.1 (POC; contact: support@solobill.example)"
  });
  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });

    // Allow some client-side rendering
    await page.waitForTimeout(1200);

    const text = await page.evaluate(() => document.body?.innerText || "");
    const price = extractMonthlyPrice(text, speedLabel);
    return price;
  } catch (err) {
    console.error("scrape failed", url, err);
    return null;
  } finally {
    await page.close().catch(() => {});
  }
}

app.get("/health", (_req, res) => {
  res.json({ ok: true, ts: new Date().toISOString() });
});

app.get("/offers/search", async (req, res) => {
  try {
    const category = String(req.query.category || "").toLowerCase();
    if (category !== "internet") {
      res.status(400).json({ error: "Only category=internet is supported in this POC." });
      return;
    }

    const postcode = String(req.query.postcode || "");
    // Postcode is accepted but not used in this POC (future: address eligibility checks).
    if (!postcode) {
      res.status(400).json({ error: "postcode is required" });
      return;
    }

    const { label: speedLabel } = speedFromQuery(String(req.query.speed || "500_50"));

    const fetchedAt = new Date().toISOString();
    const expiresAt = addDaysISO(3);

    const results: Offer[] = [];
    for (const p of PROVIDERS) {
      const monthly = await scrapeProvider(p.url, speedLabel);
      if (monthly === null || Number.isNaN(monthly)) continue;

      results.push({
        category: "internet",
        provider: p.provider,
        plan: `${p.planLabel} ${speedLabel}`,
        monthly,
        rating: p.rating,
        sourceUrl: p.url,
        fetchedAt,
        expiresAt
      });
    }

    // Sort cheapest first
    results.sort((a, b) => a.monthly - b.monthly);

    res.json({
      category: "internet",
      postcode,
      speed: speedLabel,
      offers: results,
      fetchedAt,
      expiresAt,
      trackedProviders: PROVIDERS.map(p => p.provider)
    });
  } catch (err: any) {
    console.error(err);
    res.status(500).json({ error: "Search failed", detail: String(err?.message || err) });
  }
});

app.get("/redirect", (req, res) => {
  const to = String(req.query.to || "");
  if (!to) {
    res.status(400).send("Missing to=");
    return;
  }
  // Basic attribution log (POC)
  console.log("redirect", { to, ua: req.headers["user-agent"], at: new Date().toISOString() });
  res.redirect(to);
});

// Graceful shutdown
process.on("SIGTERM", async () => {
  try {
    if (browser) await browser.close();
  } finally {
    process.exit(0);
  }
});

app.listen(PORT, () => {
  console.log(`Solo Switch API listening on :${PORT}`);
});
