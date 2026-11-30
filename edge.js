// Setu Meet — edge.js
// Microsoft Edge-এর ফ্রি neural কণ্ঠ (প্রায় সব ভাষায় ছেলে আর মেয়ে কণ্ঠ) — কোনো key লাগে না
(function () {
  'use strict';
  const TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
  const WSS = 'wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1';
  const COPY = 'Copyright (C) Microsoft Corporation. All rights reserved.';
  const S1 = [0xEF0569FB, 0x76F50F34, 0xC3EFEA97], S2 = [0xC31713DB, 0x1881CE3C, 0x35BD1EC9];
  const M1 = [0xCF98B111, 0x87085B9F, 0x12CEB96D, 0x257E1D83], M2 = [0xA27416F5, 0xD38396FF, 0x7C932B89, 0xBFA49F69];
  const sw = (v) => ((v << 16) | (v >>> 16)) >>> 0;
  const term = (w, k, m) => { const s = Math.imul(w, k) + Math.imul(sw(w), m[0]); const p = Math.imul(sw(s), m[1]) >>> 0; return (Math.imul(sw(p), m[2]) + p) >>> 0; };
  const mixm = (v, ms) => { for (const m of ms) v = Math.imul(sw(v), m) >>> 0; return v; };
  const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('').toUpperCase();
  let clockOff = 0;

  async function secGec() {
    const ticks = Math.floor((Date.now() + clockOff) / 1000) + 11644473600;
    const msg = new TextEncoder().encode(COPY + String((ticks - (ticks % 300)) * 10000000) + TOKEN);
    const dg = new Uint8Array(await crypto.subtle.digest('SHA-256', msg));
    const dv = new DataView(dg.buffer);
    const k1 = (dv.getUint32(0, true) | 1) >>> 0, k2 = (dv.getUint32(4, true) | 1) >>> 0;
    const pad = new Uint8Array(Math.ceil(msg.length / 8) * 8); pad.set(msg);
    const w = new DataView(pad.buffer);
    let ss = 0, last = 0, mx = 0, msum = 0;
    for (let o = 0; o < pad.length; o += 8) {
      const a = w.getUint32(o, true), b = w.getUint32(o + 4, true);
      const fa = term(a, k1, S1); last = term(b, k2, S2);
      ss = (ss + fa + last) >>> 0;
      mx = mixm(Math.imul(mx + a, k1), M1); msum = (msum + mx) >>> 0;
      mx = mixm(Math.imul(mx + b, k2), M2); msum = (msum + mx) >>> 0;
    }
    const cs = new Uint8Array(8), cv = new DataView(cs.buffer);
    cv.setUint32(0, (last ^ mx) >>> 0, true); cv.setUint32(4, (ss ^ msum) >>> 0, true);
    return hex(cs) + '-' + hex(dg);
  }
  const uuid = () => 'xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16));
  const xml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));

  let ws = null, opening = null, broken = 0;
  const jobs = {};
  function connect() {
    if (ws && ws.readyState === 1) return Promise.resolve(ws);
    if (opening) return opening;
    opening = secGec().then((gec) => new Promise((res, rej) => {
      const s = new WebSocket(WSS + '?TrustedClientToken=' + TOKEN + '&Sec-MS-GEC=' + gec + '&Sec-MS-GEC-Version=2-143.0.3650.96&ConnectionId=' + uuid());
      s.binaryType = 'arraybuffer';
      const to = setTimeout(() => { try { s.close(); } catch (e) {} rej(new Error('timeout')); }, 5000);
      s.onopen = () => {
        clearTimeout(to);
        s.send('Content-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"false"},"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}');
        ws = s; res(s);
      };
      s.onmessage = (m) => {
        if (typeof m.data === 'string') {
          const id = (/X-RequestId:(.*?)\r\n/.exec(m.data) || [])[1];
          if (id && jobs[id] && m.data.includes('Path:turn.end')) {
            const j = jobs[id]; delete jobs[id]; clearTimeout(j.to);
            if (!j.parts.length) j.rej(new Error('empty'));
            else j.res(URL.createObjectURL(new Blob(j.parts, { type: 'audio/mpeg' })));
          }
          return;
        }
        const u = new Uint8Array(m.data);
        const hl = (u[0] << 8) | u[1];
        const head = new TextDecoder().decode(u.subarray(2, 2 + hl));
        const id = (/X-RequestId:(.*?)\r\n/.exec(head + '\r\n') || [])[1];
        if (id && jobs[id] && head.includes('Path:audio')) jobs[id].parts.push(u.subarray(2 + hl));
      };
      s.onclose = () => {
        if (ws === s) ws = null;
        Object.keys(jobs).forEach((id) => { const j = jobs[id]; if (j.sock === s) { delete jobs[id]; clearTimeout(j.to); j.rej(new Error('closed')); } });
      };
      s.onerror = () => { clearTimeout(to); rej(new Error('ws')); };
    })).finally(() => { opening = null; });
    return opening;
  }

  // লেখা → mp3 (blob URL)
  async function synth(text, voice, rate) {
    if (broken >= 3) throw new Error('disabled');
    const s = await connect().catch((e) => { broken++; throw e; });
    const id = uuid();
    const locale = voice.split('-').slice(0, 2).join('-');
    const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${locale}"><voice name="${voice}"><prosody pitch="+0Hz" rate="${rate || '+10%'}" volume="+0%">${xml(text)}</prosody></voice></speak>`;
    return new Promise((res, rej) => {
      const to = setTimeout(() => { delete jobs[id]; rej(new Error('timeout')); }, 8000);
      jobs[id] = { res: (u) => { broken = 0; res(u); }, rej, parts: [], to, sock: s };
      s.send('X-RequestId:' + id + '\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:' + new Date().toISOString() + '\r\nPath:ssml\r\n\r\n' + ssml);
    });
  }
  // আগেভাগে সংযোগ খুলে রাখা — প্রথম কথাতেও দেরি হয় না
  function warm() { connect().catch(() => {}); }

  window.SetuEdge = { synth, warm, ok: () => broken < 3 };
})();
