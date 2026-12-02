/* PSI labels: one page for two Bluetooth label printers.
   NIIMBOT B1: niimbluelib 0.49.1 (vendored, checked against the npm package).
   ORGBRO X3: YK/YZW frames over BLE (service ff00, write ff02, notify ff01), per the open-source
   reverse engineering in a-gians/Open-Orgbro and Nr44suessauer/ThermalPrinterX3. */
/* Stand-in for <dialog> windows on older iPads (Safari before 15.4, e.g. iOS 12 in Bluefy). */
if (!('showModal' in document.createElement('dialog'))) {
  const shade = () => { let x = document.getElementById('dlgShade'); if (!x) { x = document.createElement('div'); x.id = 'dlgShade'; document.body.appendChild(x); } return x; };
  const sync = () => { const any = document.querySelector('dialog[open]'); const x = shade(); x.hidden = !any; };
  document.querySelectorAll('dialog').forEach((d) => {
    Object.defineProperty(d, 'open', { get() { return d.hasAttribute('open'); }, set(v) { if (v) d.setAttribute('open', ''); else d.removeAttribute('open'); }, configurable: true });
    d.showModal = d.show = () => { d.setAttribute('open', ''); sync(); };
    d.close = () => { d.removeAttribute('open'); sync(); d.dispatchEvent(new Event('close')); };
  });
  sync();
}
let D = (window.DELEGATES || []).map((p, i) => ({ ...p, id: i }));
const $ = (s) => document.querySelector(s);
const IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const BROWSER = IOS ? 'the Bluefy app' : 'Google Chrome';
const ticked = new Set();
let current = D[0] || null, stopFlag = false;
let busy = '', busyText = '';                            // the print button whose job is running, and what it says
const logLines = [];
const log = (t) => { const el = $('#log'); logLines.push(t); if (logLines.length > 200) logLines.shift(); el.textContent = logLines.join('\n') + '\n'; el.scrollTop = el.scrollHeight; };
const hex = (u8) => [...u8].map((b) => b.toString(16).padStart(2, '0')).join('');

/* ================= the label: name, union, country (black only) ================= */
function fitFont(ctx, text, family, maxW, maxPx, minPx) {
  let s = maxPx; for (; s > minPx; s--) { ctx.font = `${s}px ${family}`; if (ctx.measureText(text).width <= maxW) break; }
  ctx.font = `${s}px ${family}`; return s;
}
function wrapLines(ctx, text, maxW, maxLines) {
  const words = text.split(/\s+/), lines = []; let line = '';
  for (const w of words) { const t = line ? line + ' ' + w : w; if (ctx.measureText(t).width <= maxW || !line) line = t; else { lines.push(line); line = w; } }
  if (line) lines.push(line);
  return lines.slice(0, maxLines);
}
/* The label copies the delegate card's name block (make_print.py), in card pixels (1 card px = 0.0748 mm on the
   printed card, 93.7 x 137.95 mm): text box 764 x 372; name 84 px ExtraBold, line 1.04, shrinking 3 px at a time to
   two lines, minimum 52; union 46 px SemiBold, line 1.14, bottom 78 px above the box foot, shrinking 2 px at a time
   until it is clear of the name (14 px) and at most two lines, minimum 30; country 50 px ExtraBold, letter-spacing 2,
   at the foot, in the event colour; PSI staff: title 36 px (down to 26) at the foot in the event colour, union 16 px
   above it; President and General Secretary: name, position 76 px ExtraBold in the event colour (14 px below),
   union 44 px SemiBold (16 px below), centred in the box. On the label the card's event colour prints grey. */
