// Detail laga KHUSUS "Championship (ASIA)" dari Flashscore. Dipanggil: /api/flash?s=bola&home=..&away=..&at=<ms>[&id=..][&debug=1]
// Bentuk balasan sama persis dengan /api/match, jadi tampilan tidak perlu diubah.
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const BASES = ['https://global.flashscore.ninja/2/x/feed/', 'https://d.flashscore.com/x/feed/'];
const H = { 'x-fsign': 'SW9D1eZo', 'user-agent': UA, accept: '*/*', origin: 'https://www.flashscore.com', referer: 'https://www.flashscore.com/' };

async function feed(p) {
  let err;
  for (const b of BASES) {
    try {
      const r = await fetch(b + p, { headers: H, signal: AbortSignal.timeout(8000) });
      if (!r.ok) { err = new Error('HTTP ' + r.status); continue; }
      const t = await r.text(); if (t && t.length > 2) return t; err = new Error('data kosong');
    } catch (e) { err = e; }
  }
  throw err;
}
const recs = t => t.split('~').map(r => { const o = {}; r.split('¬').forEach(f => { const i = f.indexOf('÷'); if (i > 0) { const k = f.slice(0, i); if (!(k in o)) o[k] = f.slice(i + 1); } }); return o; });

const STOP = /\b(fc|cf|afc|sc|ac|fk|the|club|city|united|utd)\b/g;
const norm = s => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(STOP, ' ').replace(/[^a-z0-9]/g, '');
const same = (a, b) => !!a && !!b && (a === b || (Math.min(a.length, b.length) >= 4 && (a.includes(b) || b.includes(a))));
const hit = (n, ...names) => names.some(v => same(norm(v), n));

async function findMatch(q) {
  const home = norm(q.home), away = norm(q.away), at = +q.at || Date.now(), want = /^fs:/.test(q.id || '') ? q.id.slice(3) : '';
  const rs = await Promise.allSettled([0, -1, 1].map(d => feed(`f_1_${d}_7_en_1`)));
  if (rs.every(r => r.status === 'rejected')) throw new Error('daftar laga Flashscore: ' + rs[0].reason.message);
  let best = null, bd = 1e18;
  for (const r of rs) {
    if (r.status !== 'fulfilled') continue;
    let lg = '';
    for (const o of recs(r.value)) {
      if (o.ZA) { lg = o.ZA; continue; }
      if (!o.AA || !o.AE) continue;
      const ok = want ? o.AA === want : (hit(home, o.AE, o.WM) && hit(away, o.AF, o.WN)) || (hit(home, o.AF, o.WN) && hit(away, o.AE, o.WM));
      const dt = want ? 0 : Math.abs((+o.AD || 0) * 1000 - at);
      if (ok && dt < 36e5 * 18 && dt < bd) { best = { ...o, lg, swap: !(hit(home, o.AE, o.WM)) }; bd = dt; }
    }
  }
  if (!best) throw new Error('laga tidak ditemukan di Flashscore');
  return best;
}

async function lineupFeed(id) { let err; for (const p of ['df_lu_1_', 'df_li_1_']) { try { return { p, t: await feed(p + id) }; } catch (e) { err = e; } } throw err; }
const img = p => p && /\.(png|svg|jpg|webp)$/i.test(p) ? 'https://static.flashscore.com/res/image/data/' + p : '';

