// Setu Meet — মিটিং রুম (ভাষা বাছাই, চ্যাট, কল, লাইভ অনুবাদ)
(function () {
  'use strict';
  const roomId = (new URLSearchParams(location.search).get('r') || '').toLowerCase().replace(/[^a-z0-9-]/g, '');
  if (!roomId) { location.href = 'index.html'; return; }
  const LINK = setuMeetLink(roomId);
  const REACTS = { like: '👍', love: '❤️', clap: '👏', laugh: '😂', wow: '😮', sad: '😢', party: '🎉' };
  let SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  // অ্যান্ড্রয়েডের ব্রাউজারে কথা-শোনা (SpeechRecognition) চালু থাকলে মাইক দখল করে নেয় —
  // তখন কলে ওর কণ্ঠ আর কেউ শোনে না। তাই কলের মধ্যে এটা খুব সাবধানে চালানো হয়।
  const ANDROID_WEB = !window.SetuNative && /Android/i.test(navigator.userAgent);
  let outMuted = false; // শুধু আমার ফোনে অন্যদের শব্দ বন্ধ (স্পিকার বাটন)
  // অ্যাপের (APK) ভেতরে: অন্যদের আসল কণ্ঠ ভিডিও-বক্স দিয়ে বাজালে ফোন সেটা "ফোন-কলের লাইনে" পাঠায় —
  // অনেক ফোনে সেখানে শব্দই শোনা যায় না (অথচ অনুবাদের কণ্ঠ শোনা যায়)। তাই অ্যাপে আসল কণ্ঠও
  // অনুবাদের কণ্ঠের মতো একই লাইনে (মিডিয়া) বাজানো হয় — যেখানে শব্দ নিশ্চিত শোনা যায়।
  // নতুন অ্যাপে: অন্যদের আসল কণ্ঠ আসে ছোট টুকরোয় আর বাজে ফোনের নিজের প্লেয়ারে (অনুবাদের কণ্ঠের লাইনেই) —
  // কোনো ফোনের WebView/কল-লাইনের সমস্যায় আর আটকায় না
  const NAT = () => window.SetuNative || window.__setuEarStub || {};
  const NATIVE_EAR = !!NAT().pcm;
  const WA_OUT = !NATIVE_EAR && (!!window.SetuNative || localStorage.getItem('setu_waout') === '1');
  const ELMUTE = WA_OUT || NATIVE_EAR; // ভিডিও-বক্স থেকে শব্দ বাজবে না (অন্য পথে বাজে)
  // অ্যাপের (APK) ভেতরে: ফোনের নিজের কথা-শোনা সিস্টেম ব্যবহার
  if (window.SetuNative) {
    SR = function NativeSR() { this.lang = 'en-US'; this.onresult = this.onerror = this.onend = null; };
    SR.prototype.start = function () { window.__setuSR = this; SetuNative.startListen(this.lang); };
    SR.prototype.stop = function () { SetuNative.stopListen(); };
    SR.prototype._ev = function (type, text) {
      if (window.__setuSR !== this) return;
      const mk = (fin) => { const r = [{ transcript: text }]; r.isFinal = fin; return { resultIndex: 0, results: [r] }; };
      if (type === 'partial' && this.onresult) this.onresult(mk(false));
      else if (type === 'final' && this.onresult) this.onresult(mk(true));
      else if (type === 'error' && this.onerror) this.onerror({ error: text });
      else if (type === 'end') { window.__setuSR = null; if (this.onend) this.onend(); }
    };
  }

  // ---------- অবস্থা ----------
  let myLang = null;
  let myGender = localStorage.getItem('setu_gender') === 'm' ? 'm' : 'f';
  let myName = localStorage.getItem('setu_name') || '';
  let socket = null, me = null, joinedOnce = false, wantMode = 'chat';
  const parts = new Map(); // অন্যরা: id -> participant
  const ICE = SETU_ICE;
  let localStream = null, micTrack = null, camTrack = null, screenTrack = null;
  let inCall = false, prefMic = true, prefCam = true;
  const peers = new Map(); // id -> {pc, snd:{audio,video}, stream, pending:[], offerer}
  const tiles = new Map(); // id|'me' -> {el, video}
  const set = { captions: true, original: false, headphones: false };
  let sideMode = null, unread = 0;
  let roomSet = { lobby: false, lockMic: false }, lobby = [];
  const isHost = () => !!(me && me.host);
  let clientId = localStorage.getItem('setu_cid');
  if (!clientId) { clientId = Array.from(crypto.getRandomValues(new Uint8Array(10)), (x) => x.toString(16).padStart(2, '0')).join(''); localStorage.setItem('setu_cid', clientId); }
  const hostKey = localStorage.getItem('setu_hk_' + roomId) || '';
  const shownMsg = new Set();


  // ---------- আইকন বসানো ----------
  const putIcons = () => {
    const m = { pvMic: 'mic', pvCam: 'cam', callI: 'video', chatI: 'chat', chLink: 'link', chPeople: 'people', chMore: 'more', chCallI: 'phone', chLeave: 'end',
      sideClose: 'close', dictate: 'mic', sendBtn: 'send', bReact: 'smile', bScreen: 'screen', bHand: 'hand', bChatM: 'chat', bMore: 'more', bLeave: 'end', bPeople: 'people', bChat: 'chat', bCC: 'cc' };
    for (const id in m) { const el = $('#' + id); if (el) el.innerHTML = icon(m[id]) + (el.querySelector('.cnt') ? el.querySelector('.cnt').outerHTML : ''); }
    $('#changeLang').innerHTML = icon('globe') + '<span data-i18n="changeLang">' + esc(t('changeLang')) + '</span>';
  };
  putIcons();
  $('#reactPop').innerHTML = Object.entries(REACTS).map(([k, e]) => `<button data-r="${k}">${e}</button>`).join('');

  // ---------- প্রোফাইল ছবি ----------
  let myPhoto = localStorage.getItem('setu_photo') || '';
  const okPhoto = (u) => /^data:image\//.test(u || '') || /^https:\/\/lh\d\.googleusercontent\.com\//.test(u || '');
  function avInner(name, photo) {
    if (okPhoto(photo)) return `<img src="${esc(photo)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` + esc((name || '?')[0].toUpperCase());
    return esc((name || '?')[0].toUpperCase());
  }
  function pickPhoto() {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/*';
    inp.onchange = () => {
      const f = inp.files && inp.files[0]; if (!f) return;
      const img = new Image();
      img.onload = () => {
        const S = 96, cv = document.createElement('canvas'); cv.width = cv.height = S;
        const m = Math.min(img.width, img.height);
        cv.getContext('2d').drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, S, S);
        myPhoto = cv.toDataURL('image/jpeg', 0.72);
        try { localStorage.setItem('setu_photo', myPhoto); } catch (e) {}
        URL.revokeObjectURL(img.src); updateSetup();
      };
      img.src = URL.createObjectURL(f);
    };
    inp.click();
  }
  // Google দিয়ে সাইন ইন (Client ID দেওয়া থাকলে, ব্রাউজারে)
  function setupGoogle() {
    if (typeof SETU_GOOGLE_CLIENT_ID === 'undefined' || !SETU_GOOGLE_CLIENT_ID) return;
    if (window.SetuNative) { if (!myPhoto) $('#gAppBtn').classList.remove('hidden'); return; }
    const sc = document.createElement('script');
    sc.src = 'https://accounts.google.com/gsi/client'; sc.async = true;
    sc.onload = () => {
      try {
        google.accounts.id.initialize({ client_id: SETU_GOOGLE_CLIENT_ID, auto_select: true, callback: (r) => {
          try {
            const j = JSON.parse(decodeURIComponent(escape(atob(r.credential.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))));
            if (j.picture) { myPhoto = j.picture; localStorage.setItem('setu_photo', myPhoto); }
            if (j.name && !$('#name').value.trim()) $('#name').value = j.name;
            updateSetup();
          } catch (e) {}
        } });
        $('#gBtn').classList.remove('hidden');
        google.accounts.id.renderButton($('#gBtn'), { theme: 'filled_black', size: 'large', shape: 'pill', text: 'continue_with' });
        if (!myPhoto) google.accounts.id.prompt();
      } catch (e) {}
    };
    document.head.appendChild(sc);
  }

  // ================= ধাপ ১: ভাষা =================
  let pickedLang = null;
  function renderLangGrid(grid, q, selected, onPick) {
    q = (q || '').toLowerCase().trim();
    const list = SETU_LANGS.filter((l) => !q || (l.name + ' ' + l.en).toLowerCase().includes(q));
    grid.innerHTML = list.map((l) => `<button class="lang-card${l.code === selected ? ' sel' : ''}" data-c="${l.code}"><b>${esc(l.name)}</b><span>${esc(l.en)}</span></button>`).join('');
    grid.onclick = (e) => { const b = e.target.closest('.lang-card'); if (b) onPick(b.dataset.c); };
  }
  function pickLang(c) {
    pickedLang = c;
    renderLangGrid($('#langGrid'), $('#langSearch').value, c, pickLang);
    $('#langNext').disabled = false;
    loadLang(c).then(setLangTitle);
  }
  function setLangTitle() {
    const loc = t('chooseLang');
    $('#langTitle').textContent = loc === EN.chooseLang ? loc : loc + ' · ' + EN.chooseLang;
    $('#langWhyEn').textContent = t('langWhy') === EN.langWhy ? '' : EN.langWhy;
  }
  const guess = guessLang();
  loadLang(guess).then(setLangTitle);
  renderLangGrid($('#langGrid'), '', null, pickLang);
  $('#langSearch').oninput = () => renderLangGrid($('#langGrid'), $('#langSearch').value, pickedLang, pickLang);
  $('#langNext').onclick = () => {
    if (!pickedLang) return toast(t('langRequired'));
    myLang = pickedLang;
    localStorage.setItem('setu_lang', myLang);
    $('#stepLang').classList.add('hidden');
    $('#stepSetup').classList.remove('hidden');
    $('#name').value = myName;
    updateSetup();
    setupGoogle();
    tryAutoPreview();
  };

  // ================= ধাপ ২: সেটআপ =================
  function updateSetup() {
    $$('#genderSeg button').forEach((b) => b.classList.toggle('on', b.dataset.g === myGender));
    $('#pvMic').classList.toggle('off', !prefMic);
    $('#pvMic').innerHTML = icon(prefMic ? 'mic' : 'micOff');
    $('#pvCam').classList.toggle('off', !prefCam);
    $('#pvCam').innerHTML = icon(prefCam ? 'cam' : 'camOff');
    $('#pvAv').innerHTML = avInner($('#name').value.trim() || '?', myPhoto);
    const v = $('#pvVideo');
    const on = prefCam && camTrack;
    v.style.opacity = on ? 1 : 0;
    $('#pvAv').style.display = on ? 'none' : '';
  }
  $('#genderSeg').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; myGender = b.dataset.g; localStorage.setItem('setu_gender', myGender); updateSetup(); };
  $('#name').oninput = updateSetup;
  $('#pvMic').onclick = () => { prefMic = !prefMic; if (micTrack) micTrack.enabled = prefMic; updateSetup(); };
  $('#pvCam').onclick = async () => {
    prefCam = !prefCam;
    if (prefCam && !localStream) await getMedia();
    if (camTrack) camTrack.enabled = prefCam;
    updateSetup();
  };
  $('#photoBtn').onclick = pickPhoto;
  $('#pvAv').onclick = pickPhoto;
  // অ্যাপে: বাইরের ব্রাউজারে Google সাইন ইন → নাম আর ছবি ফেরত আসে
  $('#gAppBtn').onclick = () => { try { SetuNative.openExternal(SETU_PUBLIC_BASE + 'signin.html'); } catch (e) {} };
  window.__setuSignedIn = (name, pic) => {
    if (pic) { myPhoto = pic; try { localStorage.setItem('setu_photo', pic); } catch (e) {} }
    if (name && !$('#name').value.trim()) $('#name').value = name;
    updateSetup();
  };
  $('#changeLang').onclick = () => { $('#stepSetup').classList.add('hidden'); $('#stepLang').classList.remove('hidden'); };
  async function tryAutoPreview() {
    try {
      const p = await navigator.permissions.query({ name: 'camera' });
      if (p.state === 'granted') await getMedia();
    } catch (e) {}
    updateSetup();
  }
  function readName() {
    const n = $('#name').value.trim();
    if (!n) { toast(t('needName')); $('#name').focus(); return false; }
    myName = n; localStorage.setItem('setu_name', n); return true;
  }
  $('#goChat').onclick = () => { if (!readName()) return; unlockAudio(); connect('chat'); };
  $('#goCall').onclick = async () => {
    if (!readName()) return;
    unlockAudio();
    $('#goCall').disabled = true;
    await getMedia(); // অনুমতি আগে নিয়ে নেয় — তারপর রুমে ঢোকে
    $('#goCall').disabled = false;
    connect('call');
  };

  // ================= মিডিয়া =================
  async function getMedia() {
    if (localStream) return localStream;
    const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
    const video = { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 24, max: 30 }, facingMode: 'user' };
    try { localStream = await navigator.mediaDevices.getUserMedia({ audio, video }); }
    catch (e) {
      try { localStream = await navigator.mediaDevices.getUserMedia({ audio }); }
      catch (e2) { localStream = new MediaStream(); toast(t('micBusy'), 7000); }
    }
    micTrack = localStream.getAudioTracks()[0] || null;
    camTrack = localStream.getVideoTracks()[0] || null;
    if (micTrack) micTrack.enabled = prefMic;
    if (camTrack) camTrack.enabled = prefCam;
    $('#pvVideo').srcObject = localStream;
    return localStream;
  }
  const outVideo = () => screenTrack || camTrack;

  // iPhone/Android-এ অডিও চালু রাখার জন্য
  const ttsAudio = new Audio();
  ttsAudio.preload = 'auto';
  function silentWav() {
    const n = 800, b = new ArrayBuffer(44 + n), v = new DataView(b);
    const w = (o, str) => { for (let i = 0; i < str.length; i++) v.setUint8(o + i, str.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 8000, true);
    v.setUint16(32, 1, true); v.setUint16(34, 8, true); w(36, 'data'); v.setUint32(40, n, true);
    for (let i = 0; i < n; i++) v.setUint8(44 + i, 128);
    return URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
  }
  function unlockAudio() {
    try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state !== 'running') actx.resume(); } catch (e) {}
    try { ttsAudio.src = silentWav(); ttsAudio.play().catch(() => {}); } catch (e) {}
    try { if (window.speechSynthesis) speechSynthesis.speak(new SpeechSynthesisUtterance('')); } catch (e) {}
  }

  // ================= সংযোগ =================
  function connect(mode) {
    wantMode = mode;
    $('#stepSetup').classList.add('hidden');
    $('#room').classList.remove('hidden');
    $('#codeTxt').textContent = roomId;
    toast(t('connecting'), 1500);
    if (socket) socket.disconnect();
    socket = SetuNet.connect(roomId, !!hostKey);
    socket.on('nohost', () => {
      if (me) return;
      $('#room').classList.add('hidden');
      $('#waitScr').classList.remove('hidden');
      $('#waitScr h2').textContent = t('waitingHost');
    });
    socket.on('connect', doJoin);
    socket.on('p-join', onPJoin);
    socket.on('p-update', onPUpdate);
    socket.on('p-leave', onPLeave);
    socket.on('signal', onSignal);
    socket.on('chat', onChat);
    socket.on('speech', onSpeech);
    socket.on('react', onReact);
    socket.on('admitted', onJoined);
    socket.on('denied', () => showEnd(t('denied'), true));
    socket.on('kicked', (d) => { kickedOut = true; showEnd(d && d.ban ? t('banned') : t('kicked'), !(d && d.ban)); });
    socket.on('force', onForce);
    socket.on('stt-result', onSttResult);
    socket.on('typing', onTyping);
    socket.on('ended', () => showEnd(t('linkExpired'), false));
    socket.on('settings', onSettings);
    socket.on('stat', (d) => { if (d && d.id) statOf[d.id] = Object.assign({}, d.stat, { t: Date.now() }); });
    socket.on('lobby', (l) => { lobby = l || []; renderPeople(); renderKnocks(); });
    socket.on('knock', (k) => { if (isHost()) { beep(740); setTimeout(() => beep(990), 180); } });
    socket.on('disconnect', () => { for (const id of [...peers.keys()]) closePeer(id); if (me && !kickedOut) toast(t('connecting'), 3000); });
    renderRoom();
  }

  let kickedOut = false, aiHintShown = false;
  function doJoin() {
    if (kickedOut) return;
    socket.emit('join', { room: roomId, name: myName, lang: myLang, gender: myGender, mode: 'chat', clientId, hostKey, photo: myPhoto }, onJoined);
  }
  async function onJoined(res) {
      if (!res) return;
      if (res.error === 'banned') return showEnd(t('banned'), false);
      if (res.error) return toast('Error');
      if (res.waiting) {
        $('#waitScr h2').textContent = t('waiting');
        $('#room').classList.add('hidden');
        $('#waitScr').classList.remove('hidden');
        return;
      }
      $('#waitScr').classList.add('hidden');
      $('#room').classList.remove('hidden');
      me = res.me;
      if (socket.setAI) {
        socket.sttHandler = (b64, lang, detail) => SetuAI.stt(b64, lang, detail);
        socket.setAI(SetuAI.ready());
        if (!SetuAI.ready() && !aiHintShown) { aiHintShown = true; setTimeout(() => toast(t('aiNeedKey'), 6000), 2500); }
      }
      if (window.SetuNative && SetuNative.meetingOn) try { SetuNative.meetingOn(); } catch (e) {}
      roomSet = res.settings || roomSet;
      if (roomSet.lockMic && !isHost()) prefMic = false;
      parts.clear();
      res.participants.forEach((p) => parts.set(p.id, p));
      const firstTime = !joinedOnce;
      joinedOnce = true;
      if (firstTime) addSys(myName + ' · ' + langInfo(myLang).name);
      if (wantMode === 'call') await startCall();
      else { renderRoom(); openSide('chat'); }
      renderPeople();
  }

  // ---------- হোস্ট যা করলে আমার দিকে কী হবে ----------
  function onForce(d) {
    if (d.mic === false) {
      prefMic = false;
      if (micTrack) micTrack.enabled = false;
      stopRec();
      sendUpdate({ mic: false });
      toast(t('mutedBy') + ': ' + (d.by || t('host')));
    }
    if (d.cam === false) {
      prefCam = false;
      if (camTrack) camTrack.enabled = false;
      sendUpdate({ cam: false });
      toast(t('camOffBy') + ': ' + (d.by || t('host')));
    }
    renderBar(); updateTile('me');
  }
  function onSettings(st) {
    const was = roomSet.lockMic, wasAI = roomSet.aiStt;
    roomSet = st;
    if (st.aiStt && !wasAI) stopRec();                       // হোস্টের AI শুনছে — নিজের ফোনের মাইক-শোনা বন্ধ
    if (!st.aiStt && wasAI && inCall && micTrack && micTrack.enabled) startRec();
    aiRefresh();
    if (!isHost()) {
      if (st.lockMic && !was) { onForce({ mic: false, by: t('host') }); toast(t('micsLockedOn')); }
      if (!st.lockMic && was) toast(t('micsUnlocked'));
    }
    renderPeople(); renderBar();
  }
  function hostDo(action, target, value) { if (socket && isHost()) socket.emit('host', { action, target, value }); }

  // কেউ ঢুকতে চাইলে হোস্টের স্ক্রিনে কার্ড
  function renderKnocks() {
    const box = $('#knocks');
    if (!isHost() || sideMode === 'people') { box.innerHTML = ''; return; }
    box.innerHTML = lobby.slice(0, 3).map((w) => `<div class="knock"><div class="av" style="width:38px;font-size:15px">${avInner(w.name, w.photo)}</div>
      <div class="inf"><b>${esc(w.name)}</b><span>${esc(t('wantsJoin'))} · ${esc(langInfo(w.lang).name)}</span></div>
      <button class="mini" data-d="${w.id}">${esc(t('deny'))}</button><button class="mini ok" data-a="${w.id}">${esc(t('admit'))}</button></div>`).join('')
      + (lobby.length > 1 ? `<button class="mini ok" data-all="1" style="align-self:flex-start">${esc(t('admitAll'))} (${lobby.length})</button>` : '');
  }
  $('#knocks').onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.a) hostDo('admit', b.dataset.a);
    if (b.dataset.d) hostDo('deny', b.dataset.d);
    if (b.dataset.all) hostDo('admit-all');
  };

  function showEnd(msg, canRejoin) {
    try { if (recorder) recorder.stop(); } catch (e) {}
    if (inCall) { for (const id of [...peers.keys()]) closePeer(id); stopScreen(true); if (localStream) localStream.getTracks().forEach((tr) => tr.stop()); localStream = micTrack = camTrack = null; inCall = false; }
    stopRec();
    kickedOut = true;
    if (window.SetuNative && SetuNative.meetingOff) try { SetuNative.meetingOff(); } catch (e) {}
    if (socket) socket.disconnect();
    $('#room').classList.add('hidden');
    $('#waitScr').classList.add('hidden');
    $('#knocks').innerHTML = '';
    $('#endedTxt').textContent = msg;
    $('#rejoin').classList.toggle('hidden', !canRejoin);
    $('#ended').classList.remove('hidden');
  }
  if (!window.SetuNative && localStorage.getItem('setu_host') !== '1') { const hb = document.querySelector('#ended a[href="index.html"]'); if (hb) hb.style.display = 'none'; }
  $('#waitCancel').onclick = () => { if (socket) socket.disconnect(); location.href = 'index.html'; };

  // ---------- অংশগ্রহণকারী ----------
  function onPJoin(p) {
    parts.set(p.id, p);
    addSys(p.name + ' ' + t('joined') + ' · ' + langInfo(p.lang).name);
    beep(660);
    renderPeople(); renderCount();
  }
  function onPUpdate(p) {
    if (me && p.id === me.id) { me = p; renderPeople(); renderKnocks(); renderBar(); updateTile('me'); return; }
    const old = parts.get(p.id);
    parts.set(p.id, p);
    if (old && !old.hand && p.hand) { toast(p.name + ' ' + t('raised')); chime(); }
    if (old && old.mode === 'call' && p.mode !== 'call') closePeer(p.id);
    updateTile(p.id);
    renderPeople(); renderCount();
  }
  function onPLeave(id) {
    const p = parts.get(id);
    if (p) addSys(p.name + ' ' + t('left'));
    parts.delete(id);
    closePeer(id);
    renderPeople(); renderCount();
  }
  function sendUpdate(d) { if (socket) socket.emit('update', d); }

  // ================= কল =================
  async function startCall() {
    await getMedia();
    if (roomSet.lockMic && !isHost()) prefMic = false;
    if (micTrack) micTrack.enabled = prefMic;
    if (camTrack) camTrack.enabled = prefCam;
    inCall = true;
    wantMode = 'call';
    $('#room').classList.remove('chatmode');
    ensureTile('me');
    tiles.get('me').video.srcObject = new MediaStream(outVideo() ? [outVideo()] : []);
    sendUpdate({ mode: 'call', mic: !!(micTrack && prefMic), cam: !!(camTrack && prefCam), screen: false, ear: NATIVE_EAR });
    if (me) Object.assign(me, { mode: 'call', mic: !!(micTrack && prefMic), cam: !!(camTrack && prefCam) });
    for (const p of parts.values()) if (p.mode === 'call') makeOffer(p.id);
    watchLevel('me', localStream);
    aiRefresh();
    startRec();
    if (!SR) toast(t('noSpeech'), 5000);
    keepAwake();
    if (window.SetuEdge) SetuEdge.warm();
    if (window.innerWidth <= 860) closeSide();
    renderRoom(); layout();
  }

  function leaveCall() {
    for (const id of [...peers.keys()]) closePeer(id);
    [...aiL.keys()].forEach(aiDetach);
    relayOut.clear(); relayIn.clear(); relayCheck();
    stopScreen(true);
    stopRec();
    if (localStream) localStream.getTracks().forEach((tr) => tr.stop());
    localStream = micTrack = camTrack = null;
    inCall = false; wantMode = 'chat';
    tiles.forEach((tl) => tl.el.remove()); tiles.clear();
    $('#caps').innerHTML = '';
    sendUpdate({ mode: 'chat', mic: false, cam: false, screen: false, hand: false });
    if (me) Object.assign(me, { mode: 'chat', hand: false });
    if (window.SetuNative) try { SetuNative.callEnded(); } catch (e) {}
    $('#room').classList.add('chatmode');
    openSide('chat');
    renderRoom();
  }

  function newPeer(id, offerer) {
    const pc = new RTCPeerConnection({ iceServers: ICE, iceCandidatePoolSize: 4, bundlePolicy: 'max-bundle' });
    const peer = { pc, snd: {}, stream: new MediaStream(), pending: [], offerer, attached: false };
    peers.set(id, peer);
    ensureTile(id);
    tiles.get(id).video.srcObject = peer.stream;
    pc.onicecandidate = (e) => { if (e.candidate) socket.emit('signal', { to: id, data: { candidate: e.candidate } }); };
    pc.ontrack = (e) => {
      if (e.track.kind === 'audio') { peer.rtcAudio = e.track; if (relayIn.has(id)) return; }
      peer.stream.getTracks().filter((x) => x.kind === e.track.kind).forEach((x) => peer.stream.removeTrack(x));
      peer.stream.addTrack(e.track);
      const v = tiles.get(id) && tiles.get(id).video;
      if (v) { v.srcObject = peer.stream; v.play().catch(needTap); }
      if (e.track.kind === 'audio') { watchLevel(id, peer.stream); aiRefresh(); syncOut(); }
    };
    // ১০ সেকেন্ডে সরাসরি না জুড়লে → কণ্ঠ বিকল্প পথে
    peer.t0 = Date.now();
    peer.relayTimer = setTimeout(() => { if (peers.get(id) === peer && pc.connectionState !== 'connected') enableRelay(id, true); }, 10000);
    pc.onconnectionstatechange = () => {
      const st = pc.connectionState;
      if (st === 'connected' && relayIn.has(id)) disableRelay(id, true);
      if ((st === 'failed' || st === 'disconnected') && peers.get(id) === peer) {
        setTimeout(() => { if (peers.get(id) === peer && pc.connectionState !== 'connected') enableRelay(id, true); }, st === 'failed' ? 0 : 4000);
      }
      renderDiag();
      if (pc.connectionState === 'failed' && peer.offerer) {
        try { pc.restartIce(); } catch (e) {}
        pc.createOffer({ iceRestart: true }).then((o) => pc.setLocalDescription(o))
          .then(() => socket.emit('signal', { to: id, data: { sdp: pc.localDescription } })).catch(() => {});
      }
    };
    return peer;
  }

  async function makeOffer(id) {
    if (peers.has(id)) closePeer(id);
    const peer = newPeer(id, true);
    const pc = peer.pc;
    const ta = pc.addTransceiver(micTrack || 'audio', { direction: 'sendrecv', streams: [localStream] });
    const tv = pc.addTransceiver(outVideo() || 'video', { direction: 'sendrecv', streams: [localStream] });
    peer.snd = { audio: ta.sender, video: tv.sender };
    peer.attached = true;
    try {
      await pc.setLocalDescription(await pc.createOffer());
      socket.emit('signal', { to: id, data: { sdp: pc.localDescription } });
    } catch (e) { console.log('offer fail', e); }
  }

  async function onSignal({ from, data }) {
    if (!inCall || !data) return;
    if ('relay' in data) { if (data.relay) enableRelay(from, false); else disableRelay(from, false); return; }
    try {
      if (data.sdp) {
        const desc = data.sdp;
        let peer = peers.get(from);
        if (desc.type === 'offer') {
          if (peer && peer.pc.signalingState !== 'stable') {
            if (socket.id < from) { closePeer(from); peer = null; } // ভদ্র পক্ষ নিজেরটা বাদ দেয়
            else return;
          }
          if (!peer) peer = newPeer(from, false);
          const pc = peer.pc;
          await pc.setRemoteDescription(desc);
          if (!peer.attached) {
            for (const tr of pc.getTransceivers()) {
              const kind = tr.receiver.track.kind;
              tr.direction = 'sendrecv';
              const track = kind === 'audio' ? micTrack : outVideo();
              if (track) await tr.sender.replaceTrack(track);
              try { if (localStream && tr.sender.setStreams) tr.sender.setStreams(localStream); } catch (e) {}
              peer.snd[kind] = tr.sender;
            }
            peer.attached = true;
          }
          await pc.setLocalDescription(await pc.createAnswer());
          socket.emit('signal', { to: from, data: { sdp: pc.localDescription } });
          flushCand(peer);
        } else if (desc.type === 'answer' && peer && peer.pc.signalingState === 'have-local-offer') {
          await peer.pc.setRemoteDescription(desc);
          flushCand(peer);
        }
      } else if (data.candidate) {
        const peer = peers.get(from);
        if (peer && peer.pc.remoteDescription) await peer.pc.addIceCandidate(data.candidate).catch(() => {});
        else if (peer) peer.pending.push(data.candidate);
        else { pendingEarly[from] = pendingEarly[from] || []; pendingEarly[from].push(data.candidate); }
      }
    } catch (e) { console.log('signal err', e); }
  }
  const pendingEarly = {};
  function flushCand(peer) {
    const id = [...peers.entries()].find(([, p]) => p === peer);
    const early = id ? (pendingEarly[id[0]] || []) : [];
    if (id) delete pendingEarly[id[0]];
    [...early, ...peer.pending].forEach((c) => peer.pc.addIceCandidate(c).catch(() => {}));
    peer.pending = [];
  }
  function closePeer(id) {
    const peer = peers.get(id);
    if (peer) { clearTimeout(peer.relayTimer); try { peer.pc.close(); } catch (e) {} peers.delete(id); }
    relayOut.delete(id); relayIn.delete(id); relayCheck();
    const tl = tiles.get(id);
    if (tl) { tl.el.remove(); tiles.delete(id); }
    levels.delete(id);
    aiDetach(id);
    layout(); renderAlone();
  }
  // ================= কণ্ঠের বিকল্প পথ (রিলে) =================
  // সরাসরি সংযোগ (WebRTC) না জুড়লে: মাইকের শব্দ ছোট টুকরো করে মিটিংয়ের সংযোগ দিয়ে পাঠায়
  const relayOut = new Set();          // যাদের কাছে আমার কণ্ঠ এভাবে যাবে
  const relayIn = new Map();
  const relayRx = {};           // যাদের কণ্ঠ এভাবে আসছে: id -> {dest, next}
  let relaySend = null, relaySeq = 0, relayHang = 0;
  const MU = (() => { // μ-law টেবিল
    const dec = new Float32Array(256);
    for (let i = 0; i < 256; i++) { let u = ~i & 255; const sgn = u & 128, ex = (u >> 4) & 7, mt = u & 15; let x = ((mt << 3) + 132) << ex; x -= 132; dec[i] = (sgn ? -x : x) / 32768; }
    return { dec };
  })();
  function muEnc(f) {
    let x = Math.max(-1, Math.min(1, f)) * 32767 | 0;
    const sgn = x < 0 ? 128 : 0; if (x < 0) x = -x; x = Math.min(x + 132, 32635);
    let ex = 7; for (let m = 0x4000; (x & m) === 0 && ex > 0; m >>= 1) ex--;
    return ~(sgn | (ex << 4) | ((x >> (ex + 3)) & 15)) & 255;
  }
  function relayCheck() {
    const need = (relayOut.size > 0 || earPeers()) && inCall && micTrack;
    if (need && !relaySend) {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
      const src = actx.createMediaStreamSource(new MediaStream([micTrack]));
      const proc = actx.createScriptProcessor(2048, 1, 1), mute = actx.createGain(); mute.gain.value = 0;
      src.connect(proc); proc.connect(mute); mute.connect(actx.destination);
      const ratio = actx.sampleRate / 8000; let acc = [];
      proc.onaudioprocess = (e) => {
        if (!micTrack || !micTrack.enabled) { acc = []; return; }
        const inp = e.inputBuffer.getChannelData(0);
        for (let i = 0; i < inp.length; i += ratio) acc.push(inp[Math.floor(i)]);
        if (acc.length < 1600) return; // ২০০ মিলি-সেকেন্ড
        const fr = acc.splice(0, 1600);
        let s2 = 0; for (const x of fr) s2 += x * x;
        const rms = Math.sqrt(s2 / fr.length);
        if (rms > 0.006) relayHang = 3; else if (relayHang > 0) relayHang--; else return; // চুপ থাকলে পাঠায় না
        const u = new Uint8Array(fr.length); for (let i = 0; i < fr.length; i++) u[i] = muEnc(fr[i]);
        let bin = ''; for (let i = 0; i < u.length; i++) bin += String.fromCharCode(u[i]);
        socket.audioPub({ t: 'au', q: ++relaySeq, d: btoa(bin) });
      };
      relaySend = { src, proc, mute };
    } else if (!need && relaySend) {
      try { relaySend.proc.disconnect(); relaySend.src.disconnect(); relaySend.mute.disconnect(); } catch (e) {}
      relaySend.proc.onaudioprocess = null; relaySend = null;
    }
  }
  function onRelayAudio(from, m) {
    relayRx[from] = (relayRx[from] || 0) + 1;
    if (NATIVE_EAR) { earPlay(from, m); return; }
    const r = relayIn.get(from); if (!r || !m || !m.d) return;
    const bin = atob(m.d), n = bin.length;
    const buf = actx.createBuffer(1, n, 8000), ch = buf.getChannelData(0);
    for (let i = 0; i < n; i++) ch[i] = MU.dec[bin.charCodeAt(i)];
    const src = actx.createBufferSource(); src.buffer = buf; src.connect(r.dest);
    if (r.out) src.connect(r.out);
    const now = actx.currentTime;
    if (r.next < now || r.next - now > 1.0) r.next = now + 0.12; // ছোট জিটার-বাফার
    src.start(r.next); r.next += buf.duration;
  }
  // ---------- আসল কণ্ঠ: নতুন অ্যাপের "কান" ----------
  // যার ফোনে এই কান আছে (ear), বাকিরা সবাই তার জন্য নিজের কণ্ঠ ছোট টুকরোয় পাঠায় (কথা বললেই)
  const earPeers = () => [...parts.values()].some((p) => p.ear && p.mode === 'call');
  const earSubs = new Set();
  const earLast = {};
  function earPlay(from, m) {
    const p = parts.get(from);
    if (!p || !m || !m.d) return;
    let lvl = 0;
    try { const bin = atob(m.d); for (let i = 0; i < bin.length; i += 8) lvl = Math.max(lvl, Math.abs(MU.dec[bin.charCodeAt(i)])); } catch (e) {}
    earLast[from] = { t: Date.now(), lvl };
    try { NAT().pcm(from, m.d); } catch (e) {}
  }
  function earSync() {
    if (!NATIVE_EAR || !socket) return;
    if (!inCall) { earSubs.forEach((id) => { try { NAT().pcmStop(id); } catch (e) {} }); earSubs.clear(); return; }
    socket.onAudio(onRelayAudio);
    parts.forEach((p, id) => {
      if (p.mode === 'call' && !earSubs.has(id)) { socket.audioSub(id); earSubs.add(id); }
    });
    [...earSubs].forEach((id) => {
      const p = parts.get(id);
      if (!p || p.mode !== 'call') { earSubs.delete(id); try { NAT().pcmStop(id); } catch (e) {} return; }
      try { NAT().pcmVol(id, outMuted ? 0 : ducked.has(id) ? 0.05 : 1); } catch (e) {}
      const tl = tiles.get(id); if (tl) tl.video.muted = true;
    });
  }
  setInterval(() => { earSync(); relayCheck(); }, 1000);
  function enableRelay(id, notify) {
    const peer = peers.get(id); if (!peer || !inCall) return;
    relayOut.add(id);
    if (!relayIn.has(id)) {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
      const dest = actx.createMediaStreamDestination();
      relayIn.set(id, { dest, next: 0 });
      socket.onAudio(onRelayAudio);
      socket.audioSub(id);
      peer.stream.getAudioTracks().forEach((x) => peer.stream.removeTrack(x));
      peer.stream.addTrack(dest.stream.getAudioTracks()[0]);
      const v = tiles.get(id) && tiles.get(id).video;
      if (v) { v.srcObject = peer.stream; v.play().catch(needTap); }
      watchLevel(id, peer.stream); aiDetach(id); aiRefresh();
    }
    relayCheck(); syncOut();
    if (notify) socket.emit('signal', { to: id, data: { relay: 1 } });
    renderDiag();
  }
  function disableRelay(id, notify) {
    const peer = peers.get(id);
    relayOut.delete(id);
    if (relayIn.has(id)) {
      relayIn.delete(id);
      if (peer && peer.rtcAudio) {
        peer.stream.getAudioTracks().forEach((x) => peer.stream.removeTrack(x));
        peer.stream.addTrack(peer.rtcAudio);
        const v = tiles.get(id) && tiles.get(id).video;
        if (v) { v.srcObject = peer.stream; v.play().catch(() => {}); }
        watchLevel(id, peer.stream); aiDetach(id); aiRefresh();
      }
    }
    relayCheck(); syncOut();
    if (notify) socket.emit('signal', { to: id, data: { relay: 0 } });
    renderDiag();
  }

  // ---------- অন্যদের আসল কণ্ঠ বাজানো (অ্যাপে: মিডিয়া লাইনে) ----------
  const outN = new Map(); // id -> {key, src, g, an}
  const ducked = new Set();
  function dropOut(id) {
    const n = outN.get(id); if (!n) return;
    try { if (n.src) n.src.disconnect(); n.g.disconnect(); } catch (e) {}
    const r = relayIn.get(id); if (r && r.out === n.g) r.out = null;
    outN.delete(id);
  }
  function syncOut() {
    if (!WA_OUT) return;
    if (!inCall || !peers.size) { [...outN.keys()].forEach(dropOut); return; }
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state !== 'running') actx.resume();
    } catch (e) { return; }
    peers.forEach((p, id) => {
      const r = relayIn.get(id);
      const live = p.rtcAudio && p.rtcAudio.readyState === 'live';
      const key = r ? 'relay' : live ? p.rtcAudio.id : null;
      let n = outN.get(id);
      if (n && n.key !== key) { dropOut(id); n = null; }
      if (!n && key) {
        try {
          const g = actx.createGain(); g.connect(actx.destination);
          const an = actx.createAnalyser(); an.fftSize = 256; g.connect(an);
          let src = null;
          if (r) r.out = g;
          else { src = actx.createMediaStreamSource(new MediaStream([p.rtcAudio])); src.connect(g); }
          n = { key, src, g, an }; outN.set(id, n);
        } catch (e) { n = null; }
      }
      if (n) n.g.gain.value = outMuted ? 0 : ducked.has(id) ? 0.05 : 1;
      const tl = tiles.get(id);
      if (tl) { tl.video.muted = true; if (tl.video.paused && tl.video.srcObject) tl.video.play().catch(() => {}); }
    });
    [...outN.keys()].forEach((id) => { if (!peers.has(id)) dropOut(id); });
  }
  setInterval(syncOut, 800);
  function outLevel(id) {
    const n = outN.get(id); if (!n) return -1;
    const b = new Float32Array(n.an.fftSize); n.an.getFloatTimeDomainData(b);
    let m = 0; for (const x of b) m = Math.max(m, Math.abs(x)); return m;
  }

  // মানুষ বেশি হলে ভিডিও হালকা — যাতে আটকে না যায়
  function tuneVideo() {
    const n = peers.size;
    const kbps = n <= 2 ? 700 : n <= 4 ? 400 : n <= 6 ? 250 : 150;
    const scale = n <= 2 ? 1 : n <= 5 ? 1.5 : 2;
    peers.forEach((p) => {
      const snd = p.snd.video; if (!snd || !snd.getParameters) return;
      try {
        const prm = snd.getParameters();
        if (!prm.encodings || !prm.encodings.length) prm.encodings = [{}];
        prm.encodings[0].maxBitrate = kbps * 1000;
        prm.encodings[0].scaleResolutionDownBy = screenTrack ? 1 : scale;
        prm.encodings[0].maxFramerate = n <= 4 ? 24 : 15;
        snd.setParameters(prm).catch(() => {});
      } catch (e) {}
    });
  }
  setInterval(tuneVideo, 4000);
  function replaceAll(kind, track) {
    for (const p of peers.values()) if (p.snd[kind]) p.snd[kind].replaceTrack(track).catch(() => {});
  }

  // ব্রাউজার শব্দ আটকে দিলে: একবার স্ক্রিনে চাপলেই সবার শব্দ চালু
  let tapAsked = false;
  function needTap() {
    if (tapAsked) return; tapAsked = true;
    toast(t('tapSound'), 6000);
    const go = () => { tapAsked = false; tiles.forEach((tl) => tl.video.play().catch(() => {})); document.removeEventListener('click', go, true); };
    document.addEventListener('click', go, true);
  }

  // অ্যাপের Back বাটন: আগে খোলা প্যানেল/মেনু বন্ধ
  window.setuBack = function () {
    if (!$('#morePop').classList.contains('hidden')) { $('#morePop').classList.add('hidden'); return true; }
    if (!$('#reactPop').classList.contains('hidden')) { $('#reactPop').classList.add('hidden'); return true; }
    if (!$('#langModal').classList.contains('hidden')) { $('#langModal').classList.add('hidden'); return true; }
    if (inCall && sideMode) { closeSide(); return true; }
    if (!inCall && sideMode === 'people') { openSide('chat'); return true; }
    if (!$('#stepSetup').classList.contains('hidden')) { $('#stepSetup').classList.add('hidden'); $('#stepLang').classList.remove('hidden'); return true; }
    if (me && !$('#room').classList.contains('hidden')) { toast(t('leaveHint')); return true; }
    return false;
  };

  // ---------- টাইল ----------
  function ensureTile(id) {
    if (tiles.has(id)) return tiles.get(id);
    const el = document.createElement('div');
    el.className = 'tile' + (id === 'me' ? ' me' : '');
    el.innerHTML = `<video autoplay playsinline ${id === 'me' ? 'muted' : ''}></video><div class="av"></div><div class="trn">${esc(t('translated'))}</div><div class="badges"></div><div class="nm"><span class="t"></span><span class="lg"></span></div>`;
    $('#grid').appendChild(el);
    const tl = { el, video: el.querySelector('video') };
    tiles.set(id, tl);
    if (id !== 'me') tl.video.muted = ELMUTE || outMuted;
    updateTile(id);
    layout(); renderAlone();
    return tl;
  }
  function updateTile(id) {
    const tl = tiles.get(id); if (!tl) return;
    const p = id === 'me' ? { ...(me || {}), name: myName, lang: myLang, mic: !!(micTrack && micTrack.enabled), cam: !!(camTrack && camTrack.enabled), screen: !!screenTrack } : parts.get(id);
    if (!p) return;
    tl.el.classList.toggle('nocam', !p.cam && !p.screen);
    tl.el.classList.toggle(id === 'me' ? 'sharing' : 'screen', !!p.screen);
    tl.el.querySelector('.av').innerHTML = avInner(p.name, id === 'me' ? myPhoto : p.photo);
    tl.el.querySelector('.t').textContent = id === 'me' ? myName + ' (' + t('you') + ')' : p.name;
    tl.el.querySelector('.lg').textContent = langInfo(p.lang).name;
    tl.el.querySelector('.badges').innerHTML = (p.hand ? `<i class="hnd">${icon('hand')}</i>` : '') + (!p.mic ? `<i>${icon('micOff')}</i>` : '');
  }
  function layout() {
    const g = $('#grid'); if (!g) return;
    const n = Math.max(1, tiles.size);
    const W = g.clientWidth || window.innerWidth, H = g.clientHeight || window.innerHeight * 0.7;
    let best = 1, bestSize = 0;
    for (let c = 1; c <= n; c++) {
      const r = Math.ceil(n / c);
      const w = Math.min(W / c, (H / r) * 16 / 9);
      if (w > bestSize) { bestSize = w; best = c; }
    }
    g.style.setProperty('--cols', best);
    // দুজন হলে: অন্যজন পুরো স্ক্রিনে, নিজে ছোট ভাসমান ঘরে (Google Meet-এর মতো)
    const duo = inCall && tiles.size === 2 && tiles.has('me');
    g.classList.toggle('duo', duo);
    if (duo) g.style.setProperty('--cols', 1);
  }
  window.addEventListener('resize', layout);
  (function dragSelf() {
    let sx, sy, ox, oy, el = null;
    document.addEventListener('pointerdown', (e) => {
      const t0 = e.target.closest('.grid.duo .tile.me'); if (!t0) return;
      el = t0; sx = e.clientX; sy = e.clientY;
      const r = el.getBoundingClientRect(), pr = el.offsetParent.getBoundingClientRect();
      ox = r.left - pr.left; oy = r.top - pr.top; el.setPointerCapture(e.pointerId);
    });
    document.addEventListener('pointermove', (e) => {
      if (!el) return;
      const pr = el.offsetParent.getBoundingClientRect();
      const x = Math.max(8, Math.min(pr.width - el.offsetWidth - 8, ox + e.clientX - sx));
      const y = Math.max(8, Math.min(pr.height - el.offsetHeight - 8, oy + e.clientY - sy));
      el.style.left = x + 'px'; el.style.top = y + 'px'; el.style.right = 'auto';
    });
    document.addEventListener('pointerup', () => { el = null; });
  })();
  function renderAlone() {
    $('#alone').classList.toggle('hidden', !(inCall && peers.size === 0));
  }

  // ================= হোস্টের AI কান (Gemini) =================
  const aiL = new Map(); // id -> Listener
  let aiSeq = 0, dictating = false;
  function aiDetach(id) { const l = aiL.get(id); if (l) { l.stop(); aiL.delete(id); } }
  // নতুন নিয়ম: প্রত্যেকে নিজের ফোনে নিজের কথা শোনে (কার কথা কে বলল গুলিয়ে যায় না)
  //  - হোস্ট: নিজের কথা নিজেই AI দিয়ে লেখে
  //  - গেস্ট: নিজের কথা রেকর্ড করে হোস্টের AI-তে পাঠায়
  //  - হোস্টের ফোনে মাইক-শোনা কাজ না করলে: একজন গেস্ট হোস্টের কণ্ঠ শুনে পাঠায়
  function aiRefresh() {
    const want = new Map();
    if (inCall && roomSet.aiStt && micTrack) {
      if (isHost() && SetuAI.ready() && !roomSet.hostEar) want.set('me', [new MediaStream([micTrack]), (b64) => aiHeard('me', b64)]);
      if (!isHost()) want.set('me', [new MediaStream([micTrack]), (b64) => uploadUtt(b64, '')]);
    }
    const hostId = [...parts.values()].find((p) => p.host);
    if (inCall && roomSet.aiStt && !isHost() && roomSet.hostEar && roomSet.hostEar === (socket && socket.id) && hostId) {
      const pr = peers.get(hostId.id);
      if (pr && pr.stream.getAudioTracks().length) want.set('host', [pr.stream, (b64) => uploadUtt(b64, hostId.id)]);
    }
    [...aiL.keys()].forEach((id) => { if (!want.has(id) || aiL.get(id).track !== want.get(id)[0].getAudioTracks()[0]) aiDetach(id); });
    if (!want.size) return;
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
    want.forEach(([st, fn], id) => {
      if (aiL.has(id)) return;
      try { const l = new SetuAI.Listener(actx, st, fn); l.track = st.getAudioTracks()[0]; aiL.set(id, l); } catch (e) {}
    });
  }
  window.__setuDbg = () => ({ lv: Object.fromEntries([...levels.keys()].map((id) => [id, +lvl(id).toFixed(3)])), st: Object.keys(statOf).length, sr: !!rec, rx: relayRx, tx: relaySeq, out: [...outN.keys()].map((id) => [id, outN.get(id).key === 'relay' ? 'relay' : 'rtc', +outLevel(id).toFixed(3)]), actx: actx && actx.state, ai: [...aiL.keys()], roomSet, inCall, host: isHost(), mic: !!micTrack, relay: [...relayIn.keys()] });
  let uttSeq = 0;
  function uploadUtt(b64, forId) {
    if (!socket) return;
    const sid = 'u' + (++uttSeq) + Date.now().toString(36);
    const N = 40000, n = Math.ceil(b64.length / N);
    for (let i = 0; i < n; i++) socket.emit('stt', { sid, i, n, data: b64.slice(i * N, (i + 1) * N), mode: 'speech', seg: uttSeq, for: forId || undefined });
  }
  // প্রত্যেক বক্তার টুকরোগুলো একসাথে লেখা হয়, কিন্তু পাঠানো হয় বলার ক্রমেই
  const aiChain = new Map();
  function aiHeard(id, b64) {
    const who = id === 'me' ? me : parts.get(id);
    if (!who || (id !== 'me' && !who.mic) || (id === 'me' && !(micTrack && micTrack.enabled))) return;
    const lang = id === 'me' ? myLang : who.lang;
    const job = SetuAI.stt(b64, lang, true).then((r) => {
      // অন্য ভাষার কথা, আর সেই ভাষার কেউ আছে → পাশের জনের কণ্ঠ ঢুকেছে
      const l2 = String(r.lang || '').split('-')[0];
      if (l2 && l2 !== lang.split('-')[0] && [...parts.values()].some((p) => p.lang.split('-')[0] === l2)) return '';
      return r.text;
    }).catch((e) => {
      const m = String(e.message || e);
      if (m === 'limit' && SetuAI.limitHit()) toast(t('aiLimit'), 5000);
      if (m === 'badkey' && SetuAI.limitHit()) toast(t('aiBadKey'), 6000);
      return '';
    });
    const chain = (aiChain.get(id) || Promise.resolve()).then(() => job).then((text) => aiEmit(id, who, text));
    aiChain.set(id, chain);
  }
  function aiEmit(id, who, text) {
    text = String(text || '').trim();
    if (!text) return;
    if (id === 'me') {
      if (recentHeard.some((x) => SetuAI.similar(x, text))) return; // স্পিকারের প্রতিধ্বনি
      const seg = 'm' + (++aiSeq);
      showCap('me', myName + ' (' + t('you') + ')', text, null, 'me|' + seg, true);
      socket.emit('speech', { text, final: true, seg });
    } else {
      if (socket.recentTo(id).some((x) => SetuAI.similar(x, text))) return; // ওর ফোনের স্পিকার থেকে ফেরত আসা শব্দ
      socket.speechAs(id, text, ++aiSeq);
    }
  }
  const recentHeard = [];
  // নিজের মাইক: অনুবাদের কণ্ঠ বাজার সময় বা অন্য কেউ বলার সময় শোনা বন্ধ (প্রতিধ্বনি ঠেকাতে)
  setInterval(() => {
    const me1 = aiL.get('me'); if (!me1) return;
    let other = false; aiL.forEach((l, id) => { if (id !== 'me' && l.active) other = true; });
    me1.paused = dictating; // অনুবাদের কণ্ঠ বাজলেও শোনা চলবে — প্রতিধ্বনি লেখা মিলিয়ে বাদ দেওয়া হয়
    void other;
  }, 120);

  // ---------- কথা বলার ইন্ডিকেটর ----------
  let actx = null;
  const levels = new Map();
  function watchLevel(id, stream) {
    try {
      if (!stream || !stream.getAudioTracks().length) return;
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
      const src = actx.createMediaStreamSource(new MediaStream(stream.getAudioTracks()));
      const an = actx.createAnalyser(); an.fftSize = 512;
      src.connect(an);
      levels.set(id, { an, buf: new Uint8Array(an.fftSize) });
    } catch (e) {}
  }
  setInterval(() => {
    levels.forEach((l, id) => {
      l.an.getByteTimeDomainData(l.buf);
      let s = 0; for (let i = 0; i < l.buf.length; i++) { const v = (l.buf[i] - 128) / 128; s += v * v; }
      const e = earLast[id];
      const on = Math.sqrt(s / l.buf.length) > 0.04 || !!(e && Date.now() - e.t < 450 && e.lvl > 0.02);
      const tl = tiles.get(id); if (tl) tl.el.classList.toggle('speaking', on);
    });
  }, 180);

  // ---------- কন্ট্রোল ----------
  async function toggleMic() {
    if (roomSet.lockMic && !isHost() && !(micTrack && micTrack.enabled)) return toast(t('micLocked'));
    if (!micTrack) {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
        micTrack = s.getAudioTracks()[0]; localStream.addTrack(micTrack); replaceAll('audio', micTrack); watchLevel('me', localStream);
      } catch (e) { return toast(t('noMedia')); }
      prefMic = true;
    } else prefMic = !micTrack.enabled;
    micTrack.enabled = prefMic;
    sendUpdate({ mic: prefMic });
    if (prefMic) startRec(); else stopRec();
    renderBar(); updateTile('me');
  }
  async function toggleCam() {
    if (!camTrack) {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 24, max: 30 }, facingMode: 'user' } });
        camTrack = s.getVideoTracks()[0]; localStream.addTrack(camTrack);
        if (!screenTrack) { replaceAll('video', camTrack); tiles.get('me').video.srcObject = new MediaStream([camTrack]); }
      } catch (e) { return toast(t('noMedia')); }
      prefCam = true;
    } else prefCam = !camTrack.enabled;
    camTrack.enabled = prefCam;
    sendUpdate({ cam: prefCam });
    renderBar(); updateTile('me');
  }
  // অ্যাপে (APK): Android-এর স্ক্রিন-ক্যাপচার থেকে ছবি এনে ভিডিও বানানো
  let scrCanvas = null, scrCtx = null, scrImg = null, nativeScreen = false;
  window.__setuFrame = (b64, w, h) => {
    if (!nativeScreen) return;
    if (!scrCanvas) {
      scrCanvas = document.createElement('canvas'); scrCanvas.width = w; scrCanvas.height = h;
      scrCtx = scrCanvas.getContext('2d'); scrImg = new Image();
      scrImg.onload = () => { if (scrCanvas.width !== scrImg.width) { scrCanvas.width = scrImg.width; scrCanvas.height = scrImg.height; } scrCtx.drawImage(scrImg, 0, 0); };
      const tr = scrCanvas.captureStream(10).getVideoTracks()[0];
      screenTrack = tr;
      replaceAll('video', screenTrack);
      tiles.get('me') && (tiles.get('me').video.srcObject = new MediaStream([screenTrack]));
      sendUpdate({ screen: true });
      renderBar(); updateTile('me');
      toast(t('screenOn'));
    }
    scrImg.src = 'data:image/jpeg;base64,' + b64;
  };
  window.__setuScreenStop = () => { if (nativeScreen) { nativeScreen = false; stopScreen(); } };
  async function toggleScreen() {
    if (screenTrack) { if (nativeScreen) { nativeScreen = false; try { SetuNative.stopScreen(); } catch (e) {} } return stopScreen(); }
    if (window.SetuNative && SetuNative.startScreen) {
      nativeScreen = true; scrCanvas = null;
      try { SetuNative.startScreen(); } catch (e) { nativeScreen = false; toast(t('noScreen')); }
      return;
    }
    if (!navigator.mediaDevices.getDisplayMedia) return toast(t('noScreen'));
    try {
      const s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 15 }, audio: false });
      screenTrack = s.getVideoTracks()[0];
      screenTrack.onended = () => stopScreen();
      replaceAll('video', screenTrack);
      tiles.get('me').video.srcObject = new MediaStream([screenTrack]);
      sendUpdate({ screen: true });
      renderBar(); updateTile('me');
    } catch (e) {}
  }
  function stopScreen(silent) {
    if (!screenTrack) return;
    screenTrack.onended = null; screenTrack.stop(); screenTrack = null; scrCanvas = null;
    if (nativeScreen) { nativeScreen = false; try { SetuNative.stopScreen(); } catch (e) {} }
    if (!silent) {
      replaceAll('video', camTrack || null);
      if (tiles.get('me')) tiles.get('me').video.srcObject = new MediaStream(camTrack ? [camTrack] : []);
      sendUpdate({ screen: false });
      renderBar(); updateTile('me');
    }
  }
  function toggleHand() {
    if (!me) return;
    me.hand = !me.hand;
    if (me.hand) chime();
    sendUpdate({ hand: me.hand });
    renderBar(); updateTile('me');
  }

  // ---------- রেকর্ড ----------
  let recorder = null, recStart = 0, recTimer = null;
  async function toggleRecord() {
    if (recorder) { recorder.stop(); return; }
    if (!navigator.mediaDevices.getDisplayMedia || !window.MediaRecorder) return toast(t('noRecord'), 4000);
    let disp;
    try { disp = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: true, preferCurrentTab: true, selfBrowserSurface: 'include' }); }
    catch (e) { return; }
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    const dest = ac.createMediaStreamDestination();
    const addSrc = (tracks) => { if (tracks.length) ac.createMediaStreamSource(new MediaStream(tracks)).connect(dest); };
    const tabAudio = disp.getAudioTracks();
    addSrc(tabAudio);
    if (micTrack) addSrc([micTrack]);
    if (!tabAudio.length) peers.forEach((p) => addSrc(p.stream.getAudioTracks()));
    const mix = new MediaStream([...disp.getVideoTracks(), ...dest.stream.getAudioTracks()]);
    const mime = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'].find((m) => MediaRecorder.isTypeSupported(m)) || '';
    const chunks = [];
    recorder = new MediaRecorder(mix, mime ? { mimeType: mime } : undefined);
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = () => {
      disp.getTracks().forEach((x) => x.stop()); ac.close().catch(() => {});
      const blob = new Blob(chunks, { type: recorder.mimeType || 'video/webm' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'SetuMeet-' + roomId + '-' + new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-') + (blob.type.includes('mp4') ? '.mp4' : '.webm');
      document.body.appendChild(a); a.click(); a.remove();
      recorder = null; clearInterval(recTimer); $('#recBadge').innerHTML = '';
      toast(t('saved')); renderBar();
    };
    disp.getVideoTracks()[0].onended = () => recorder && recorder.state !== 'inactive' && recorder.stop();
    recorder.start(1000);
    recStart = Date.now();
    recTimer = setInterval(() => {
      const s = Math.floor((Date.now() - recStart) / 1000);
      $('#recBadge').innerHTML = `<span class="recdot">${esc(t('recording'))} ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}</span>`;
    }, 500);
    renderBar();
  }

  // ================= লাইভ কথা → লেখা → অনুবাদ =================
  let rec = null, recOn = false, recPaused = false, seg = 0, lastInterim = 0, srWarned = false;
  function startRec() {
    if (roomSet.aiStt) return; // হোস্টের AI এই কাজ করছে
    if (!SR || !inCall || !micTrack || !micTrack.enabled) return;
    if (ANDROID_WEB && !srAllowed()) return; // মাইক দখল হবে — আসল কণ্ঠ যাওয়া বেশি জরুরি
    recOn = true;
    if (rec) return;
    rec = new SR();
    rec.lang = langInfo(myLang).sr;
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const txt = r[0].transcript.trim();
        if (!txt) continue;
        if (r.isFinal) {
          socket.emit('speech', { text: txt, final: true, seg: String(seg), nv: ANDROID_WEB ? 1 : 0 });
          showCap('me', myName + ' (' + t('you') + ')', txt, null, 'me|' + seg, true);
          seg++;
        } else interim += txt + ' ';
      }
      interim = interim.trim();
      if (interim) {
        showCap('me', myName + ' (' + t('you') + ')', interim, null, 'me|' + seg, false);
        if (Date.now() - lastInterim > 700) { lastInterim = Date.now(); socket.emit('speech', { text: interim, final: false, seg: String(seg) }); }
      }
    };
    rec.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { recOn = false; if (!srWarned) { srWarned = true; toast(t('noSpeech'), 5000); } }
      if (e.error === 'audio-capture' && !srWarned) { srWarned = true; toast(t('noSpeech'), 5000); }
    };
    rec.onend = () => {
      rec = null;
      if (recOn && !recPaused && inCall) setTimeout(startRec, 80);
    };
    try { rec.start(); } catch (e) { rec = null; }
  }
  // অন্য ভাষার কেউ কলে থাকলে তবেই ফোনের কথা-শোনা চালু (অনুবাদ লাগবে)।
  // তখন মাইক দখল হয় — তাই একই ভাষার লোকেরা আমার কথা কণ্ঠে (লেখা থেকে) শুনবে (nv)।
  // সবাই এক ভাষার হলে চালু হয় না — আসল কণ্ঠই যায়।
  function srAllowed() {
    const others = [...parts.values()].filter((p) => p.mode === 'call');
    return others.some((p) => !sameLang(p.lang, myLang));
  }
  setInterval(() => {
    if (!ANDROID_WEB || !inCall || roomSet.aiStt || !micTrack || !micTrack.enabled || dictating) return;
    const ok = srAllowed();
    if (ok && !rec && !recPaused) startRec();
    else if (!ok && rec) { recOn = false; try { rec.stop(); } catch (e) {} }
  }, 2500);
  function stopRec() { recOn = false; if (rec) { try { rec.stop(); } catch (e) {} } }
  function pauseRec(p) {
    if (set.headphones) return;
    recPaused = p;
    if (p) { if (rec) try { rec.stop(); } catch (e) {} }
    else if (recOn) startRec();
  }

  // হোস্টের দিক থেকে অনুবাদ না হয়ে এলে — নিজেই অনুবাদ করে নেয়
  const sameLang = (a, b) => String(a || '').split('-')[0].toLowerCase() === String(b || '').split('-')[0].toLowerCase();
  async function ensureTr(d) {
    if (!d || d.same || sameLang(d.srcLang, myLang) || d.text !== d.original) return d;
    try { const tx = await setuTranslate(d.original, d.srcLang, myLang); if (tx) d.text = tx; } catch (e) {}
    return d;
  }
  async function onSpeech(d0) {
    const d = d0.final ? await ensureTr(d0) : d0;
    if (d.final) { recentHeard.push(d.text, d.original); while (recentHeard.length > 16) recentHeard.shift(); }
    if (inCall) {
      if (set.captions) showCap(d.from, d.name, d.text, d.same ? null : d.original, d.from + '|' + d.seg, d.final);
      // একই ভাষা হলেও: ওর আসল কণ্ঠ আসতে পারছে না (ওর ফোনের মাইক কথা-লেখায় ব্যস্ত) → কণ্ঠে বলে দেওয়া
      if (d.final && (!d.same || d.nv) && !set.original) speak(d);
    } else if (d.final) addMsg({ id: 'v' + d.from + d.seg, from: d.from, name: d.name, text: d.text, original: d.original, srcLang: d.srcLang, time: Date.now(), voice: true });
  }

  const capEls = new Map();
  function showCap(from, name, text, original, key, final) {
    if (!set.captions || !inCall) return;
    const box = $('#caps');
    let el = capEls.get(key);
    if (!el) {
      el = document.createElement('div'); el.className = 'cap';
      el.innerHTML = '<b></b><span class="tx"></span><span class="og"></span>';
      box.appendChild(el); capEls.set(key, el);
      while (box.children.length > 3) { const f = box.firstChild; for (const [k, v] of capEls) if (v === f) capEls.delete(k); f.remove(); }
    }
    el.classList.toggle('interim', !final);
    el.querySelector('b').textContent = name;
    el.querySelector('.tx').textContent = text;
    el.querySelector('.og').textContent = original && original !== text ? original : '';
    clearTimeout(el._t);
    el._t = setTimeout(() => { el.remove(); capEls.delete(key); }, final ? 7000 : 12000);
  }

  // ---------- অনুবাদ করা কথা ভয়েসে বলা ----------
  const queue = [];
  let speaking = false, curAudio = null;
  // স্পিকার বাটন: শুধু আমার ফোনে সবার শব্দ বন্ধ/চালু — অন্যদের উপর কোনো প্রভাব নেই
  function applyOut() {
    tiles.forEach((tl, id) => { if (id !== 'me') tl.video.muted = ELMUTE || outMuted; });
    syncOut(); earSync();
    if (outMuted) { queue.length = 0; if (curAudio) try { curAudio.pause(); } catch (e) {} try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch (e) {} }
    renderSpk();
  }
  function renderSpk() {
    let b = document.getElementById('bSpk');
    if (!b) {
      const st = document.getElementById('stage'); if (!st) return;
      b = document.createElement('button'); b.id = 'bSpk'; b.className = 'spkbtn';
      b.onclick = () => { outMuted = !outMuted; applyOut(); toast(t(outMuted ? 'spkOff' : 'spkOn'), 1800); };
      st.appendChild(b);
    }
    b.classList.toggle('off', outMuted);
    b.classList.toggle('hidden', !inCall);
    b.innerHTML = icon(outMuted ? 'volOff' : 'vol');
    b.title = t(outMuted ? 'spkOff' : 'spkOn');
  }
  const ttsUrl = (code, q) => 'https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=' + encodeURIComponent(code) + '&total=1&idx=0&textlen=' + q.length + '&q=' + encodeURIComponent(q);
  function speak(d) {
    if (outMuted) return; // স্পিকার বন্ধ — অনুবাদ লেখায় দেখাবে, শব্দে না
    const L = langInfo(myLang);
    const parts = splitText(d.text, 180);
    // আগেভাগেই কণ্ঠ ডাউনলোড শুরু — বাজানোর সময় দেরি হয় না
    // ১) Microsoft neural কণ্ঠ — বক্তা ছেলে হলে ছেলে কণ্ঠ, মেয়ে হলে মেয়ে কণ্ঠ (আগেভাগে তৈরি শুরু)
    const voice = d.gender === 'm' ? L.m : L.f;
    const edge = window.SetuEdge && SetuEdge.ok() ? SetuEdge.synth(d.text, voice).catch(() => null) : Promise.resolve(null);
    queue.push({ text: d.text, gender: d.gender, from: d.from, sr: L.sr, parts, edge, audios: null });
    while (queue.length > 14) queue.shift();
    if (!speaking) nextSpeak();
  }
  function duck(from, on) {
    const tl = tiles.get(from);
    if (!tl) return;
    tl.video.volume = on ? 0.05 : 1;
    tl.video.muted = from === 'me' || ELMUTE || outMuted;
    if (on) ducked.add(from); else ducked.delete(from);
    syncOut(); earSync();
    tl.el.classList.toggle('tts', on);
  }
  let ttsSeq = 0;
  const ttsWait = {};
  window.__setuTTSDone = (id) => { const f = ttsWait[id]; delete ttsWait[id]; if (f) f(); };
  function pickVoice(lang, gender) {
    try {
      const vs = speechSynthesis.getVoices().filter((v) => v.lang && v.lang.replace('_', '-').toLowerCase().startsWith(lang.split('-')[0].toLowerCase()));
      if (!vs.length) return null;
      const exact = vs.filter((v) => v.lang.replace('_', '-').toLowerCase() === lang.toLowerCase());
      const list = exact.length ? exact : vs;
      const g = list.find((v) => (gender === 'm' ? /male|man|guy/i : /female|woman/i).test(v.name) && !(gender === 'm' && /female/i.test(v.name)));
      return g || list.find((v) => /google|natural|neural/i.test(v.name)) || list[0];
    } catch (e) { return null; }
  }
  function nextSpeak() {
    const it = queue.shift();
    if (!it) { speaking = false; pauseRec(false); return; }
    speaking = true;
    pauseRec(true);
    duck(it.from, true);
    let done = false;
    const finish = () => {
      if (done) return; done = true; clearTimeout(guard);
      if (!queue.length || queue[0].from !== it.from) duck(it.from, false);
      nextSpeak();
    };
    const guard = setTimeout(finish, Math.min(15000, 2500 + String(it.text).length * 110)); // কোনো কারণে আটকে গেলে বেশিক্ষণ না
    const L = langInfo(myLang);
    const fallback = () => { if (!done) speakLocal(it, finish); };
    const male = it.gender === 'm';
    (it.edge || Promise.resolve(null)).then((url) => {
      if (done) return;
      if (url) {
        const a = new Audio(url); curAudio = a;
        if (it.from === 'diag') $('#diagOut').textContent += '  · Microsoft ' + (male ? '♂' : '♀');
        a.onended = () => { URL.revokeObjectURL(url); finish(); };
        a.onerror = () => googleTTS();
        a.play().catch(() => googleTTS());
      } else googleTTS();
    });
    // ২) না হলে Google-এর কণ্ঠ (ছেলে হলে একটু ভারী করে)
    function googleTTS() {
    if (it.from === 'diag' && $('#diagOut')) $('#diagOut').textContent += '  · Google';
    const parts = it.parts || splitText(it.text, 180);
    const audios = parts.map((q) => { const a = new Audio(); a.src = ttsUrl(L.code, q); return a; });
    let k = 0;
    const playPart = () => {
      if (done) return;
      if (k >= audios.length) return finish();
      const a = audios[k++];
      curAudio = a;
      a.onended = playPart;
      a.onerror = () => (k === 1 ? fallback() : playPart());
      try { if (male) { a.preservesPitch = false; a.mozPreservesPitch = false; a.webkitPreservesPitch = false; a.playbackRate = 0.88; } else a.playbackRate = 1.15; } catch (e) {}
      a.play().catch(() => (k === 1 ? fallback() : playPart()));
    };
    playPart();
    }
  }
  function splitText(text, max) {
    const out = []; let cur = '';
    for (const w of String(text).split(/(?<=[।.!?,;:،。！？\s])/)) {
      if ((cur + w).length > max && cur) { out.push(cur.trim()); cur = ''; }
      cur += w;
      while (cur.length > max) { out.push(cur.slice(0, max)); cur = cur.slice(max); }
    }
    if (cur.trim()) out.push(cur.trim());
    return out.length ? out : [String(text).slice(0, max)];
  }
  // ২) Google কণ্ঠ না চললে: ফোনের নিজের কণ্ঠ
  function speakLocal(it, finish) {
    if (window.SetuNative && SetuNative.speak) {
      const id = 's' + (++ttsSeq);
      ttsWait[id] = finish;
      try { SetuNative.speak(id, it.text, it.sr, it.gender || 'f'); } catch (e) { finish(); }
      return;
    }
    if (!window.speechSynthesis) return finish();
    const u = new SpeechSynthesisUtterance(it.text);
    u.lang = it.sr; u.rate = 1.1;
    const v = pickVoice(it.sr, it.gender);
    if (v) u.voice = v;
    u.onend = finish; u.onerror = finish;
    speechSynthesis.speak(u);
  }

  // ================= চ্যাট =================
  function sendChat() {
    const ta = $('#msgIn');
    const text = ta.value.trim();
    if (!text || !socket) return;
    const id = socket.id + '-' + Date.now();
    addMsg({ id, from: socket.id, name: myName, text, original: text, srcLang: myLang, time: Date.now() });
    socket.emit('chat', { text, id });
    ta.value = ''; autoGrow();
  }
  async function onChat(m) { if (socket && m.from !== socket.id) await ensureTr(m); addMsg(m); }
  // ---------- চ্যাট: ছবি, এক জনের পরপর মেসেজ একসাথে, "পাঠানো হয়েছে" টিক, কেউ লিখছে… ----------
  let lastFrom = null, lastAt = 0;
  const nearBottom = () => { const b = $('#sideBody'); return b.scrollHeight - b.scrollTop - b.clientHeight < 120; };
  function toBottom(force) {
    const b = $('#sideBody');
    if (force || nearBottom()) { b.scrollTo({ top: b.scrollHeight, behavior: 'smooth' }); $('#newPill').classList.add('hidden'); }
    else $('#newPill').classList.remove('hidden');
  }
  function addMsg(m) {
    const mine = socket && m.from === socket.id;
    if (shownMsg.has(m.id)) {
      if (mine) { const old = document.querySelector('.msg[data-id="' + CSS.escape(m.id) + '"]'); if (old) old.classList.add('sent'); }
      return;
    }
    shownMsg.add(m.id);
    $('#emptyChat') && $('#emptyChat').remove();
    const translated = !mine && langInfo(m.srcLang).code.split('-')[0] !== myLang.split('-')[0] && m.original !== m.text;
    const grouped = lastFrom === m.from + (m.voice ? 'v' : '') && m.time - lastAt < 120000;
    lastFrom = m.from + (m.voice ? 'v' : ''); lastAt = m.time;
    const p = mine ? null : parts.get(m.from);
    const el = document.createElement('div');
    el.dataset.id = m.id;
    el.className = 'msg' + (mine ? ' mine' : '') + (m.voice ? ' voice' : '') + (grouped ? ' grouped' : '');
    const tm = new Date(m.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    el.innerHTML = (mine ? '' : `<div class="mav av">${avInner(m.name, p && p.photo)}</div>`)
      + `<div class="mcol">`
      + (grouped ? '' : `<div class="who">${mine ? '' : '<b>' + esc(m.name) + '</b>'}${m.voice ? '<span class="vtag">' + icon('mic') + esc(t('spoke')) + '</span>' : ''}</div>`)
      + `<div class="bub"><span class="tx">${esc(m.text)}</span><span class="og hidden">${esc(m.original)}</span>`
      + `<span class="mt">${tm}${mine ? '<i class="tick">' + icon('check') + '</i>' : ''}</span></div>`
      + (translated ? `<div class="meta"><span class="tchip">${icon('globe')}${esc(langInfo(m.srcLang).name)} → ${esc(langInfo(myLang).name)}</span><button>${esc(t('showOriginal'))}</button></div>` : '')
      + `</div>`;
    if (translated) {
      const btn = el.querySelector('.meta button');
      btn.onclick = () => {
        const og = el.querySelector('.og');
        og.classList.toggle('hidden');
        btn.textContent = og.classList.contains('hidden') ? t('showOriginal') : t('hideOriginal');
      };
    }
    $('#msgs').appendChild(el);
    hideTyping(m.from);
    toBottom(mine);
    if (!mine && sideMode !== 'chat') { unread++; renderBar(); beep(520); }
  }
  function addSys(s) {
    const el = document.createElement('div'); el.className = 'sys'; el.textContent = s;
    $('#msgs').appendChild(el);
    lastFrom = null;
    toBottom(false);
  }
  // কেউ লিখছে…
  const typers = new Map();
  function renderTyping() {
    const names = [...typers.values()].map((x) => x.name);
    const el = $('#typing');
    if (!names.length) { el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    el.innerHTML = '<span class="dots"><i></i><i></i><i></i></span>' + esc(names.slice(0, 2).join(', ')) + (names.length > 2 ? ' +' + (names.length - 2) : '') + ' ' + esc(t('typing'));
  }
  function hideTyping(id) { const x = typers.get(id); if (x) { clearTimeout(x.t); typers.delete(id); renderTyping(); } }
  function onTyping(d) {
    if (!d || !d.from || (socket && d.from === socket.id)) return;
    const old = typers.get(d.from); if (old) clearTimeout(old.t);
    typers.set(d.from, { name: d.name, t: setTimeout(() => hideTyping(d.from), 3500) });
    renderTyping();
  }
  let lastTypingSent = 0;
  const autoGrow = () => { const ta = $('#msgIn'); ta.style.height = 'auto'; ta.style.height = Math.min(120, ta.scrollHeight) + 'px'; };
  $('#msgIn').oninput = () => {
    autoGrow();
    $('#sendBtn').classList.toggle('ready', !!$('#msgIn').value.trim());
    if (socket && $('#msgIn').value.trim() && Date.now() - lastTypingSent > 2500) { lastTypingSent = Date.now(); socket.emit('typing', 1); }
  };
  $('#msgIn').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && window.innerWidth > 860) { e.preventDefault(); sendChat(); } };
  $('#sendBtn').onclick = () => { sendChat(); $('#sendBtn').classList.remove('ready'); $('#msgIn').focus(); };
  $('#newPill').onclick = () => toBottom(true);
  $('#sideBody').addEventListener('scroll', () => { if (nearBottom()) $('#newPill').classList.add('hidden'); });

  // বলে লেখা (চ্যাটে ভয়েস টাইপিং)
  // AI চালু থাকলে: নিজের মাইকের শব্দ রেকর্ড → AI লেখে (কলের সাথে মাইক নিয়ে টানাটানি নেই)
  let dict = null, dictL = null, dictStream = null, dictOwn = false, sttWait = {}, sttSeq = 0;
  const dBtn = $('#dictate');
  function dictUI(state) {
    dBtn.classList.toggle('listening', state === 'listen');
    dBtn.classList.toggle('busy', state === 'busy');
    dBtn.innerHTML = state === 'busy' ? '<span class="dspin"></span>' : icon('mic');
  }
  function dictStop() {
    if (dictL) { dictL.stop(); dictL = null; }
    if (dictStream && dictOwn) dictStream.getTracks().forEach((x) => x.stop());
    dictStream = null; dictating = false;
  }
  async function dictAI() {
    if (dictL) { dictL.flush(); return; }
    try {
      if (micTrack && localStream) { const c = micTrack.clone(); c.enabled = true; dictStream = new MediaStream([c]); dictOwn = true; }
      else { dictStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); dictOwn = true; }
    } catch (e) { return toast(t('noMedia')); }
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
    dictating = true; dictUI('listen');
    toast(t('dictHint'), 3500);
    const timeout = setTimeout(() => dictL && dictL.flush(), 30000);
    let got = false;
    dictL = new SetuAI.Listener(actx, dictStream, async (b64) => {
      if (got) return; got = true; clearTimeout(timeout);
      dictStop(); dictUI('busy');
      try {
        const text = await sttAny(b64);
        if (text) { const ta = $('#msgIn'); ta.value = (ta.value ? ta.value + ' ' : '') + text; autoGrow(); ta.focus(); }
        else toast(t('noVoiceHeard'));
      } catch (e) {
        const m = String(e.message || e);
        toast(m === 'limit' ? t('aiLimit') : m === 'badkey' ? t('aiBadKey') : t('dictFail'), 4000);
      }
      dictUI('idle');
    }, { endMs: 1300, maxMs: 30000, chunkMs: 999999, minLevel: 0.01 });
    // ৮ সেকেন্ডে কিছু না বললে বন্ধ
    setTimeout(() => { if (dictL && !dictL.active && !got) { dictStop(); dictUI('idle'); toast(t('noVoiceHeard')); } }, 8000);
  }
  // হোস্ট নিজে AI দিয়ে, গেস্ট হোস্টের কাছে পাঠিয়ে
  function sttAny(b64) {
    if (isHost() || !socket.id || socket.setAI) return SetuAI.stt(b64, myLang);
    return new Promise((res, rej) => {
      const sid = 'd' + (++sttSeq) + Date.now().toString(36);
      sttWait[sid] = { res, rej };
      const N = 40000, n = Math.ceil(b64.length / N);
      for (let i = 0; i < n; i++) socket.emit('stt', { sid, i, n, data: b64.slice(i * N, (i + 1) * N) });
      setTimeout(() => { if (sttWait[sid]) { delete sttWait[sid]; rej(new Error('timeout')); } }, 25000);
    });
  }
  function onSttResult(r) {
    const w = sttWait[r && r.sid]; if (!w) return; delete sttWait[r.sid];
    if (r.error) w.rej(new Error(r.error)); else w.res(r.text || '');
  }
  function dictSR() {
    if (dict) { dict.stop(); return; }
    pauseRec(true);
    dict = new SR();
    dict.lang = langInfo(myLang).sr; dict.interimResults = true; dict.continuous = false;
    const base = $('#msgIn').value ? $('#msgIn').value + ' ' : '';
    let heard = false;
    dict.onresult = (e) => { let s2 = ''; for (const r of e.results) s2 += r[0].transcript; heard = true; $('#msgIn').value = base + s2; autoGrow(); };
    dict.onerror = (e) => { if (e.error !== 'no-speech' && e.error !== 'aborted') toast(t('dictFail')); };
    dict.onend = () => { dict = null; dictUI('idle'); pauseRec(false); if (!heard) toast(t('noVoiceHeard')); };
    dictUI('listen');
    try { dict.start(); } catch (e) { dict = null; dictUI('idle'); }
  }
  dBtn.onclick = () => {
    if (dBtn.classList.contains('busy')) return;
    const aiReady = (isHost() && SetuAI.ready()) || (!isHost() && roomSet.aiStt);
    if (aiReady) return dictAI();
    // কলে থাকলে ফোনের মাইক-শোনা কাজ করে না — তাই AI না থাকলে জানিয়ে দেয়
    if (inCall && /Android|iPhone|iPad/i.test(navigator.userAgent)) return toast(t(isHost() ? 'aiNeedKey' : 'dictInCall'), 6000);
    if (!SR) return toast(t('noSpeech'));
    dictSR();
  };

  // ================= রিঅ্যাকশন =================
  function onReact(r) {
    const e = REACTS[r.type]; if (!e) return;
    if (inCall) {
      const el = document.createElement('div');
      el.className = 'fly';
      el.style.left = (10 + Math.random() * 75) + '%';
      el.innerHTML = e + `<small>${esc(r.name)}</small>`;
      $('#reactLayer').appendChild(el);
      setTimeout(() => el.remove(), 3100);
    } else addSys(r.name + ' ' + e);
  }
  $('#reactPop').onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    socket.emit('react', b.dataset.r);
  };

  // ================= সাইড প্যানেল =================
  function openSide(mode) {
    sideMode = mode;
    $('#side').classList.remove('hidden');
    $('#sideTitle').textContent = mode === 'chat' ? t('chat') : t('people');
    $('#msgs').classList.toggle('hidden', mode !== 'chat');
    $('#compose').classList.toggle('hidden', mode !== 'chat');
    $('#plist').classList.toggle('hidden', mode !== 'people');
    if (mode === 'chat') { unread = 0; setTimeout(() => ($('#sideBody').scrollTop = 1e9), 30); }
    renderPeople(); renderBar(); renderKnocks();
    setTimeout(layout, 50);
  }
  function closeSide() {
    if (!inCall) { openSide('chat'); return; }
    sideMode = null; $('#side').classList.add('hidden'); renderBar(); renderKnocks(); setTimeout(layout, 50);
  }
  $('#sideClose').onclick = closeSide;
  const toggleSide = (m) => (sideMode === m && inCall ? closeSide() : openSide(m));

  function renderPeople() {
    const list = [];
    if (me) list.push({ ...me, name: myName, lang: myLang, mic: inCall && !!(micTrack && micTrack.enabled), isMe: true });
    parts.forEach((p) => list.push(p));
    const H = isHost();
    let html = '';
    if (H) {
      html += `<div class="hostbox"><h4>${icon('shield')}${esc(t('hostControls'))}</h4>
        <button class="tg ${roomSet.lobby ? 'on' : ''}" data-h="lobby">${icon('lock')}<div><b>${esc(t('lobbyOpt'))}</b><small>${esc(t('lobbyDesc'))}</small></div><span class="chk"></span></button>
        <button class="tg ${roomSet.lockMic ? 'on' : ''}" data-h="lock-mic">${icon('micOff')}<div><b>${esc(t('lockMicOpt'))}</b><small>${esc(t('lockMicDesc'))}</small></div><span class="chk"></span></button>
        <div class="hb"><button class="btn ghost" data-h="mute-all">${icon('micOff')}${esc(t('muteAll'))}</button><button class="btn ghost" data-h="unban">${icon('block')}${esc(t('unbanAll'))}</button></div></div>`;
      if (lobby.length) html += `<div class="wl"><h5>${esc(t('waitingList'))} (${lobby.length})</h5>` + lobby.map((w) => `<div class="wr"><div class="av" style="width:34px;font-size:14px">${avInner(w.name, w.photo)}</div>
        <div class="inf"><b>${esc(w.name)}</b><span>${esc(langInfo(w.lang).name)}</span></div>
        <button class="mini" data-h="deny" data-t="${w.id}">${esc(t('deny'))}</button><button class="mini ok" data-h="admit" data-t="${w.id}">${esc(t('admit'))}</button></div>`).join('')
        + (lobby.length > 1 ? `<button class="mini ok" data-h="admit-all">${esc(t('admitAll'))}</button>` : '') + '</div>';
    }
    const nCall = list.filter((p) => p.mode === 'call').length;
    html += `<div class="sumline">${nCall} ${esc(t('inCallN'))} · ${list.length - nCall} ${esc(t('inChatN'))}</div>`;
    html += list.map((p) => `<div class="pr"><div class="av">${avInner(p.name, p.isMe ? myPhoto : p.photo)}</div>
      <div class="inf"><b>${esc(p.name)}${p.isMe ? ' (' + esc(t('you')) + ')' : ''}${p.host ? '<span class="tag">' + esc(t('host')) + '</span>' : ''}</b>
      <span>${esc(langInfo(p.lang).name)} · ${esc(p.mode === 'call' ? t('inCall') : t('inChat'))}</span></div>
      <div class="st">${p.hand ? '<span class="yl">' + icon('hand') + '</span>' : ''}${p.mode === 'call' ? icon(p.mic ? 'mic' : 'micOff') : icon('chat')}</div>
      ${H && !p.isMe && !p.host ? `<div class="hc">
        <button data-h="mute" data-t="${p.id}" title="${esc(t('muteP'))}">${icon('micOff')}</button>
        <button data-h="cam-off" data-t="${p.id}" title="${esc(t('camOffP'))}">${icon('camOff')}</button>
        <button class="danger" data-h="kick" data-t="${p.id}" title="${esc(t('kickP'))}">${icon('kick')}</button>
        <button class="danger" data-h="ban" data-t="${p.id}" title="${esc(t('banP'))}">${icon('block')}</button></div>` : ''}</div>`).join('');
    $('#plist').innerHTML = html;
    renderCount();
  }
  $('#plist').onclick = (e) => {
    const b = e.target.closest('[data-h]'); if (!b) return;
    const a = b.dataset.h, tg = b.dataset.t;
    if (a === 'lobby') return hostDo('lobby', null, !roomSet.lobby);
    if (a === 'lock-mic') return hostDo('lock-mic', null, !roomSet.lockMic);
    if ((a === 'kick' || a === 'ban')) {
      const p = parts.get(tg);
      if (!confirmBox(b, a)) return;
      hostDo(a, tg);
      if (p) toast(p.name + ' · ' + t(a === 'ban' ? 'bannedOk' : 'removedOk'));
      return;
    }
    hostDo(a, tg);
    if (a === 'mute-all') toast(t('allMuted'));
  };
  // ভুল করে চাপ পড়া ঠেকাতে: প্রথম চাপে লাল হয়, ৩ সেকেন্ডের মধ্যে আবার চাপলে কাজ হয়
  function confirmBox(btn, a) {
    if (btn.dataset.sure) return true;
    btn.dataset.sure = '1'; btn.style.background = 'var(--red)'; btn.style.color = '#fff';
    toast(t(a === 'ban' ? 'banP' : 'kickP') + '?');
    setTimeout(() => { delete btn.dataset.sure; btn.style.background = ''; btn.style.color = ''; }, 3000);
    return false;
  }
  function renderCount() {
    const n = parts.size + 1;
    $('#chCount').textContent = n + ' ' + t('participants') + ' · ' + roomId;
    renderSpk();
    $('#callHead').innerHTML = `<b>Setu Meet</b><span>${n} ${esc(t('participants'))}</span>` + (roomSet.aiStt ? `<i>${icon('ai')}AI</i>` : '');
    const lb = isHost() && lobby.length;
    const cnt = lb ? `<span class="cnt" style="background:var(--yel);color:#000">${lobby.length}</span>` : n > 1 ? `<span class="cnt">${n}</span>` : '';
    $('#bPeople').innerHTML = icon('people') + cnt;
    $('#chPeople').innerHTML = icon('people') + cnt;
  }

  // ================= বার রেন্ডার =================
  function renderBar() {
    const micOn = !!(micTrack && micTrack.enabled), camOn = !!(camTrack && camTrack.enabled);
    $('#bMic').innerHTML = icon(micOn ? 'mic' : 'micOff'); $('#bMic').classList.toggle('off', !micOn);
    $('#bMic').classList.toggle('locked', roomSet.lockMic && !isHost());
    $('#bCam').innerHTML = icon(camOn ? 'cam' : 'camOff'); $('#bCam').classList.toggle('off', !camOn);
    $('#bCC').classList.toggle('on', set.captions);
    $('#bScreen').classList.toggle('on', !!screenTrack);
    $('#bScreen').title = t(screenTrack ? 'stopScreen' : 'screen');
    $('#bHand').classList.toggle('on', !!(me && me.hand));
    const cnt = unread ? `<span class="cnt">${unread}</span>` : '';
    $('#bChat').innerHTML = icon('chat') + cnt; $('#bChat').classList.toggle('on', sideMode === 'chat');
    $('#bChatM').innerHTML = icon('chat') + cnt;
    $('#bPeople').classList.toggle('on', sideMode === 'people');
    renderCount();
  }
  function renderRoom() {
    $('#room').classList.toggle('chatmode', !inCall);
    renderBar(); renderAlone(); applyI18n($('#room'));
  }
  setInterval(() => ($('#clock').textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })), 1000);

  // ================= মেনু (আরও) =================
  function openMore(anchorRight) {
    const pop = $('#morePop');
    const items = [];
    if (inCall) {
      items.push(['screen', 'screen', screenTrack ? t('stopScreen') : t('screen'), toggleScreen]);
      items.push(['hand', 'hand', me && me.hand ? t('lowerHand') : t('hand'), toggleHand]);
      items.push(['rec', 'rec', recorder ? t('stopRecord') : t('record'), toggleRecord]);
      items.push(['cc', 'cc', t('captions'), () => { set.captions = !set.captions; if (!set.captions) $('#caps').innerHTML = ''; }, set.captions]);
      items.push(['ear', 'ear', t('original'), () => { set.original = !set.original; if (set.original) { queue.length = 0; try { curAudio && curAudio.pause(); speechSynthesis.cancel(); } catch (e) {} } }, set.original]);
      items.push(['headset', 'headset', t('headphones'), () => { set.headphones = !set.headphones; }, set.headphones]);
      items.push(['people', 'people', t('people'), () => openSide('people')]);
      items.push(['back', 'chat', t('backToChat'), leaveCall]);
    }
    if (isHost()) items.unshift(['shield', 'shield', t('hostControls'), () => openSide('people')]);
    if (isHost()) items.push(['ai', 'ai', t('aiTitle') + (SetuAI.hasKey() ? ' ✓' : ''), openAIModal]);
    if (window.SetuNative && SetuNative.setRoute) items.push(['vol', 'headset', t('outTitle') + ': ' + t('out_' + (outRoute === 'auto' ? 'auto' : outRoute)), openRoute]);
    items.push(['diag', 'cc', t('dgTitle'), openDiag]);
    items.push(['globe', 'globe', t('changeLang') + ' · ' + langInfo(myLang).name, openLangModal]);
    items.push(['link', 'copy', t('copy'), copyLink]);
    items.push(['shareI', 'shareI', t('share'), shareLink]);
    pop.innerHTML = items.map((it, i) => `<button data-i="${i}" class="${it[4] ? 'on' : ''}">${icon(it[0])}<span>${esc(it[2])}</span>${it.length > 4 ? '<span class="chk"></span>' : ''}</button>`).join('');
    pop.onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const it = items[+b.dataset.i];
      pop.classList.add('hidden');
      it[3](); renderBar();
    };
    pop.style.bottom = inCall ? '76px' : 'auto';
    pop.style.top = inCall ? 'auto' : '64px';
    pop.classList.remove('hidden');
    $('#reactPop').classList.add('hidden');
  }
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#morePop,#bMore,#chMore')) $('#morePop').classList.add('hidden');
    if (!e.target.closest('#reactPop,#bReact')) $('#reactPop').classList.add('hidden');
  });

  async function copyLink() { if (await copyText(LINK)) toast(t('copied')); }
  async function shareLink() {
    if (window.SetuNative) return SetuNative.share(t('shareText'), LINK);
    if (navigator.share) { try { await navigator.share({ title: 'Setu Meet', text: t('shareText'), url: LINK }); } catch (e) {} }
    else copyLink();
  }

  // AI কথা-অনুবাদ সেটিং (Gemini key)
  function openAIModal() {
    $('#aiModal').classList.remove('hidden');
    $('#aiKey').value = SetuAI.getKey();
    $('#aiState').textContent = SetuAI.hasKey() ? t('aiOn') : SetuAI.nativeOK() ? t('aiNoKeyOk') : '';
  }
  $('#aiClose').onclick = () => $('#aiModal').classList.add('hidden');
  $('#aiSave').onclick = () => {
    const k = $('#aiKey').value.trim();
    SetuAI.setKey(k);
    $('#aiModal').classList.add('hidden');
    if (socket && socket.setAI) socket.setAI(SetuAI.ready());
    aiRefresh();
    toast(k ? t('aiSaved') : t('aiRemoved'));
  };

  // ================= শব্দ কোথায় বাজবে (অ্যাপে) =================
  let outRoute = localStorage.getItem('setu_route') || 'auto', outActual = '';
  window.__setuRoute = (r, actual) => { outActual = actual; renderDiag(); };
  function setRoute(r) { outRoute = r; localStorage.setItem('setu_route', r); try { SetuNative.setRoute(r); } catch (e) {} toast(t('outTitle') + ': ' + t('out_' + r)); }
  if (window.SetuNative && SetuNative.setRoute) try { SetuNative.setRoute(outRoute); } catch (e) {}
  function openRoute() {
    const pop = $('#morePop');
    const opts = ['speaker', 'earpiece', 'bt', 'auto'];
    pop.innerHTML = opts.map((r) => `<button data-r="${r}" class="${outRoute === r ? 'on' : ''}">${icon(r === 'speaker' ? 'vol' : r === 'bt' ? 'headset' : r === 'earpiece' ? 'phone' : 'ai')}<span>${esc(t('out_' + r))}</span><span class="chk"></span></button>`).join('');
    pop.onclick = (e) => { const b = e.target.closest('button'); if (!b) return; pop.classList.add('hidden'); setRoute(b.dataset.r); };
    setTimeout(() => pop.classList.remove('hidden'), 0);
  }

  // ================= সংযোগ ও শব্দ পরীক্ষা =================
  let diagOpen = false;
  function lvl(id) {
    const l = levels.get(id); if (!l) return 0;
    const buf = new Float32Array(l.an.fftSize); l.an.getFloatTimeDomainData(buf);
    let p = 0; for (const x of buf) p = Math.max(p, Math.abs(x)); return Math.min(1, p * 3);
  }
  function renderDiag() {
    if (!diagOpen) return;
    const bar = (v) => `<span class="lv"><i style="width:${Math.round(v * 100)}%"></i></span>`;
    const aiMode = !inCall ? '—' : roomSet.aiStt ? (SetuAI.hasKey() && isHost() ? t('dgAiGemini') : t('dgAiHost')) : t('dgAiOwn');
    let h = `<div class="dg-row me"><b>${esc(myName)} (${esc(t('you'))})</b><span>${esc(langInfo(myLang).name)}</span>`
      + `<span class="st ${micTrack && micTrack.enabled ? 'ok' : 'bad'}">${esc(micTrack ? (micTrack.enabled ? t('dgMicOn') : t('dgMicOff')) : t('dgNoMic'))}</span>${bar(micTrack && micTrack.enabled ? lvl('me') : 0)}</div>`;
    parts.forEach((p, id) => {
      if (p.mode !== 'call') { h += `<div class="dg-row"><b>${esc(p.name)}</b><span>${esc(langInfo(p.lang).name)}</span><span class="st">${esc(t('inChat'))}</span></div>`; return; }
      const peer = peers.get(id);
      const st = !peer ? ['wait', t('dgWait')] : relayIn.has(id) ? ['ok', t('dgRelay')] : peer.pc.connectionState === 'connected' ? ['ok', t('dgDirect')] : ['wait', t('dgWait')];
      const same = langInfo(p.lang).code.split('-')[0] === langInfo(myLang).code.split('-')[0];
      h += `<div class="dg-row"><b>${esc(p.name)}</b><span>${esc(langInfo(p.lang).name)} · ${esc(same ? t('dgOriginal') : t('dgTranslated'))}</span>`
        + `<span class="st ${st[0]}">${esc(st[1])}</span>${bar(p.mic ? lvl(id) : 0)}${p.mic ? '' : '<small>' + esc(t('dgTheirMicOff')) + '</small>'}`;
      if (NATIVE_EAR) { const e = earLast[id]; h += `<small>${esc(t('dgRx'))}: ${relayRx[id] || 0}${e ? ' · ' + Math.round((Date.now() - e.t) / 1000) + 's' : ''}</small>`; }
      const so = statOf[id];
      if (isHost() && so && Date.now() - so.t < 15000) {
        h += `<small>${esc(t('dgTheir'))} (${esc(so.d || '')}): ${esc(t('dgEngine'))} ${so.a === 'running' ? '✓' : '✗ ' + esc(so.a)} · ${esc(t('dgMicSound'))} ${!so.m ? '—' : so.l > 0.002 ? '✓' : '✗'} · ${esc(t('dgSent'))} ${so.tx}${so.sr ? ' · SR' : ''}</small>`;
      }
      h += '</div>';
    });
    $('#diagList').innerHTML = h;
    $('#diagAi').textContent = t('dgAi') + ': ' + aiMode + (outActual ? '  ·  ' + t('outTitle') + ': ' + t('out_' + (outActual === 'wired' ? 'wired' : outActual)) : '');
  }
  setInterval(renderDiag, 400);
  // প্রত্যেকের ফোনের অবস্থা হোস্টের কাছে যায় — হোস্টের একটা স্ক্রিনশটেই সবার সমস্যা দেখা যায়
  const statOf = {};
  function micPeak() {
    const l = levels.get('me'); if (!l) return 0;
    const b = new Float32Array(l.an.fftSize); l.an.getFloatTimeDomainData(b);
    let m = 0; for (const x of b) m = Math.max(m, Math.abs(x)); return m;
  }
  let statMax = 0;
  setInterval(() => { if (inCall && prefMic) statMax = Math.max(statMax, micPeak()); }, 250);
  setInterval(() => {
    if (!socket || !inCall || isHost()) return;
    const dev = window.SetuNative ? 'app' : /Android/i.test(navigator.userAgent) ? 'android' : /iPhone|iPad/i.test(navigator.userAgent) ? 'ios' : 'pc';
    sendUpdate({ stat: { a: actx ? actx.state : '-', m: prefMic ? 1 : 0, l: Math.round(statMax * 1000) / 1000, sr: rec ? 1 : 0, tx: relaySeq, up: uttSeq, d: dev } });
    statMax = 0;
  }, 4000);
  function openDiag() { diagOpen = true; $('#diagModal').classList.remove('hidden'); $('#diagOut').textContent = ''; renderDiag(); }
  $('#diagClose').onclick = () => { diagOpen = false; $('#diagModal').classList.add('hidden'); };
  $('#diagTr').onclick = async () => {
    const to = myLang.split('-')[0] === 'en' ? 'bn' : myLang;
    const from = to === 'bn' ? 'en' : 'en';
    $('#diagOut').textContent = '…';
    const t0 = Date.now();
    const out = await setuTranslate('Hello, how are you? Where is your home?', from, to);
    $('#diagOut').textContent = (out && out !== 'Hello, how are you? Where is your home?' ? '✓ ' : '✗ ') + out + '  (' + (Date.now() - t0) + 'ms)';
  };
  $('#diagTts').onclick = () => {
    const sample = { bn: 'আসসালামু আলাইকুম, আমার কথা কি শোনা যাচ্ছে?', en: 'Hello, can you hear my voice?' }[myLang.split('-')[0]] || 'Hello, can you hear my voice?';
    setuTranslate(sample, 'auto', myLang).then((tx) => { speak({ text: tx, gender: myGender, from: 'diag' }); $('#diagOut').textContent = '🔊 ' + tx; });
  };

  // ভাষা বদলানো (মিটিংয়ের মধ্যে)
  function openLangModal() {
    $('#langModal').classList.remove('hidden');
    const draw = () => renderLangGrid($('#langGrid2'), $('#langSearch2').value, myLang, async (c) => {
      myLang = c; localStorage.setItem('setu_lang', c);
      await loadLang(c);
      sendUpdate({ lang: c });
      if (rec) { try { rec.stop(); } catch (e) {} }
      $('#langModal').classList.add('hidden');
      putIcons(); renderRoom(); renderPeople(); updateTile('me');
      if (sideMode) openSide(sideMode);
    });
    $('#langSearch2').value = ''; $('#langSearch2').oninput = draw; draw();
  }
  $('#langModalClose').onclick = () => $('#langModal').classList.add('hidden');

  // ================= বাটন =================
  $('#bMic').onclick = toggleMic;
  $('#bCam').onclick = toggleCam;
  $('#bCC').onclick = () => { set.captions = !set.captions; if (!set.captions) $('#caps').innerHTML = ''; renderBar(); };
  $('#bScreen').onclick = toggleScreen;
  $('#bHand').onclick = toggleHand;
  $('#bReact').onclick = () => $('#reactPop').classList.toggle('hidden');
  $('#bMore').onclick = () => ($('#morePop').classList.contains('hidden') ? openMore() : $('#morePop').classList.add('hidden'));
  $('#chMore').onclick = () => ($('#morePop').classList.contains('hidden') ? openMore() : $('#morePop').classList.add('hidden'));
  $('#bChat').onclick = () => toggleSide('chat');
  $('#bChatM').onclick = () => toggleSide('chat');
  $('#bPeople').onclick = () => toggleSide('people');
  $('#chPeople').onclick = () => openSide(sideMode === 'people' ? 'chat' : 'people');
  $('#chLink').onclick = copyLink;
  $('#aloneCopy').onclick = copyLink;
  $('#chCall').onclick = () => { unlockAudio(); startCall(); };
  $('#bLeave').onclick = leaveMeeting;
  $('#chLeave').onclick = leaveMeeting;
  $('#rejoin').onclick = () => location.reload();

  function leaveMeeting() {
    if (inCall) leaveCall();
    showEnd(t('ended'), true);
  }

  // ---------- ছোট টুলস ----------
  let beepCtx = null;
  function beep(f) {
    try {
      beepCtx = beepCtx || new (window.AudioContext || window.webkitAudioContext)();
      const o = beepCtx.createOscillator(), g = beepCtx.createGain();
      o.frequency.value = f; g.gain.value = 0.04;
      o.connect(g); g.connect(beepCtx.destination);
      o.start(); g.gain.exponentialRampToValueAtTime(0.0001, beepCtx.currentTime + 0.25); o.stop(beepCtx.currentTime + 0.26);
    } catch (e) {}
  }
  // হাত তোলার মিষ্টি ঘণ্টা-শব্দ (তিনটা সুর পরপর)
  function chime() {
    try {
      beepCtx = beepCtx || new (window.AudioContext || window.webkitAudioContext)();
      const ctx = beepCtx, now = ctx.currentTime;
      [659.25, 830.61, 987.77, 1318.5].forEach((f, i) => {
        const o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'sine'; o2.type = 'triangle';
        o.frequency.value = f; o2.frequency.value = f * 2;
        const t0 = now + i * 0.09;
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(0.09, t0 + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.9);
        const g2 = ctx.createGain(); g2.gain.value = 0.18;
        o.connect(g); o2.connect(g2); g2.connect(g); g.connect(ctx.destination);
        o.start(t0); o2.start(t0); o.stop(t0 + 1); o2.stop(t0 + 1);
      });
    } catch (e) {}
  }
  // মাইকে একদম শব্দ না এলে (অন্য অ্যাপ মাইক দখল করে রাখলে) — পরিষ্কার করে জানানো
  let zeroSec = 0, micWarnAt = 0, quietOk = 0;
  setInterval(() => {
    const l = levels.get('me');
    if (!inCall || !l || !micTrack || !micTrack.enabled) { zeroSec = 0; return; }
    if (actx && actx.state !== 'running') { try { actx.resume(); } catch (e) {} zeroSec = 0; return; }
    const buf = new Float32Array(l.an.fftSize); l.an.getFloatTimeDomainData(buf);
    let peak = 0; for (const x of buf) peak = Math.max(peak, Math.abs(x));
    zeroSec = peak < 0.00002 ? zeroSec + 1 : 0; // একদম শূন্য = মাইকের শব্দ পড়াই যাচ্ছে না
    // হোস্টের ফোনে নিজের মাইকের শব্দ পড়া যাচ্ছে না → গেস্ট হোস্টের হয়ে শুনবে
    if (isHost() && socket && socket.setHostEar) {
      const g = [...parts.values()].find((p) => p.mode === 'call');
      if (zeroSec >= 6 && g) socket.setHostEar(g.id);
      else if (zeroSec === 0 && roomSet.hostEar) { quietOk = (quietOk || 0) + 1; if (quietOk > 20) { quietOk = 0; socket.setHostEar(''); } }
      else if (zeroSec > 0) quietOk = 0;
    }
    if (zeroSec >= 10 && !(isHost() && roomSet.hostEar) && Date.now() - micWarnAt > 60000) { micWarnAt = Date.now(); toast(t('micBusy'), 8000); }
  }, 1000);
  // যেকোনো ছোঁয়ায় শব্দ-ইঞ্জিন চালু (বন্ধ থাকলে মাইক/রিলে কিছুই কাজ করে না)
  ['pointerdown', 'touchstart', 'keydown'].forEach((ev) => document.addEventListener(ev, () => {
    try { if (actx && actx.state !== 'running') actx.resume(); } catch (e) {}
  }, { passive: true, capture: true }));
  // হোস্ট: ফোনের AI কাজ করা বন্ধ হলে সবাইকে জানানো (তখন গেস্টরা নিজের ফোনে শুনবে)
  setInterval(() => { if (isHost() && socket && socket.setAI) socket.setAI(SetuAI.ready()); }, 5000);
  let wake = null;
  async function keepAwake() { try { wake = await navigator.wakeLock.request('screen'); } catch (e) {} }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && inCall) keepAwake(); });
})();