const CPX = 0.0748;
const CARD = { boxW: 764, boxH: 372 };
const GREY = '#ff0000';   // marker colour: the lines the card prints in the event colour
function finish(canvas, greyMode) {
  /* Thermal heads only make black dots, and neither printer can print grey levels (the B1's task in niimbluelib is
     black or black/red only; the X3 protocol is 1-bit). So: black text is cut out crisply at 50 %, with no pattern on
     its edges; the coloured lines are either an even checkerboard of dots ('grey') or solid black ('black'). */
  const ctx = canvas.getContext('2d'), im = ctx.getImageData(0, 0, canvas.width, canvas.height), d = im.data, w = canvas.width;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2], px = (i >> 2) % w, py = ((i >> 2) / w) | 0;
    const red = r - Math.max(g, b);            // coverage of the marker colour (0..255)
    const ink = 255 - Math.max(r, g, b);       // coverage of black (0..255)
    let on = false;
    if (ink >= 128) on = true;
    else if (red >= 128) on = greyMode === 'black' ? true : ((px + py) & 1) === 0;
    d[i] = d[i + 1] = d[i + 2] = on ? 0 : 255; d[i + 3] = 255;
  }
  ctx.putImageData(im, 0, 0);
}
function wrapAt(ctx, text, font, size, spacing, maxW) {
  ctx.font = `${size}px ${font}`; ctx.letterSpacing = `${spacing}px`;
  const r = wrapLines(ctx, text, maxW, 99); ctx.letterSpacing = '0px'; return r;
}
function textBlock(ctx, lines, font, size, lh, spacing, x, top, colour) {
  ctx.font = `${size}px ${font}`; ctx.letterSpacing = `${spacing}px`; ctx.fillStyle = colour;
  const m = ctx.measureText('Hg'), asc = m.fontBoundingBoxAscent, desc = m.fontBoundingBoxDescent, step = size * lh;
  lines.forEach((l, i) => ctx.fillText(l, x, top + i * step + (step - (asc + desc)) / 2 + asc));
  ctx.letterSpacing = '0px';
}
function cardLayout(ctx, p, c, bw, bh, staffBig = false) {
  // returns the card's text blocks at scale c (label dots per card px) inside a box bw x bh (dots), and whether they fit
  const out = [];
  let fs = 84 * c, nl = wrapAt(ctx, p.name, 'IX', fs, -0.5 * c, bw);
  while (nl.length > 2 && fs > 52 * c) { fs -= 3 * c; nl = wrapAt(ctx, p.name, 'IX', fs, -0.5 * c, bw); }
  const nameH = nl.length * fs * 1.04;
  if (p.lead) {
    // PSI General Secretary and President, as on their delegate cards (24.11.2026): the name; straight under it
    // the role on one line, nearly as large as the name, at one size on both people's labels; then the union
    // in small type where it is not PSI; no country line; the block centred in the box.
    const leads = D.filter((d) => d.lead), leadNames = leads.length ? leads.map((d) => d.name) : [p.name];
    let ln = 84 * c; ctx.font = `${ln}px IX`; ctx.letterSpacing = `${-0.5 * c}px`;
    while (Math.max(...leadNames.map((n) => ctx.measureText(n).width)) > bw && ln > 52 * c) { ln -= 2 * c; ctx.font = `${ln}px IX`; }
    ctx.letterSpacing = '0px';
    const ln1 = wrapAt(ctx, p.name, 'IX', ln, -0.5 * c, bw), lnH = ln1.length * ln * 1.04;
    const roles = [...new Set([...leads.map((d) => d.line3), p.line3].filter(Boolean))];
    let rs = 76 * c; ctx.font = `${rs}px IX`;
    while (Math.max(...roles.map((r) => ctx.measureText(r).width)) > bw && rs > 40 * c) { rs -= 1 * c; ctx.font = `${rs}px IX`; }
    const roleH = rs * 1.04, gap = 14 * c;
    const showUnion = p.org && p.org !== 'Public Services International';
    const ul = showUnion ? wrapAt(ctx, p.org, 'IS', 44 * c, 0, bw).slice(0, 2) : [], unH = ul.length * 44 * c * 1.14;
    const total = lnH + gap + roleH + (showUnion ? 16 * c + unH : 0);
    let t = Math.max(0, (bh - total) / 2);
    out.push(['n', ln1, 'IX', ln, 1.04, -0.5 * c, t, '#000']); t += lnH + gap;
    out.push(['p', [p.line3], 'IX', rs, 1.04, 0, t, GREY]); t += roleH + 16 * c;
    if (showUnion) out.push(['u', ul, 'IS', 44 * c, 1.14, 0, t, '#000']);
    return { ok: total <= bh, out };
  }
  out.push(['n', nl, 'IX', fs, 1.04, -0.5 * c, 0, '#000']);
  const isPSI = p.org === 'Public Services International';
  let orgBottom = 78 * c;
  if (p.line3) {
    if (isPSI) {
      let ft = (staffBig ? 48 : 36) * c, tl = wrapAt(ctx, p.line3, 'IS', ft, 0, bw);   // X3: PSI staff titles larger
      while (tl.length > 2 && ft > 26 * c) { ft -= 2 * c; tl = wrapAt(ctx, p.line3, 'IS', ft, 0, bw); }
      const th = tl.length * ft * 1.15; out.push(['t', tl, 'IS', ft, 1.15, 0, bh - th, GREY]); orgBottom = th + 16 * c;
    } else {
      const ch = 50 * c * 1.21; out.push(['c', wrapAt(ctx, p.line3, 'IX', 50 * c, 2 * c, bw).slice(0, 1), 'IX', 50 * c, 1.21, 2 * c, bh - ch, GREY]);
    }
  }
  const of = isPSI ? 'IX' : 'IS';   // PSI staff: Public Services International in bold
  let os = (isPSI && staffBig ? 52 : 46) * c, ol = wrapAt(ctx, p.org, of, os, 0, bw);
  const orgTop = () => bh - orgBottom - ol.length * os * 1.14;
  while ((orgTop() < nameH + 14 * c || ol.length > 2) && os > 30 * c) { os -= 2 * c; ol = wrapAt(ctx, p.org, of, os, 0, bw); }
  out.push(['o', ol, of, os, 1.14, 0, orgTop(), '#000']);
  return { ok: orgTop() >= nameH + 6 * c && ol.length <= 3 && nl.length <= 2, out };
}
function drawLabel(p, canvas = $('#label')) {
  const g = printer().geometry(); const W = g.w, H = g.h, k = g.dpmm;
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
  if (g.cutBox) { ctx.strokeStyle = '#000'; ctx.lineWidth = g.cutBox; ctx.strokeRect(g.cutBox / 2, g.cutBox / 2, W - g.cutBox, H - g.cutBox); }
  if (!p) { finish(canvas, printer().greyMode()); return canvas; }
  const px = Math.round(g.padX * k), py = Math.round(g.padY * k);
  const c0 = k * CPX;                                   // true size: label dots per card pixel
  const bwMax = W - 2 * px, bh = H - 2 * py;
  // keep the card's own size and line breaks where the label allows; otherwise scale the whole block down evenly
  let c = c0, lay = null;
  for (let i = 0; i < 40; i++) {
    const bw = Math.min(bwMax, CARD.boxW * c);
    lay = cardLayout(ctx, p, c, bw, bh, !!g.staffBig);
    if (lay.ok) break;
    c *= 0.97;
  }
  for (const [, lines, font, size, lh, sp, top, colour] of lay.out) textBlock(ctx, lines, font, size, lh, sp, px, py + top, colour);
  finish(canvas, printer().greyMode());
  return canvas;
}

