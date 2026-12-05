const normKey = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const parse = (bulkText) => {
    const isNum = (t) => /^\$?[\d][\d,.]*$/.test(t);
    const byKey = new Map();
    for (const raw of bulkText.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) continue;
      // merge thousand-separator commas first ("$4,000" → "$4000") so the
      // comma column-split below can't tear a number in two
      const clean = line.replace(/(\d),(\d{3})\b/g, "$1$2");
      // tabs / commas / 2+ spaces first (clean column pastes); fall back to
      // single spaces so a plain "Name 4,000 80" line parses too
      let tokens = clean.split(/\t+|,| {2,}/).map((t) => t.trim()).filter(Boolean);
      if (tokens.length < 2 || tokens.findIndex(isNum) <= 0) {
        tokens = clean.split(/\s+/).map((t) => t.trim()).filter(Boolean);
      }
      const idx = tokens.findIndex(isNum);
      if (idx <= 0) continue; // no name before the number, or no number at all
      const name = tokens.slice(0, idx).join(" ").replace(/\s+/g, " ");
      const target = parseFloat(tokens[idx].replace(/[$,]/g, ""));
      if (!name || !Number.isFinite(target) || target <= 0) continue;
      byKey.set(normKey(name), { name, target: Math.round(target * 100) / 100 });
    }
    return [...byKey.values()];
  };
const userPaste = `Employee list Name 	Target 	 Achieved
Md. Keramot Ali	$4,000	$80
Shishir Chowdhory	$3,000	$0
Ashraful Alam	$4,000	$320
Mubarok Hosen	$2,000	$220
Tashiba	$2,000	$0
Asif Ibne Kamal	$1,000	$96
Srabonti Ghosh Diba	$1,000	$88
Rakibul Islam	$1,000	$0
Kaniz Fatema	$1,500	$0
Rakib Md Osman Faruque	$2,500	$0
Md. Anisur Rahman	$2,000	$480
Ishtiak Ahmed	$2,500	$104
Md Jahidul Hasan	$1,500	$0
Sharna Cathrina Dias	$1,000	$200
Shihab Alam Khan	$1,000	$0
Abir Hasan Akash	$1,000	$320
Jubeyar	$3,000	$456
Md. Majedul Islam	$2,000	$160
Md. Ismail	$2,000	$1,238
Meherab Hosen Biplov	$1,000	$400
Md. Assaduzzaman	$1,000	$0
Bodruzzaman Nasim	$1,000	$8
Elio Costa	$1,000	$112
Yusuf Ahmed	$1,500	$160
Moin Uddin	$500	$0
H.M.F Al Nihal Thamid Noshin	$500	$0
Md. Niloy	$500	$0`;
const rows = parse(userPaste);
console.log('rows:', rows.length, 'total:', rows.reduce((s, r) => s + r.target, 0));
for (const r of rows) console.log(' ', r.name, '->', r.target);
console.log('comma:', JSON.stringify(parse('Jubeyar, $3,000, $456')));
console.log('space:', JSON.stringify(parse('Md. Keramot Ali $4,000 $80')));