function incidents(t) {
  const out = [];
  for (const o of recs(t)) {
    if (!o.IA || !o.IB) continue;
    const all = Object.keys(o).filter(k => /^I[A-Z]*$/.test(k) && !['IA', 'IB'].includes(k)).map(k => o[k]).join(' ');
    const min = String(o.IB).replace(/[^\d+]/g, ''), side = o.IA === '2' ? 1 : 0, nm = o.IF || o.IM || '';
    const kind = /own goal|bunuh/i.test(all) || /goal/i.test(all) && !/disallow|cancel/i.test(all) ? 'goal' : /red/i.test(all) ? 'red' : /yellow/i.test(all) ? 'yellow' : /subst/i.test(all) ? 'sub' : '';
    if (!kind) continue;
    out.push({ min: min + "'", kind, side, txt: nm + (/own goal/i.test(all) ? ' (bunuh diri)' : /penalt/i.test(all) && kind === 'goal' ? ' (penalti)' : ''), t: parseInt(min) || 0 });
  }
  return out.sort((a, b) => a.t - b.t);
}
function stats(t) {
  const seen = new Set(), out = [];
  for (const o of recs(t)) if (o.SG && o.SH != null && o.SI != null && !seen.has(o.SG)) { seen.add(o.SG); out.push({ n: o.SG, h: String(o.SH), a: String(o.SI) }); }
  return out;
}
// Susunan pemain: dibaca dari judul bagian (Starting Lineups / Substitutes) lalu baris pemain (nama + nomor).
function lineups(t) {
  const L = [{ formation: '', players: [] }, { formation: '', players: [] }]; let grp = '', cnt = { st: 0, sub: 0 };
  for (const o of recs(t)) {
    const vals = Object.entries(o);
    const head = vals.find(([, v]) => /^(starting line-?ups?|substitutes?|coaches?|missing players)$/i.test(v));
    if (head) { grp = /start/i.test(head[1]) ? 'st' : /sub/i.test(head[1]) ? 'sub' : 'x'; cnt[grp] = (cnt[grp] || 0) + 1; continue; }
    const fm = vals.find(([, v]) => /^\d(-\d){1,4}$/.test(v)); if (fm && grp === 'st') { L[Math.min(cnt.st - 1, 1) < 0 ? 0 : Math.min(cnt.st - 1, 1)].formation = fm[1]; continue; }
    if (grp !== 'st' && grp !== 'sub') continue;
    const name = vals.filter(([k, v]) => /^L/.test(k) && /[A-Za-zÀ-ÿ]{2}/.test(v) && !/^\d+$/.test(v)).map(([, v]) => v).sort((a, b) => b.length - a.length)[0];
    const no = (vals.find(([k, v]) => /^L/.test(k) && /^\d{1,2}$/.test(v)) || [])[1] || '';
    const sideV = vals.find(([k, v]) => /^L/.test(k) && /^[12]$/.test(v));
    const side = sideV ? (sideV[1] === '2' ? 1 : 0) : Math.min(Math.max(cnt[grp] - 1, 0), 1);
    if (name) L[side].players.push({ starter: grp === 'st', no, name, pos: '', cap: false });
  }
  return L.map(x => x.players.length ? x : null);
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  const q = req.query || Object.fromEntries(new URL(req.url, 'http://x').searchParams);
  try {
    let m;
    try { m = await findMatch(q); } catch (e) { if (/^fs:/.test(q.id || '')) m = { AA: q.id.slice(3) }; else throw e; }
    const id = m.AA;
    if (q.probe) {
      const out = {};
      for (const k of ['df_lu_1_', 'df_li_1_', 'df_lc_1_', 'df_ld_1_', 'df_ln_1_', 'df_ls_1_', 'df_lp_1_', 'df_pl_1_', 'df_fo_1_', 'df_pr_1_', 'dc_1_', 'df_hh_1_', 'df_os_1_']) {
        try { const t = await feed(k + id); out[k] = t.length + ' | ' + t.slice(0, 350); } catch (e) { out[k] = 'x ' + e.message; }
      }
      res.status(200).json(out); return;
    }
    const [li, su, st] = await Promise.allSettled([lineupFeed(id), feed('df_sui_1_' + id), feed('df_st_1_' + id)]);
    if (q.debug) { res.status(200).json({ match: { AA: m.AA, AE: m.AE, AF: m.AF, AB: m.AB, AC: m.AC, lg: m.lg }, lineups: li.value ? { feed: li.value.p, raw: li.value.t.slice(0, 4000) } : String(li.reason), incidents: su.value ? su.value.slice(0, 1500) : String(su.reason) }); return; }
    const now = Date.now(), ko = (+m.AD || 0) * 1000, ab = String(m.AB || '');
    const state = ab === '3' ? 'post' : ab === '2' ? 'in' : ko && now < ko - 6e4 ? 'pre' : ab === '1' ? 'pre' : 'in';
    const el = Math.floor((now - ko) / 6e4);
    let clock = { code: 0, start: 0 }, minute = '';
    if (state === 'in' && ko) {
      if (String(m.AC) === '38' || (!m.AC && el >= 46 && el < 62)) { minute = 'Turun minum'; clock = { code: 31, start: 0 }; }
      else if (String(m.AC) === '12' || (!m.AC && el < 46)) clock = { code: 6, start: Math.floor(ko / 1000) };
      else clock = { code: 7, start: Math.floor(ko / 1000) + 3600 };
    }
    const sw = !!m.swap, sc = (a, b) => state === 'pre' ? ['', ''] : [m[a] == null ? '' : String(m[a]), m[b] == null ? '' : String(m[b])];
    const [s1, s2] = sc('AG', 'AH');
    const teams = [{ name: m.AE || q.home, score: s1, logo: img(m.OA) }, { name: m.AF || q.away, score: s2, logo: img(m.OB) }];
    let lus = li.status === 'fulfilled' ? lineups(li.value.t) : [null, null], evs = su.status === 'fulfilled' ? incidents(su.value) : [];
    if (sw) { teams.reverse(); lus = lus.slice().reverse(); evs.forEach(e => { e.side = 1 - e.side; }); }
    res.setHeader('Cache-Control', 's-maxage=5, stale-while-revalidate=10');
    res.status(200).json({ id: 'fs:' + id, source: 'flashscore', now, clock, state, minute, detail: state === 'post' ? 'FT' : '', teams, lineups: lus, confirmed: true, events: evs, stats: st.status === 'fulfilled' ? stats(st.value) : [] });
  } catch (e) { res.status(502).json({ error: 'Flashscore: ' + (e && e.message || 'gagal') }); }
};