function drawCustom(canvas = $('#label')) {
  // your own text at the same label size: first line large and bold (optional), the rest regular; shrinks to fit
  const g = printer().geometry(); const W = g.w, H = g.h, k = g.dpmm, M = Math.round(2 * k);
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H); ctx.fillStyle = '#000';
  if (g.cutBox) { ctx.strokeStyle = '#000'; ctx.lineWidth = g.cutBox; ctx.strokeRect(g.cutBox / 2, g.cutBox / 2, W - g.cutBox, H - g.cutBox); }
  const lines = $('#customText').value.split('\n').map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return canvas;
  const bold = $('#customBold').checked, centre = $('#customAlign').value === 'center', M2 = Math.round((g.padX || 2) * k), inner = W - 2 * M2;
  const scale = Number($('#customScale').value) / 100;   // 100 % = the card's name size (6.3 mm) and 4.1 mm for other lines
  let big = Math.round(6.3 * k * scale), small = Math.round(4.1 * k * scale);
  const fam = (i) => (i === 0 && bold ? 'IX' : 'IS'), size = (i) => (i === 0 && bold ? big : small);
  // shrink both line sizes together, keeping their ratio, until every line fits the width and the block fits the height
  for (let guard = 0; guard < 200; guard++) {
    let h = 0, tooWide = false;
    lines.forEach((l, i) => { ctx.font = `${size(i)}px ${fam(i)}`; if (ctx.measureText(l).width > inner) tooWide = true; h += size(i) * 1.18; });
    if (!tooWide && h <= H - 2 * M) break;
    big = Math.max(6, big * 0.97); small = Math.max(6, small * 0.97);
    if (big <= 6 && small <= 6) break;
  }
  let total = lines.reduce((a, l, i) => a + size(i) * 1.18, 0), y = Math.max(M, (H - total) / 2);
  lines.forEach((l, i) => {
    ctx.font = `${size(i)}px ${fam(i)}`; y += size(i);
    const w = ctx.measureText(l).width; ctx.fillText(l, centre ? (W - w) / 2 : M2, y); y += size(i) * 0.18;
  });
  finish(canvas, 'black');
  return canvas;
}
const isCustom = () => $('#mode').value === 'custom';
const isBespoke = () => $('#mode').value === 'bespoke';
function bespokePerson() {
  // a delegate typed in by staff: the same layout, sizes, blacks and greys as a delegate label
  return { name: $('#bName').value.trim(), org: $('#bUnion').value.trim(), line3: $('#bCountry').value.trim().toUpperCase(), lead: false };
}
// the line above the print buttons on touch screens: what will print, and on which printer
function showNow() {
  const what = isCustom() ? 'Your own text' : isBespoke() ? (bespokePerson().name || 'New delegate') : current ? current.name : 'Nobody chosen';
  $('#now').textContent = `${what} · ${printer().name}`;
}
const drawCurrent = (canvas) => (showNow(), isCustom() ? drawCustom(canvas) : isBespoke() ? drawLabel(bespokePerson(), canvas) : drawLabel(current, canvas));

/* Chrome's printer list: show only the label printers. If the printer is missing (it advertises under
   another name), offer the full list of Bluetooth devices instead. */
let showAllNext = false;
async function chooser(filters, optionalServices) {
  if (showAllNext) { showAllNext = false; return navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices }); }
  try { return await navigator.bluetooth.requestDevice({ filters, optionalServices }); }
  catch (e) {
    if (!e || e.name !== 'NotFoundError') throw e;
    if (!confirm('Printer not in the list?\n\nPress OK to see every Bluetooth device nearby instead.')) throw e;
    try { return await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices }); }
    catch (e2) { if (e2 && e2.name === 'SecurityError') { showAllNext = true; alert('Press Connect again to see every Bluetooth device.'); throw new DOMException('User cancelled', 'NotFoundError'); } throw e2; }
  }
}

/* ================= NIIMBOT B1 ================= */
const B1 = {
  name: 'NIIMBOT B1', client: null,
  howto: 'Switch the B1 on, press Connect and pick the printer from the list.',
  geometry() { const [w, h] = $('#size').value.split('x').map(Number); return { w: w * 8, h: h * 8, dpmm: 8, padX: 2, padY: 2, cutBox: 0 }; },
  dev: null, SERVICE: 'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  connected() { return !!this.client && this.client.isConnected(); },
  greyMode() { return $('#b1grey').value; },
  async pick(fresh) {
    // the printer chosen once from the browser's list is kept for as long as the page stays open
    if (this.dev && !fresh) return this.dev;
    if (!fresh) { const k = await knownDevices(/^B1/i); if (k) return (this.dev = k); }
    this.dev = await chooser([{ namePrefix: 'B1' }, { services: [this.SERVICE] }], [this.SERVICE]);
    return this.dev;
  },
  async open() {
    if (!this.client) {
      this.client = window.niimbluelib.instantiateClient('bluetooth');
      this.client.on('connect', () => { const t = this.client.getPrintTaskType(); log('Connected to ' + (this.dev.name || 'B1') + (t ? `, print task ${t}` : '')); setConnected(); });
      this.client.on('disconnect', () => { log(this.name + ': connection dropped'); Link.dropped(this); });
      this.client.on('printprogress', (e) => log(`  page ${e.page}/${e.pagesTotal}: print ${e.pagePrintProgress}%, feed ${e.pageFeedProgress}%`));
    }
    await this.client.connect({ authorizedDevice: this.dev });
  },
  disconnect() { if (this.client) this.client.disconnect(); },
  async print(canvas, copies) {
    const NB = window.niimbluelib, pageColor = NB.PageColorType ? NB.PageColorType.SingleColor : 0;
    const encoded = NB.ImageEncoder.encodeCanvas(canvas, pageColor, $('#dir').value);
    const task = this.client.protocol.newPrintTask(this.client.getPrintTaskType() || 'B1',
      { totalPages: copies, statusPollIntervalMs: 100, statusTimeoutMs: 8000, pageColor, density: Number($('#b1density').value) });
    try { await task.printInit(); await task.printPage(encoded, copies); await task.waitForPageFinished(); await task.waitForFinished(); }
    finally { await task.printEnd(); }
  },
};

