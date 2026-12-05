/** Test the bulk target parser logic (mirror of members.tsx bulkRows). */
const normKey = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const parse = (bulkText) => {
  const isNum = (t) => /^\$?[\d][\d,.]*$/.test(t);
  const byKey = new Map();
  for (const raw of bulkText.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    let tokens = line.split(/\t+|,| {2,}/).map((t) => t.trim()).filter(Boolean);
    if (tokens.length < 2 || tokens.findIndex(isNum) <= 0) {
      tokens = line.split(/\s+/).map((t) => t.trim()).filter(Boolean);
    }
    const idx = tokens.findIndex(isNum);
    if (idx <= 0) continue;
    const name = tokens.slice(0, idx).join(" ").replace(/\s+/g, " ");
    const target = parseFloat(tokens[idx].replace(/[$,]/g, ""));
    if (!name || !Number.isFinite(target) || target <= 0) continue;
    byKey.set(normKey(name), { name, target: Math.round(target * 100) / 100 });
  }
  return [...byKey.values()];
};

// The user's EXACT paste (tab-separated, header row, trailing spaces)
const userPaste = `Employee list Name \tTarget \t Achieved
Md. Keramot Ali\t$4,000\t$80
Shishir Chowdhory\t$3,000\t$0
Ashraful Alam\t$4,000\t$320
Mubarok Hosen\t$2,000\t$220
Tashiba\t$2,000\t$0
Asif Ibne Kamal\t$1,000\t$96
Srabonti Ghosh Diba\t$1,000\t$88
Rakibul Islam\t$1,000\t$0
Kaniz Fatema\t$1,500\t$0
Rakib Md Osman Faruque\t$2,500\t$0
Md. Anisur Rahman\t$2,000\t$480
Ishtiak Ahmed\t$2,500\t$104
Md Jahidul Hasan\t$1,500\t$0
Sharna Cathrina Dias\t$1,000\t$200
Shihab Alam Khan\t$1,000\t$0
Abir Hasan Akash\t$1,000\t$320
Jubeyar\t$3,000\t$456
Md. Majedul Islam\t$2,000\t$160
Md. Ismail\t$2,000\t$1,238
Meherab Hosen Biplov\t$1,000\t$400
Md. Assaduzzaman\t$1,000\t$0
Bodruzzaman Nasim\t$1,000\t$8
Elio Costa\t$1,000\t$112
Yusuf Ahmed\t$1,500\t$160
Moin Uddin\t$500\t$0
H.M.F Al Nihal Thamid Noshin\t$500\t$0
Md. Niloy\t$500\t$0`;

const rows = parse(userPaste);
console.log("rows parsed:", rows.length);
console.log("total:", rows.reduce((s, r) => s + r.target, 0));
for (const r of rows) console.log(`  ${r.name} -> ${r.target}`);

// single-space fallback
console.log("\nsingle-space:", JSON.stringify(parse("Md. Keramot Ali $4,000 $80")));
// comma paste
console.log("comma:", JSON.stringify(parse("Jubeyar, $3,000, $456")));
// header row skipped?
console.log("header-only line skipped:", parse("Employee list Name \tTarget \t Achieved").length === 0);
