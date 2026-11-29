/**
 * Seed the LOCAL dev database with believable order data for the visual
 * audit (premium-design skill step 6E: real, uneven, domain-true content).
 * NEVER runs in production — it only writes to localhost.
 */
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();

const employees = [
  "Ishtiak Ahmed",
  "Tanvir Hasan",
  "Sadia Afrin",
  "Rakibul Islam",
  "Mahmudul Karim",
  "Nusrat Jahan",
  "Fahim Rahman",
];

const sources = ["Conversion/Query", "Direct Message", "Referral", "Brief/Invitation", "Upwork Feed"];
const services = [
  "WordPress",
  "Shopify",
  "Webflow",
  "Wix",
  "Squarespace",
  "Landing Page",
  "Custom Development",
];
const statuses = ["Delivered", "WIP", "Cancel"];
const platforms = ["WordPress", "Shopify", "Wix", "Squarespace", "Webflow"];

// Deterministic pseudo-random so reruns look the same (skill: seed data
// deterministically). Include uneven amounts, a zero, a big outlier,
// mixed statuses, long and short client names.
let s = 42;
const rnd = () => {
  s = (s * 16807) % 2147483647;
  return s / 2147483647;
};

const clientNames = [
  "Brightlane Interiors Ltd.",
  "mk",
  "Nordics Home Decor",
  "Sara Whitfield",
  "Techtide Solutions PVT",
  "Ahmed Al-Rashid",
  "Coastal Realty Group",
  "Petit Bistro Lyon",
  "GrowthHack Consulting LLC",
  "yuki_s",
  "Evergreen Dental Care",
  "Summit Outdoors Co.",
  "Lahore Textile Mills",
  "Mira Chen",
  "FitZone Studios",
];

async function main() {
  const count = await db.order.count();
  if (count > 0) {
    console.log(`orders already seeded (${count}) — skipping`);
    return;
  }

  // November 2026 range: day 01 to 28
  const rows: {
    employee: string;
    department: string;
    date: string;
    source: string;
    profile: string;
    clientId: string;
    orderNo: string;
    service: string;
    status: string;
    amount: number;
    fresh: string;
    origin: string;
  }[] = [];

  for (let i = 0; i < 168; i++) {
    const day = 1 + Math.floor(rnd() * 28);
    const date = `2026-11-${String(day).padStart(2, "0")}`;
    const service = services[Math.floor(rnd() * services.length)];
    const status = statuses[rnd() < 0.62 ? 0 : rnd() < 0.75 ? 1 : 2];
    // uneven amounts: mostly small, a few big outliers, one zero
    const base = rnd();
    let amount = base < 0.55 ? 60 + rnd() * 240 : base < 0.9 ? 300 + rnd() * 900 : 1400 + rnd() * 2200;
    if (i === 57) amount = 0;
    rows.push({
      employee: employees[Math.floor(rnd() * employees.length)],
      department: "Web",
      date,
      source: sources[Math.floor(rnd() * sources.length)],
      profile: platforms[Math.floor(rnd() * platforms.length)],
      clientId: `C${1000 + i}`,
      orderNo: `WGN-2026-${String(700 + i)}`,
      service,
      status,
      amount: Math.round(amount * 100) / 100,
      fresh: rnd() < 0.3 ? "Fresh" : "Repeat",
      origin: "ui",
    });
  }
  // one very long client name to test truncation
  rows.push({
    employee: "Ishtiak Ahmed",
    department: "Web",
    date: "2026-11-27",
    source: "Conversion/Query",
    profile: "WordPress",
    clientId: "C1999",
    orderNo: "WGN-2026-999",
    service: "WordPress",
    status: "WIP",
    amount: 720,
    fresh: "Fresh",
    origin: "ui",
  });

  await db.order.createMany({
    data: rows.map((r) => ({ ...r, profile: r.profile })),
  });
  console.log(`seeded ${rows.length} orders`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