/* ================= ORGBRO X3 ================= */
const X3 = {
  name: 'ORGBRO X3', dev: null, wr: null, seq: 0, lastReply: null,
  DOTS: 864, BPR: 108, ROWS: 4, DPMM: 300 / 25.4, CHUNK: 180, SPEED: 0x78,
  howto: 'Close the Snap & Tag app first, switch the X3 on, press Connect and pick “X3” from the list. Print the calibration ruler once to set the left margin and print width for your 80 mm roll.',
  geometry() { return { w: Math.round(Number($('#width').value) * this.DPMM), h: Math.round(Number($('#height').value) * this.DPMM), dpmm: this.DPMM, padX: 4, padY: 3.5, staffBig: true, cutBox: $('#cutbox').checked ? 2 : 0 }; },   // 2-dot (0.17 mm) cutting line, text kept 4 mm / 3.5 mm inside it
  connected() { return !!this.wr && !!this.dev && this.dev.gatt.connected; },
  greyMode() { return $('#x3grey').value; },
  frame(cmd, payload = new Uint8Array(0)) {
    this.seq = (this.seq + 1) & 0x3f;
    const f = new Uint8Array(10 + payload.length);
    f.set([0x64, cmd, this.seq, payload.length & 0xff, payload.length >> 8], 0); f.set(payload, 5); f.set([0, 0, 0, 0, 0x9b], 5 + payload.length);
    return f;
  },
  rasterFrames(canvas, leftDots) {
    const w = canvas.width, h0 = canvas.height, h = Math.ceil(h0 / this.ROWS) * this.ROWS;
    const px = canvas.getContext('2d').getImageData(0, 0, w, h0).data, bits = new Uint8Array(this.BPR * h);
    for (let y = 0; y < h0; y++) for (let x = 0; x < w; x++) {
      const X = x + leftDots; if (X < 0 || X >= this.DOTS) continue;
      const i = (y * w + x) * 4, lum = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
      if (lum < 128 && px[i + 3] > 127) bits[y * this.BPR + (X >> 3)] |= 0x80 >> (X & 7);
    }
    const out = []; for (let o = 0; o < bits.length; o += this.BPR * this.ROWS) out.push(this.frame(0x00, bits.subarray(o, o + this.BPR * this.ROWS)));
    return out;
  },
  jobBytes(canvas, leftDots, copies) {
    const parts = [this.frame(0x0a, Uint8Array.of(this.SPEED)), this.frame(0x09, Uint8Array.of(Number($('#x3density').value)))];
    const feed = Math.round(Number($('#x3gap').value || 15) * this.DPMM);   // gap after every label, for tearing: 15 mm standard, 20 mm more room
    for (let c = 0; c < copies; c++) { parts.push(...this.rasterFrames(canvas, leftDots)); parts.push(this.frame(0x02, Uint8Array.of(feed & 0xff, feed >> 8))); }
    const all = new Uint8Array(parts.reduce((a, b) => a + b.length, 0)); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
    return all;
  },
  async send(bytes) {
    for (let o = 0; o < bytes.length; o += this.CHUNK) {
      const part = bytes.subarray(o, o + this.CHUNK);
      if (this.wr.writeValueWithResponse) await this.wr.writeValueWithResponse(part); else await this.wr.writeValue(part);
    }
  },
  async pick(fresh) {
    if (this.dev && !fresh) return this.dev;
    const k = fresh ? null : await knownDevices(/^X3/i);
    const dev = k || await chooser([{ namePrefix: 'X3' }, { namePrefix: 'ORGBRO' }, { services: [0xff00] }], [0xff00]);
    if (dev !== this.dev) dev.addEventListener('gattserverdisconnected', () => { if (dev !== this.dev) return; this.wr = null; log(this.name + ': connection dropped'); Link.dropped(this); });
    return (this.dev = dev);
  },
  async open() {
    const svc = await (await this.dev.gatt.connect()).getPrimaryService(0xff00);
    this.wr = await svc.getCharacteristic(0xff02);
    const nt = await svc.getCharacteristic(0xff01);
    nt.addEventListener('characteristicvaluechanged', (e) => { this.lastReply = new Uint8Array(e.target.value.buffer); log('<< ' + hex(this.lastReply)); });
    await nt.startNotifications();
    this.seq = 0;
    await this.send(this.frame(0x80, Uint8Array.of(0x01)));   // token / init
    await this.send(this.frame(0x11));                         // firmware query
    log('Connected to ' + (this.dev.name || 'X3')); setConnected();
  },
  disconnect() { if (this.dev && this.dev.gatt.connected) this.dev.gatt.disconnect(); this.wr = null; },
  async print(canvas, copies, leftDots = Math.round(Number($('#left').value) * this.DPMM)) {
    const bytes = this.jobBytes(canvas, leftDots, copies);
    log(`Sending ${bytes.length} bytes`); await this.send(bytes);
    this.lastReply = null; await this.send(this.frame(0x10));      // status query behind the job
    const t0 = Date.now(), wait = Math.max(4000, bytes.length / 4);
    while (!this.lastReply && Date.now() - t0 < wait) await new Promise((r) => setTimeout(r, 100));
    log(this.lastReply ? 'Printer confirmed the job' : 'No reply from the printer (it may still be printing)');
  },
  rulerCanvas() {
    // full head width: a tick every mm, longer every 5 mm, numbered every 10 mm from the head's left edge
    const c = document.createElement('canvas'); c.width = this.DOTS; c.height = Math.round(14 * this.DPMM);
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.fillStyle = '#000';
    x.font = `${Math.round(3.2 * this.DPMM)}px IX`;
    for (let mm = 0; mm * this.DPMM < this.DOTS; mm++) {
      const px = Math.round(mm * this.DPMM), len = mm % 10 === 0 ? 7 : mm % 5 === 0 ? 5 : 3;
      x.fillRect(px, 0, 2, Math.round(len * this.DPMM));
      if (mm % 10 === 0) x.fillText(String(mm), px + 4, Math.round(11 * this.DPMM));
    }
    return c;
  },
};

const PRINTERS = { b1: B1, x3: X3 };
const printer = () => PRINTERS[$('#printer').value];

/* ================= staying connected =================
   Browsers make you pick a Bluetooth printer from their list each time the page is opened.
   After that, the page keeps hold of the printer it was given and reconnects to it on its own
   when the link drops (printer gone idle, phone screen locked, app switched), and again just
   before each print. No list appears for any of that. */
async function knownDevices(re) {
  try { if (navigator.bluetooth.getDevices) return (await navigator.bluetooth.getDevices()).find((d) => re.test(d.name || '')) || null; } catch (e) { /* not supported */ }
  return null;
}
const Link = {
  off: new Set(), lost: new Set(), timers: new Map(), opening: new Map(), WAITS: [1000, 2000, 4000, 8000, 15000],
  open(pr) {
    if (!this.opening.has(pr)) {
      Idle.released.delete(pr);
      this.opening.set(pr, pr.open().then(() => { this.lost.delete(pr); Idle.touch(pr); }, (e) => { if (this.gone(e)) this.lost.add(pr); throw e; }).finally(() => { this.opening.delete(pr); setConnected(); }));
      setConnected();
    }
    return this.opening.get(pr);
  },
  // Chrome forgets a printer it has not heard from for about 3 minutes. Trying the old link again can never
  // work then: only the browser's list searches for the printer, and it opens only just after a tap or click.
  gone: (e) => /no longer in range/i.test(String(e)),
  async find(pr) {
    try { await pr.pick(true); }
    catch (e) {
      if (e && e.name === 'SecurityError') throw new Error(`The browser has lost the ${pr.name}. Switch it on, press Connect and choose it from the list.`);
      throw e;
    }
    await this.open(pr);
  },
  async connect(pr) {
    if (this.lost.has(pr)) return this.find(pr);
    try { await this.open(pr); } catch (e) { if (!this.gone(e)) throw e; await this.find(pr); }
  },
  async ensure(pr) {
    Idle.touch(pr);
    if (pr.connected()) return;
    if (!pr.dev) throw new Error('Press Connect and choose the printer first.');
    log(`Reconnecting to ${pr.name}…`);
    try { await this.connect(pr); }
    catch (e) { if (this.lost.has(pr)) throw e; await new Promise((r) => setTimeout(r, 1500)); await this.open(pr); }   // one more go: the first link after sleep often fails
    log(`${pr.name}: back online`);
  },
  dropped(pr) {
    setConnected();
    if (this.off.has(pr) || !pr.dev || Idle.released.has(pr)) return;
    this.retry(pr, 0);
  },
  retry(pr, n) {
    clearTimeout(this.timers.get(pr));
    if (document.hidden) return;                        // tried again when the page is back in view
    this.timers.set(pr, setTimeout(async () => {
      if (pr.connected() || this.off.has(pr) || document.hidden) return;
      try { await this.open(pr); log(`${pr.name}: reconnected`); }
      catch (e) {
        if (n + 1 < this.WAITS.length) this.retry(pr, n + 1);
        else log(`${pr.name} is out of reach. It will try again when you print, or press Connect.`);
      }
    }, this.WAITS[n]));
  },
  state(pr) {
    if (pr.connected()) return 'connected';
    if (this.opening.has(pr)) return 'reconnecting…';
    if (pr.dev && this.lost.has(pr) && !this.off.has(pr)) return 'switch it on, then press Connect';
    if (pr.dev && Idle.released.has(pr)) return 'let go after 10 idle minutes, reconnects when you print';
    if (pr.dev && !this.off.has(pr)) return 'reconnects when you print';
    return 'not connected';
  },
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  for (const pr of Object.values(PRINTERS)) if (pr.dev && !pr.connected() && !Link.off.has(pr)) Link.retry(pr, 0);
});

/* ================= list ================= */
function filtered() {
  const q = $('#q').value.trim().toLowerCase(), ev = $('#fEvent').value, k = $('#fKind').value;
  return D.filter((p) => (!ev || p.event === ev) && (!k || p.kind === k) && (!q || `${p.name} ${p.org} ${p.line3}`.toLowerCase().includes(q)));
}
function renderList() {
  $('#list').innerHTML = '';
  for (const p of filtered()) {
    const r = document.createElement('div');
    r.dataset.id = p.id;
    r.className = 'row' + (current && current.id === p.id ? ' sel' : '');
    r.innerHTML = `<input type="checkbox" ${ticked.has(p.id) ? 'checked' : ''}><div><div class="nm"></div><div class="sub"></div></div><span class="tag ${p.event}">${p.event}</span>`;
    r.querySelector('.nm').textContent = p.name;
    r.querySelector('.sub').textContent = [p.org, p.line3].filter(Boolean).join(' · ');
    const tsx = Track.state(p); if (tsx) { const m = document.createElement('span'); m.className = 'st'; m.textContent = tsx === 'done' ? '✓ on badge' : 'printed, not on badge'; r.querySelector('.nm').appendChild(m); }
    const cb = r.querySelector('input');
    cb.onclick = (e) => { e.stopPropagation(); cb.checked ? ticked.add(p.id) : ticked.delete(p.id); updateCount(); };
    r.onclick = () => { current = p; markRows(); if (isCustom() || isBespoke()) { $('#mode').value = 'delegate'; $('#customBox').hidden = true; $('#bespokeBox').hidden = true; } drawCurrent(); };
    $('#list').appendChild(r);
  }
  updateCount();
}
function markRows() {
  for (const r of $('#list').children) {
    const id = Number(r.dataset.id); r.classList.toggle('sel', !!current && current.id === id);
    r.querySelector('input').checked = ticked.has(id);
  }
  updateCount();
}
function updateCount() {
  $('#count').textContent = `${filtered().length} shown · ${ticked.size} ticked`;
  const pr = printer(), on = pr.connected() || (!!pr.dev && !Link.off.has(pr));
  $('#printTicked').disabled = !!busy || !on || ticked.size === 0 || isCustom() || isBespoke();
}

/* ================= controls ================= */
function showPrinter() {
  const k = $('#printer').value;
  document.querySelectorAll('.b1').forEach((el) => { el.hidden = k !== 'b1'; });
  document.querySelectorAll('.x3').forEach((el) => { el.hidden = k !== 'x3'; });
  $('#howto').textContent = `Uses Bluetooth in ${BROWSER}. ` + printer().howto;
  setConnected();
  drawCurrent();
}
const done = new Map();
function say(sel, text, working) {
  const b = $(sel); if (!b.dataset.text) b.dataset.text = b.textContent;
  const t = text || b.dataset.text; if (b.textContent !== t) b.textContent = t;
  b.classList.toggle('working', !!working); b.setAttribute('aria-busy', String(!!working));
}
function flash(sel, text) { done.set(sel, text); setConnected(); setTimeout(() => { done.delete(sel); setConnected(); }, 2000); }
function setConnected() {
  // the status line always shows both printers; the buttons follow the printer chosen in the box
  $('#status').textContent = Object.values(PRINTERS).map((pr) => `${pr.name}: ${Link.state(pr)}`).join(' · ');
  const pr = printer(), on = pr.connected() || (!!pr.dev && !Link.off.has(pr)), opening = Link.opening.has(pr);
  $('#connect').disabled = !!busy || pr.connected() || opening; $('#disconnect').disabled = !!busy || !on;
  say('#connect', opening ? 'Connecting…' : pr.connected() ? 'Connected' : '', opening);
  $('#change').hidden = !pr.dev; $('#change').disabled = !!busy || opening;
  $('#printer').disabled = !!busy; document.querySelectorAll('.ptile').forEach((t) => { t.disabled = !!busy; });
  $('#printOne').disabled = !!busy || !on; $('#calib').disabled = !!busy || !on;
  for (const s of ['#printOne', '#printTicked', '#calib']) say(s, busy === s ? (opening ? 'Connecting…' : busyText || 'Printing…') : done.get(s), busy === s);
  $('#stop').disabled = busy !== '#printTicked' || stopFlag; say('#stop', busy === '#printTicked' && stopFlag ? 'Stopping…' : '');
  updateCount();
}
function lockUI(button, text) { busy = button || ''; busyText = text || ''; setConnected(); }   // no button: the job is over
$('#printer').onchange = () => { showPrinter(); showPick(); };   // both printers can stay connected at once
$('#connect').onclick = async () => {
  if (!navigator.bluetooth) { alert('Bluetooth is not available in this browser. Open this page in ' + BROWSER + '.'); return; }
  const pr = printer(); Link.off.delete(pr);
  try { if (!pr.dev) await pr.pick(false); await Link.connect(pr); } catch (e) { log('Connect failed: ' + e); if (!/cancel/i.test(String(e))) alert(e); }
  setConnected();
};
$('#change').onclick = async () => {
  if (!navigator.bluetooth) return;
  const pr = printer(); Link.off.add(pr); clearTimeout(Link.timers.get(pr));
  try { pr.disconnect(); await pr.pick(true); Link.off.delete(pr); await Link.open(pr); } catch (e) { log('Connect failed: ' + e); if (!/cancel/i.test(String(e))) alert(e); }
  setConnected();
};
$('#disconnect').onclick = () => { const pr = printer(); Link.off.add(pr); clearTimeout(Link.timers.get(pr)); pr.disconnect(); setConnected(); };
const copies = () => Math.max(1, Number($('#qty').value) || 1);
$('#printOne').onclick = async () => {
  if (!current && !isCustom() && !isBespoke()) return;
  if (isBespoke() && !bespokePerson().name) { alert('Type a name first.'); return; }
  if (busy) return;
  lockUI('#printOne'); let sent = false;
  try { log(isCustom() ? `Printing your text on ${printer().name}` : isBespoke() ? `Printing ${bespokePerson().name} on ${printer().name}` : `Printing ${current.name} on ${printer().name}`); await Link.ensure(printer()); await printer().print(drawCurrent(), copies()); log('Done'); sent = true; if (!isCustom() && !isBespoke() && current) askApplied([current]); }
  catch (e) { log('Print failed: ' + e); alert(e); }
  lockUI(); if (sent) flash('#printOne', 'Sent to printer');
};
$('#printTicked').onclick = async () => {
  if (busy) return;
  const list = D.filter((p) => ticked.has(p.id));
  if (!list.length || !confirm(`Print ${list.length} label(s) on the ${printer().name}, ${copies()} copy each?`)) return;
  stopFlag = false; lockUI('#printTicked'); const off = document.createElement('canvas'); const printedNow = [];
  for (let i = 0; i < list.length; i++) {
    if (stopFlag) { log('Stopped'); break; }
    const p = list[i]; current = p; drawLabel(p); showNow(); markRows(); lockUI('#printTicked', `Printing ${i + 1} of ${list.length}…`); log(`(${i + 1}/${list.length}) ${p.name}`);
    try { await Link.ensure(printer()); await printer().print(drawLabel(p, off), copies()); printedNow.push(p); }
    catch (e) { log('Print failed: ' + e); if (!confirm(`Printing ${p.name} failed:\n${e}\n\nCarry on with the rest?`)) break; }
  }
  log('Batch finished'); lockUI(); if (printedNow.length) askApplied(printedNow);
};
$('#stop').onclick = () => { stopFlag = true; setConnected(); log('Stopping after this label'); };
$('#calib').onclick = async () => {
  if (busy) return;
  lockUI('#calib');
  try { log('Printing calibration ruler (0 = left edge of the print head)'); await Link.ensure(X3); await X3.print(X3.rulerCanvas(), 1, 0); }
  catch (e) { log('Print failed: ' + e); alert(e); }
  lockUI();
};
for (const id of ['#q', '#fEvent', '#fKind']) $(id).addEventListener('input', renderList);
for (const id of ['#size', '#height', '#width', '#b1grey', '#x3grey', '#customText', '#customBold', '#customAlign', '#customScale', '#cutbox']) $(id).addEventListener('input', () => drawCurrent());
$('#customScale').addEventListener('input', () => { $('#customScaleOut').textContent = $('#customScale').value + ' %'; });
$('#mode').addEventListener('input', () => { $('#customBox').hidden = !isCustom(); $('#bespokeBox').hidden = !isBespoke(); drawCurrent(); updateCount(); });
for (const id of ['#bName', '#bUnion', '#bCountry']) $(id).addEventListener('input', () => drawCurrent());
$('#selAll').onclick = () => { filtered().forEach((p) => ticked.add(p.id)); markRows(); };
$('#selNone').onclick = () => { ticked.clear(); markRows(); };
Promise.all(['24px IX', '24px IS', '24px IM'].map((f) => document.fonts.load(f))).then(() => document.fonts.ready).then(() => {
  renderList(); showPrinter(); window.labelsReady = true;
});
window.__labels = { B1, X3, Link, drawLabel, drawCustom };   // for offline checks

/* ================= the locked delegate list =================
   The list ships encrypted (AES-256-GCM, key from the PIN by PBKDF2-SHA256, 600 000 rounds).
   Once opened, the PIN is kept on this device only, so the list opens by itself next time. */
const b64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
async function openList(pass) {
  const L = window.DELEGATES_LOCKED;
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b64(L.salt), iterations: L.iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(L.iv) }, key, b64(L.data));
  return JSON.parse(new TextDecoder().decode(plain));
}
function showList(list) {
  D = list.map((p, i) => ({ ...p, id: i })); current = null; ticked.clear();
  $('#lockBox').hidden = true; $('#listBox').hidden = false;
  renderList(); drawCurrent();
}
async function tryUnlock(pass, quiet) {
  if (!pass) return false;
  $('#lockMsg').textContent = quiet ? '' : 'Opening…';
  try { showList(await openList(pass)); try { localStorage.setItem('psiLabelsPass', pass); } catch (e) {} return true; }
  catch (e) { if (!quiet) $('#lockMsg').textContent = 'That PIN did not open the list.'; return false; }
}
if (window.DELEGATES_LOCKED && window.crypto && crypto.subtle) {
  $('#unlock').onclick = () => tryUnlock($('#pass').value.trim());
  $('#pass').addEventListener('keydown', (e) => { if (e.key === 'Enter') tryUnlock($('#pass').value.trim()); });
  $('#pass').addEventListener('input', () => { const v = $('#pass').value.replace(/\D/g, '').slice(0, 4); $('#pass').value = v; if (v.length === 4) tryUnlock(v); });
  $('#lock').onclick = () => { try { localStorage.removeItem('psiLabelsPass'); } catch (e) {} D = []; current = null; ticked.clear(); renderList();
    $('#listBox').hidden = true; $('#lockBox').hidden = false; $('#pass').value = ''; $('#lockMsg').textContent = '';
    if ($('#mode').value === 'delegate') { $('#mode').value = 'custom'; $('#customBox').hidden = false; } drawCurrent(); };
  let saved = null; try { saved = localStorage.getItem('psiLabelsPass'); } catch (e) {}
  if (saved) tryUnlock(saved, true);
} else if (D.length) { $('#lockBox').hidden = true; $('#listBox').hidden = false; }
else { $('#lockMsg').textContent = 'The list cannot be opened in this browser.'; }

/* ================= badge tracker =================
   Three lists per person: printing required, label printed but not yet on the badge, complete.
   Kept in this browser on this device. */
const KINDS = {
  titular: ['#A80600', '#fff', 'TITULAR'], substitute: ['#1B1B1B', '#fff', 'SUBSTITUTE'], observer: ['#E1DDD3', '#1B1B1B', 'OBSERVER'],
  staff: ['#F2CB12', '#1B1B1B', 'STAFF'], health: ['#1F6F5C', '#fff', 'HEALTH AND CARE'] };
const VARIANT_WORD = { gensec: 'GENERAL SECRETARY', president: 'PRESIDENT', '1st': '1ST SUBSTITUTE', exofficio: 'EX OFFICIO' };
const MEETING = { EB: ['EB-168', '#D00800'], WOC: ['WOC 2026', '#52457F'], STAFF: ['EB-168 + WOC', '#D00800'], HEALTH: ['3 Dec', '#1F6F5C'] };
function chips(p) {
  const k = KINDS[p.kind] || ['#777', '#fff', String(p.kind || '').toUpperCase()], word = VARIANT_WORD[p.variant] || k[2], m = MEETING[p.event];
  const wrap = document.createElement('span');
  const c = document.createElement('span'); c.className = 'chip'; c.style.background = k[0]; c.style.color = k[1]; c.textContent = word; wrap.appendChild(c);
  if (m && p.event !== 'HEALTH') { const e = document.createElement('span'); e.className = 'mt'; e.style.background = m[1]; e.textContent = m[0]; wrap.appendChild(e); }
  return wrap;
}
const badgeWord = (p) => (VARIANT_WORD[p.variant] || (KINDS[p.kind] || [, , p.kind])[2]).toLowerCase();
const country = (p) => p.country || (p.org === 'Public Services International' ? '' : p.line3) || '';
const Track = {
  KEY: 'psiLabelsTrack', data: {},
  key: (p) => `${p.event}|${p.kind}|${p.name}`,
  load() { try { this.data = JSON.parse(localStorage.getItem(this.KEY) || '{}'); } catch (e) { this.data = {}; } },
  save() { try { localStorage.setItem(this.KEY, JSON.stringify(this.data)); } catch (e) {} },
  state(p) { return (this.data[this.key(p)] || {}).s || ''; },
  set(p, s) { if (s) this.data[this.key(p)] = { s, t: Date.now() }; else delete this.data[this.key(p)]; this.save(); },
};
Track.load();
function personBlock(p) {
  const d = document.createElement('div'); d.className = 'who';
  d.appendChild(chips(p));
  const n = document.createElement('div'); n.className = 'nm'; n.textContent = p.name; d.appendChild(n);
  const s = document.createElement('div'); s.className = 'sub'; s.textContent = [p.org, country(p) || (p.org === 'Public Services International' ? p.line3 : '')].filter(Boolean).join(' · '); d.appendChild(s);
  return d;
}
const reminders = new Map();
let pendingAsk = [];
function askApplied(list) {
  pendingAsk = list.slice(); const dlg = $('#confirmDlg');
  $('#cTitle').textContent = list.length === 1
    ? `Has this label gone on ${list[0].name}'s ${badgeWord(list[0])} badge?`
    : `Have these ${list.length} labels gone on their badges?`;
  $('#cWho').innerHTML = ''; list.forEach((p) => $('#cWho').appendChild(personBlock(p)));
  $('#cYes').textContent = list.length === 1 ? 'Yes, it is on the badge' : 'Yes, all on their badges';
  if (!dlg.open) dlg.showModal();
}
function closeAsk(state, later) {
  for (const p of pendingAsk) {
    Track.set(p, state); clearTimeout(reminders.get(Track.key(p)));
    if (later) reminders.set(Track.key(p), setTimeout(() => { if (Track.state(p) === 'printed' && !$('#confirmDlg').open) askApplied([p]); }, 10 * 60 * 1000));
  }
  pendingAsk = []; $('#confirmDlg').close(); renderList(); renderTracker();
}
$('#cYes').onclick = () => closeAsk('done', false);
$('#cNot').onclick = () => closeAsk('printed', false);
$('#cLater').onclick = () => closeAsk('printed', true);
$('#confirmDlg').addEventListener('cancel', (e) => { e.preventDefault(); closeAsk('printed', false); });
function trackerRow(p, which) {
  const r = document.createElement('div'); r.className = 'trow';
  const left = document.createElement('div'); left.appendChild(chips(p));
  const n = document.createElement('div'); n.className = 'nm'; n.textContent = p.name; left.appendChild(n);
  const s = document.createElement('div'); s.className = 'sub'; s.textContent = [p.org, country(p) || (p.org === 'Public Services International' ? p.line3 : '')].filter(Boolean).join(' · '); left.appendChild(s);
  r.appendChild(left);
  const b = document.createElement('button');
  if (which === 'need') { b.textContent = 'Show label'; b.onclick = () => { $('#tracker').close(); current = p; $('#mode').value = 'delegate'; $('#customBox').hidden = true; $('#bespokeBox').hidden = true; renderList(); drawCurrent(); }; }
  else if (which === 'printed') { b.className = 'primary'; b.textContent = 'Label applied'; b.onclick = () => { Track.set(p, 'done'); clearTimeout(reminders.get(Track.key(p))); renderTracker(); renderList(); }; }
  else { b.textContent = 'Undo'; b.onclick = () => { Track.set(p, 'printed'); renderTracker(); renderList(); }; }
  r.appendChild(b); return r;
}
function renderTracker() {
  const ev = $('#tEvent').value, q = $('#tq').value.trim().toLowerCase();
  const list = D.filter((p) => (!ev || p.event === ev) && (!q || `${p.name} ${p.org} ${p.line3} ${p.country || ''}`.toLowerCase().includes(q)));
  const groups = { need: [], printed: [], done: [] };
  for (const p of list) { const s = Track.state(p); groups[s === 'done' ? 'done' : s === 'printed' ? 'printed' : 'need'].push(p); }
  const fill = (id, title, ps, which, empty) => {
    $(`#${id} summary`).textContent = `${title} (${ps.length})`;
    const box = $(`#${id} .tl`); box.innerHTML = '';
    if (!ps.length) { const e = document.createElement('div'); e.className = 'empty'; e.textContent = empty; box.appendChild(e); }
    ps.forEach((p) => box.appendChild(trackerRow(p, which)));
  };
  fill('tNeed', 'Printing required', groups.need, 'need', 'Nobody left to print.');
  fill('tPrinted', 'Label printed, not on the badge yet', groups.printed, 'printed', 'No labels waiting to go on a badge.');
  fill('tDone', 'Complete', groups.done, 'done', 'No badges finished yet.');
}
$('#trackBtn').onclick = () => {
  if (!D.length) { alert('Open the delegate list with the PIN first.'); return; }
  renderTracker(); $('#tracker').showModal();
};
$('#tClose').onclick = () => $('#tracker').close();
$('#tEvent').addEventListener('input', renderTracker);
$('#tq').addEventListener('input', renderTracker);

/* ================= idle countdown =================
   A connected printer is let go after 10 minutes with no printing, so another phone or computer can use it.
   The bar counts down; "Extend connection" gives it another 10 minutes. Printing reconnects by itself. */
const Idle = {
  MS: 10 * 60 * 1000, last: new Map(), released: new Set(),
  touch(pr) { this.last.set(pr, Date.now()); this.released.delete(pr); tickIdle(); },
  left(pr) { return this.MS - (Date.now() - (this.last.get(pr) || Date.now())); },
};
function tickIdle() {
  const pr = printer(), bar = $('#idleBar');
  for (const p of Object.values(PRINTERS)) if (p.connected() && Idle.left(p) <= 0) {
    Idle.released.add(p); log(`${p.name}: let go after 10 idle minutes`); p.disconnect(); setConnected();
  }
  if (!pr.connected()) { bar.hidden = true; return; }
  const ms = Math.max(0, Idle.left(pr)), m = Math.floor(ms / 60000), sec = Math.floor((ms % 60000) / 1000);
  $('#idleText').textContent = `${pr.name} connected. If nothing prints, it disconnects in ${m}:${String(sec).padStart(2, '0')}.`;
  $('#extend').textContent = `Extend connection to ${pr.name}`;
  bar.classList.toggle('low', ms < 2 * 60 * 1000); bar.hidden = false;
}
$('#extend').onclick = () => { Idle.touch(printer()); log(`${printer().name}: connection extended by 10 minutes`); };
setInterval(tickIdle, 1000);
function showPick() { document.querySelectorAll('.ptile').forEach((t) => t.classList.toggle('on', t.dataset.p === $('#printer').value)); }
document.querySelectorAll('.ptile').forEach((t) => { t.onclick = () => { $('#printer').value = t.dataset.p; showPrinter(); showPick(); }; });
showPick();
document.addEventListener('touchstart', () => {}, { passive: true });   // lets iPhone and iPad show the pressed look
