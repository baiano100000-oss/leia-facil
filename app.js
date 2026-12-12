/* Leia Fácil — teleprompter pessoal que anda com a voz.
   Tudo fica no próprio celular (localStorage). Nada é enviado para servidor nosso. */
(() => {
'use strict';
const $ = id => document.getElementById(id);
const isAndroid = /Android/i.test(navigator.userAgent);

/* ---------------- dados ---------------- */
const DEF = {mode:'voice', voiceKind:'smart', font:40, speed:4, sens:5, margin:6, band:45, bg:55,
  pos:'top', color:'#ffffff', bgColor:'#000000', count:3, mirror:false, mirrorCam:true,
  quality:'720', aspect:'portrait', facing:'user'};
let S = Object.assign({}, DEF, load('lf_settings', {}));
let scripts = load('lf_scripts', null);
if (!scripts || !scripts.length) scripts = [{id:Date.now(), title:'Meu primeiro roteiro',
  text:'Bom dia! Graça e paz!\n\nEste é o seu teleprompter. Cole aqui o seu roteiro, toque em Gravar com câmera e comece a falar. O texto vai subindo enquanto você lê.\n\nQue Deus abençoe a sua mensagem. Amém!'}];
let curId = load('lf_current', scripts[0].id);
if (!scripts.find(s => s.id === curId)) curId = scripts[0].id;

function load(k, d){ try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch(e){ return d; } }
function save(k, v){ try { localStorage.setItem(k, JSON.stringify(v)); } catch(e){} }
const saveScripts = () => { save('lf_scripts', scripts); save('lf_current', curId); };
const saveSettings = () => save('lf_settings', S);
const cur = () => scripts.find(s => s.id === curId);

/* ---------------- tela inicial ---------------- */
function renderChips(){
  const box = $('chips'); box.innerHTML = '';
  scripts.forEach(s => {
    const b = document.createElement('button');
    b.className = 'chip' + (s.id === curId ? ' on' : '');
    b.textContent = s.title || 'Sem nome';
    b.onclick = () => { curId = s.id; saveScripts(); renderHome(); };
    box.appendChild(b);
  });
  const n = document.createElement('button');
  n.className = 'chip new'; n.textContent = '＋ Criar roteiro';
  n.onclick = () => {
    const s = {id:Date.now(), title:'Roteiro ' + (scripts.length + 1), text:''};
    scripts.push(s); curId = s.id; saveScripts(); renderHome(); $('script').focus();
  };
  box.appendChild(n);
}
function renderHome(){
  renderChips();
  $('title').value = cur().title; $('script').value = cur().text; updateCount();
}
function updateCount(){
  const n = (cur().text.match(/\S+/g) || []).length;
  const sec = Math.round(n / 2.5);
  $('count').textContent = `${n} palavras — leitura de cerca de ${sec < 60 ? sec + ' segundos' : Math.floor(sec/60) + ' min ' + (sec%60) + ' s'}`;
}
let saveT;
$('script').addEventListener('input', () => {
  cur().text = $('script').value; updateCount();
  clearTimeout(saveT); saveT = setTimeout(saveScripts, 400);
});
$('title').addEventListener('input', () => {
  cur().title = $('title').value; clearTimeout(saveT);
  saveT = setTimeout(() => { saveScripts(); renderChips(); }, 400);
});
$('btnDelete').onclick = () => {
  if (!confirm('Apagar o roteiro "' + (cur().title || 'Sem nome') + '"?')) return;
  scripts = scripts.filter(s => s.id !== curId);
  if (!scripts.length) scripts = [{id:Date.now(), title:'Roteiro 1', text:''}];
  curId = scripts[0].id; saveScripts(); renderHome();
};
$('btnPaste').onclick = async () => {
  try {
    const t = await navigator.clipboard.readText();
    if (t) { const ta = $('script'); ta.value = ta.value ? ta.value + '\n\n' + t : t; ta.dispatchEvent(new Event('input')); }
  } catch(e) { alert('Não consegui colar sozinho. Segure o dedo dentro da caixa de texto e toque em Colar.'); }
};
$('btnRehearse').onclick = () => openPrompter(false);
$('btnCamera').onclick = () => openPrompter(true);

/* ---------------- prompter: texto ---------------- */
let spans = [], norm = [], idx = [];   // idx = posições de palavras "de verdade"
let offset = 0, target = 0, curWord = 0, withCam = false;
let scrolling = false, recording = false;

const normalize = w => w.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');

function buildText(){
  const el = $('text'); el.innerHTML = ''; spans = []; norm = []; idx = [];
  const parts = cur().text.split(/(\s+)/);
  parts.forEach(p => {
    if (!p) return;
    if (/^\s+$/.test(p)) { el.appendChild(document.createTextNode(p)); return; }
    const s = document.createElement('span'); s.className = 'w'; s.textContent = p;
    const n = normalize(p); s.dataset.i = spans.length;
    if (n) idx.push(spans.length);
    spans.push(s); norm.push(n); el.appendChild(s);
  });
  if (!spans.length) { el.textContent = '(O roteiro está vazio. Volte e escreva o texto.)'; }
}

function applyStyle(){
  const band = $('band'), text = $('text');
  text.style.fontSize = S.font + 'px';
  text.style.color = S.color;
  text.style.padding = `14px ${S.margin}vw 70vh`;
  text.classList.toggle('mirror', S.mirror);
  const rgb = hexRgb(S.bgColor);
  band.style.background = `rgba(${rgb},${S.bg/100})`;
  band.classList.toggle('middle', S.pos === 'middle' && withCam);
  band.style.height = withCam ? S.band + '%' : 'auto';
  band.style.bottom = withCam ? '' : '170px';
  $('cam').classList.toggle('mirror', S.mirrorCam && S.facing === 'user');
  fitPreview();
  $('readLine').style.top = readLineY() + 'px';
  $('readLine').style.height = (S.font * 1.2) + 'px';
  $('btnMode').textContent = S.mode === 'voice' ? '🎤 Voz' : '⏩ Automático';
  $('btnMode').classList.toggle('on', S.mode === 'voice');
  markRead(); targetFromWord();
}
const hexRgb = h => [1,3,5].map(i => parseInt(h.substr(i,2),16)).join(',');
// linha de leitura: um pouco abaixo do topo da faixa (perto da câmera)
const readLineY = () => Math.round(Math.min($('band').clientHeight * 0.22, S.font * 1.6) + 10);

function wordTop(i){ const s = spans[Math.min(i, spans.length-1)]; return s ? s.offsetTop : 0; }
function targetFromWord(){ if (spans.length) target = Math.max(0, wordTop(curWord) - 14); }
function markRead(){
  for (let i = 0; i < spans.length; i++) {
    spans[i].classList.toggle('read', i < curWord);
    spans[i].classList.toggle('cur', i === curWord && S.mode === 'voice' && scrolling);
  }
}
function setWord(i){
  i = Math.max(0, Math.min(i, spans.length));
  if (i === curWord) return;
  curWord = i; markRead(); targetFromWord();
}
// palavra que está na linha de leitura (depois de rolagem por velocidade/som/dedo)
function wordAtOffset(){
  for (let i = 0; i < spans.length; i++) if (spans[i].offsetTop >= offset) return i;
  return spans.length;
}

/* laço de animação */
let lastT = performance.now();
function frame(t){
  const dt = Math.min(0.1, (t - lastT) / 1000); lastT = t;
  if (scrolling && !dragging) {
    const pxs = S.speed * 7 * (S.font / 40);
    if (S.mode === 'auto') target += pxs * dt;
    else if (voiceKindNow === 'sound' && speaking) target += pxs * dt;
  }
  const maxOff = spans.length ? wordTop(spans.length - 1) : 0;
  target = Math.max(0, Math.min(target, maxOff));
  offset += (target - offset) * Math.min(1, dt * 8);
  $('textWrap').style.transform = `translateY(${readLineY() - 14 - offset}px)`;
  if (scrolling && (S.mode === 'auto' || voiceKindNow === 'sound')) {
    const w = wordAtOffset(); if (w !== curWord) { curWord = w; markRead(); }
  }
  if (meter) checkMeter(dt);
  if (recording) drawCrop();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

/* arrastar o texto com o dedo */
let dragging = false, dragY = 0;
$('band').addEventListener('pointerdown', e => { dragging = true; dragY = e.clientY; });
window.addEventListener('pointermove', e => {
  if (!dragging) return;
  target -= (e.clientY - dragY); offset = target; dragY = e.clientY;
});
window.addEventListener('pointerup', () => {
  if (!dragging) return; dragging = false;
  curWord = wordAtOffset(); markRead();
});

/* ---------------- abrir / fechar ---------------- */
let stream = null, wakeLock = null;
async function openPrompter(cam){
  withCam = cam;
  $('home').classList.remove('active'); $('prompter').classList.add('active');
  history.pushState({p:1}, '');
  $('btnRec').classList.toggle('hidden', !cam);
  $('btnFlip').classList.toggle('hidden', !cam);
  $('cam').classList.toggle('hidden', !cam);
  buildText(); curWord = 0; offset = target = 0; scrolling = false; updatePlayBtn();
  applyStyle();
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch(e){}
  if (cam) await startCamera();
}
function closePrompter(){
  stopAll(); stopCamera();
  try { wakeLock?.release(); } catch(e){}
  hideSheets();
  $('prompter').classList.remove('active'); $('home').classList.add('active');
}
$('btnBack').onclick = () => history.back();
window.addEventListener('popstate', () => {
  if ($('prompter').classList.contains('active')) {
    if (recording && !confirm('Parar a gravação e voltar?')) { history.pushState({p:1}, ''); return; }
    closePrompter();
  }
});
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState === 'visible' && $('prompter').classList.contains('active')) {
    try { wakeLock = await navigator.wakeLock?.request('screen'); } catch(e){}
  }
});

/* ---------------- câmera e microfone ---------------- */
async function startCamera(){
  stopCamera();
  if (!navigator.mediaDevices?.getUserMedia) { showPerm('Este navegador não deixa usar a câmera. Abra no Google Chrome.'); return false; }
  const hd = S.quality === '1080' ? [1920,1080] : [1280,720];
  const [w,h] = S.aspect === 'portrait' ? [hd[1], hd[0]] : hd;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: {facingMode: S.facing, width:{ideal:w}, height:{ideal:h}, frameRate:{ideal:30}, resizeMode:'none'},
      audio: {echoCancellation:true, noiseSuppression:true, autoGainControl:true}
    });
  } catch(e) {
    console.warn(e);
    if (e.name === 'NotAllowedError' || e.name === 'SecurityError') diagnose(e);
    else if (e.name === 'NotReadableError') showPerm('A câmera está sendo usada por outro aplicativo. Feche os outros apps de câmera e tente de novo.');
    else if (e.name === 'NotFoundError') showPerm('Não encontrei câmera ou microfone neste aparelho.');
    else showPerm('Não consegui abrir a câmera (' + e.name + ').');
    return false;
  }
  // tira o zoom: usa o menor zoom que a câmera aceitar
  const vt = stream.getVideoTracks()[0];
  try { const c = vt.getCapabilities?.() || {}; if (c.zoom) await vt.applyConstraints({advanced:[{zoom: c.zoom.min}]}); } catch(e){}
  $('cam').srcObject = stream;
  try { await $('cam').play(); } catch(e){}
  setTimeout(() => { const v = $('cam'); $('camInfo').textContent = `Câmera: ${v.videoWidth} x ${v.videoHeight}`; }, 800);
  startMeter(stream);
  return true;
}
function stopCamera(){
  stopMeter();
  if (stream) stream.getTracks().forEach(t => t.stop());
  stream = null; $('cam').srcObject = null;
}
function showPerm(msg, stepsHtml){
  $('permMsg').textContent = msg;
  $('permSteps').innerHTML = stepsHtml || STEPS_SITE;
  hideSheets(); $('perm').classList.remove('hidden');
}
const STEPS_SITE = `<li>Toque no <b>cadeado</b> (ou nos dois risquinhos) ao lado do endereço, lá em cima. No app instalado: toque nos <b>3 pontinhos</b> → <b>Configurações do site</b> (ou ⓘ).</li>
  <li>Toque em <b>Permissões</b>.</li><li>Deixe <b>Câmera</b> e <b>Microfone</b> em <b>Permitir</b>.</li><li>Volte aqui e toque em <b>Já liberei, abrir a câmera</b>.</li>`;
const STEPS_ANDROID = `<li>Saia do app e abra as <b>Configurações</b> do celular (a engrenagem).</li>
  <li>Toque em <b>Aplicativos</b> → <b>Chrome</b> → <b>Permissões</b>.</li>
  <li>Toque em <b>Câmera</b> → <b>Permitir apenas durante o uso</b>. Faça o mesmo em <b>Microfone</b>.</li>
  <li>Abra o Chrome → <b>3 pontinhos</b> → <b>Configurações</b> → <b>Configurações do site</b> → <b>Câmera</b>: deixe <b>ligado</b>. Faça o mesmo em <b>Microfone</b>.</li>
  <li>Volte aqui e toque em <b>Já liberei, abrir a câmera</b>.</li>`;
const STEPS_CHROME = `<li>Toque nos <b>3 pontinhos</b> lá em cima.</li><li>Toque em <b>Abrir no Chrome</b>.</li>
  <li>Se não tiver essa opção: copie o endereço <b>baiano100000-oss.github.io/leia-facil</b> e cole no <b>Google Chrome</b>.</li>`;
// descobre QUEM bloqueou: o navegador errado, o site, ou o Android (o Chrome sem permissão)
async function diagnose(err){
  const ua = navigator.userAgent;
  const tech = `(${err.name}: ${err.message || ''})`;
  if (/; wv\)|FBAN|FBAV|Instagram|WhatsApp|Line\//i.test(ua) || /SamsungBrowser/i.test(ua)) {
    return showPerm('Você abriu o app fora do Google Chrome (ex.: dentro do WhatsApp ou no navegador da Samsung). Ele precisa do Chrome. ' + tech, STEPS_CHROME);
  }
  let cam = '?', mic = '?';
  try { cam = (await navigator.permissions.query({name:'camera'})).state; } catch(e){}
  try { mic = (await navigator.permissions.query({name:'microphone'})).state; } catch(e){}
  const quais = [cam === 'denied' && 'a câmera', mic === 'denied' && 'o microfone'].filter(Boolean).join(' e ');
  if (quais) return showPerm(`Este site está com ${quais} ${quais.includes(" e ") ? "bloqueados" : "bloqueado(a)"} no Chrome. ${tech}`, STEPS_SITE);
  // o site não está bloqueado, mas mesmo assim foi negado: quem bloqueia é o Android
  showPerm(`O Chrome não tem permissão do celular para usar a câmera ou o microfone (o outro app travou pelo mesmo motivo). Libere assim: ${tech}`, STEPS_ANDROID);
}
$('btnRetry').onclick = async () => { $('perm').classList.add('hidden'); if (!await startCamera()) {} };
$('btnNoCam').onclick = () => {
  $('perm').classList.add('hidden'); withCam = false;
  $('btnRec').classList.add('hidden'); $('btnFlip').classList.add('hidden'); $('cam').classList.add('hidden');
  applyStyle();
};
$('btnFlip').onclick = async () => {
  if (recording) return toast('Pare a gravação antes de trocar a câmera.');
  S.facing = S.facing === 'user' ? 'environment' : 'user'; saveSettings();
  applyStyle(); await startCamera();
};

/* ---------------- medidor de volume (para o modo "som") ---------------- */
let meter = null, speaking = false, speakHold = 0, floorDb = -60, deadTime = 0;
function startMeter(st){
  stopMeter();
  if (!st || !st.getAudioTracks().length) return;
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const src = ctx.createMediaStreamSource(st);
    const an = ctx.createAnalyser(); an.fftSize = 1024; src.connect(an);
    meter = {ctx, an, buf: new Float32Array(an.fftSize), db:-100};
  } catch(e) { meter = null; }
}
function stopMeter(){ if (meter) { try { meter.ctx.close(); } catch(e){} } meter = null; speaking = false; }
function measureDb(){
  if (!meter) return -100;
  if (meter.ctx.state === 'suspended') meter.ctx.resume();
  meter.an.getFloatTimeDomainData(meter.buf);
  let s = 0; for (const v of meter.buf) s += v*v;
  const rms = Math.sqrt(s / meter.buf.length);
  return rms > 0 ? 20 * Math.log10(rms) : -120;
}
function checkMeter(dt){
  const db = measureDb(); meter.db = db;
  // ruído de fundo: desce rápido, sobe devagar
  if (db > -115) floorDb = db < floorDb ? floorDb + (db - floorDb) * Math.min(1, dt*4) : floorDb + (db - floorDb) * dt * 0.05;
  const thr = Math.max(floorDb + (15 - S.sens), -58);
  if (db > thr) { speaking = true; speakHold = 0.45; }
  else if ((speakHold -= dt) <= 0) speaking = false;
  // microfone "morto" (Chrome do Android tomou o microfone para o reconhecimento de palavras)
  if (recording && rec && voiceKindNow === 'words') {
    deadTime = db < -100 ? deadTime + dt : 0;
    if (deadTime > 1.2) { deadTime = 0; voiceConflict(); }
  }
  if (scrolling && S.mode === 'voice' && voiceKindNow === 'words' && rec) {
    if (speaking) noWordsTime += dt;
    if (noWordsTime > 3) { noWordsTime = 0; voiceConflict(); }
  }
  if (scrolling && S.mode === 'voice' && voiceKindNow === 'sound')
    setVoiceBadge(speaking ? '🎤 Falando — texto andando' : '🎤 Ouvindo… (pausado)');
}

/* ---------------- reconhecimento de palavras ---------------- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, recWanted = false, voiceKindNow = 'sound', recErrors = 0, noWordsTime = 0;

function chooseVoiceKind(){
  if (S.voiceKind === 'sound') return 'sound';
  if (!SR) { if (S.voiceKind === 'words') toast('Este navegador não entende palavras. Usando o modo som.'); return 'sound'; }
  if (S.voiceKind === 'words') return 'words';
  // automático: se já vimos conflito neste celular ao gravar, usa som durante a gravação
  if (withCam && load('lf_conflict', false) && stream) return 'sound';
  return 'words';
}
function startWords(){
  if (!SR) return false;
  recWanted = true; recErrors = 0; noWordsTime = 0;
  if (rec) return true;
  rec = new SR(); rec.lang = 'pt-BR'; rec.continuous = true; rec.interimResults = true; rec.maxAlternatives = 1;
  rec.onresult = ev => {
    recErrors = 0; noWordsTime = 0;
    const r = ev.results[ev.results.length - 1];
    const said = r[0].transcript.split(/\s+/).map(normalize).filter(Boolean);
    if (said.length) { followWords(said.slice(-6)); setVoiceBadge('🎤 ' + r[0].transcript.split(/\s+/).slice(-4).join(' ')); }
  };
  rec.onerror = ev => {
    console.warn('rec', ev.error);
    if (ev.error === 'no-speech' || ev.error === 'aborted') return;
    if (['not-allowed','service-not-allowed','audio-capture','network','language-not-supported'].includes(ev.error)) {
      recErrors = 99;
      if (stream) { voiceConflict(ev.error); }
      else if (ev.error === 'not-allowed') { stopWords(); scrolling = false; updatePlayBtn(); toast('Permita o microfone: toque no cadeado ao lado do endereço → Permissões → Microfone.'); }
      else { switchToSound('Sem internet para entender palavras. Usando o modo som.'); }
    }
  };
  rec.onend = () => {
    if (!recWanted) return;
    if (recErrors < 5) { recErrors++; setTimeout(() => { if (recWanted && rec) try { rec.start(); } catch(e){} }, 150); }
    else voiceConflict();
  };
  try { rec.start(); } catch(e) {}
  setVoiceBadge('🎤 Ouvindo palavras…');
  return true;
}
function stopWords(){
  recWanted = false;
  if (rec) { rec.onend = null; try { rec.abort(); } catch(e){} rec = null; }
}
function voiceConflict(err){
  stopWords();
  if (stream) save('lf_conflict', true);
  switchToSound(recording
    ? 'Seu celular não deixa ouvir palavras e gravar ao mesmo tempo. Mudei para o modo som (o texto anda quando você fala). Se o começo ficou sem áudio, grave de novo.'
    : 'Seu celular não entende as palavras com a câmera ligada. Mudei para o modo som: o texto anda enquanto você fala e para quando você se cala.', 6000);
}
function switchToSound(msg, ms){
  stopWords(); voiceKindNow = 'sound';
  if (!meter) {
    // sem câmera: pede só o microfone para medir o volume
    navigator.mediaDevices?.getUserMedia({audio:true}).then(st => { micOnly = st; startMeter(st); }).catch(() => toast('Permita o microfone para o texto andar com a voz.'));
  }
  if (msg) toast(msg, ms || 5000);
}
let micOnly = null;

// encontra no texto as palavras que você acabou de falar
function similar(a, b){
  if (a === b) return true;
  if (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a))) return true;
  if (a.length >= 5 && b.length >= 5 && Math.abs(a.length - b.length) <= 1) {
    let d = 0, i = 0, j = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) { i++; j++; continue; }
      if (++d > 1) return false;
      if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
    }
    return true;
  }
  return false;
}
function followWords(said){
  if (!idx.length) return;
  // posição atual na lista compacta
  let p = idx.findIndex(i => i >= curWord); if (p < 0) p = idx.length;
  for (let k = Math.min(3, said.length); k >= 1; k--) {
    const tail = said.slice(-k);
    if (k === 1 && tail[0].length < 3) continue;
    const from = Math.max(0, p - 3), to = Math.min(idx.length - k, p + (k === 1 ? 4 : k === 2 ? 12 : 30));
    for (let j = from; j <= to; j++) {
      let ok = true;
      for (let m = 0; m < k; m++) if (!similar(norm[idx[j+m]], tail[m])) { ok = false; break; }
      if (ok) {
        const next = idx[j + k] ?? spans.length;
        if (next > curWord) setWord(next);
        return;
      }
    }
  }
}

/* ---------------- rolar / pausar ---------------- */
function startScrolling(){
  scrolling = true;
  if (S.mode === 'voice') {
    voiceKindNow = chooseVoiceKind();
    if (voiceKindNow === 'words') startWords();
    else switchToSound();
    $('voiceBadge').classList.remove('hidden');
  } else $('voiceBadge').classList.add('hidden');
  markRead(); updatePlayBtn();
}
function stopScrolling(){
  scrolling = false; stopWords();
  if (micOnly) { micOnly.getTracks().forEach(t => t.stop()); micOnly = null; if (!stream) stopMeter(); }
  $('voiceBadge').classList.add('hidden'); markRead(); updatePlayBtn();
}
function updatePlayBtn(){
  $('btnPlay').innerHTML = scrolling ? '⏸<span>Pausar</span>' : '▶<span>Rolar</span>';
  $('btnPlay').classList.toggle('on', scrolling);
}
function setVoiceBadge(t){ $('voiceBadge').textContent = t; }
$('btnPlay').onclick = () => scrolling ? stopScrolling() : startScrolling();
$('btnMode').onclick = () => {
  const was = scrolling; if (was) stopScrolling();
  S.mode = S.mode === 'voice' ? 'auto' : 'voice'; saveSettings(); syncSettingsUI(); applyStyle();
  toast(S.mode === 'voice' ? 'O texto anda com a sua voz' : 'O texto anda sozinho na velocidade escolhida');
  if (was) startScrolling();
};
$('btnSmaller').onclick = () => { S.font = Math.max(20, S.font - 4); saveSettings(); syncSettingsUI(); applyStyle(); };
$('btnBigger').onclick = () => { S.font = Math.min(80, S.font + 4); saveSettings(); syncSettingsUI(); applyStyle(); };
$('btnRestart').onclick = () => { curWord = 0; target = offset = 0; markRead(); };

/* ---------------- gravação ---------------- */
let mr = null, chunks = [], recStart = 0, recTimer = null, lastBlob = null, lastName = '', counting = false;
function pickMime(){
  const list = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a', 'video/mp4',
    'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  return list.find(m => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || '';
}
$('btnRec').onclick = async () => {
  if (counting) return;
  if (recording) return stopRecording();
  if (!stream && !await startCamera()) return;
  if (S.count > 0) {
    counting = true;
    // começa a ouvir já na contagem (o bip do Android não entra no vídeo)
    if (S.mode === 'voice' && !scrolling) startScrolling();
    const cd = $('countdown'); cd.classList.remove('hidden');
    for (let n = S.count; n > 0; n--) { cd.textContent = n; await sleep(1000); }
    cd.classList.add('hidden'); counting = false;
  }
  startRecording();
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
/* ---------- recorte 9:16 (ou 16:9): o vídeo sai sempre no formato escolhido ---------- */
const outSize = () => { const big = S.quality === '1080' ? [1080,1920] : [720,1280]; return S.aspect === 'portrait' ? big : [big[1], big[0]]; };
// a prévia mostra exatamente o pedaço que vai ser gravado
function fitPreview(){
  const v = $('cam'), [W,H] = outSize(), sw = innerWidth, sh = innerHeight;
  let w = sw, h = sw * H / W; if (h > sh) { h = sh; w = sh * W / H; }
  Object.assign(v.style, {width: w + 'px', height: h + 'px', left: (sw - w)/2 + 'px', top: (sh - h)/2 + 'px'});
}
const cropCanvas = document.createElement('canvas'), cropCtx = cropCanvas.getContext('2d');
function drawCrop(){
  const v = $('cam'), vw = v.videoWidth, vh = v.videoHeight; if (!vw) return;
  const W = cropCanvas.width, H = cropCanvas.height, r = W / H;
  let sw = vw, sh = vh; if (vw / vh > r) sw = vh * r; else sh = vw / r;
  cropCtx.drawImage(v, (vw - sw)/2, (vh - sh)/2, sw, sh, 0, 0, W, H);
}
function startRecording(){
  const mime = pickMime();
  [cropCanvas.width, cropCanvas.height] = outSize(); drawCrop();
  const recStream = new MediaStream([...cropCanvas.captureStream(30).getVideoTracks(), ...stream.getAudioTracks()]);
  try {
    mr = new MediaRecorder(recStream, Object.assign(mime ? {mimeType: mime} : {},
      {videoBitsPerSecond: S.quality === '1080' ? 10e6 : 5e6, audioBitsPerSecond: 128000}));
  } catch(e) { toast('Este celular não consegue gravar aqui (' + e.name + ').'); return; }
  chunks = [];
  mr.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
  mr.onstop = finishRecording;
  mr.start(1000);
  recording = true; recStart = Date.now(); deadTime = 0;
  $('btnRec').classList.add('rec'); $('recBadge').classList.remove('hidden');
  recTimer = setInterval(() => {
    const s = Math.floor((Date.now() - recStart) / 1000);
    $('recTime').textContent = Math.floor(s/60) + ':' + String(s%60).padStart(2,'0');
  }, 500);
  if (!scrolling) startScrolling();
}
function stopRecording(){
  if (mr && mr.state !== 'inactive') mr.stop();
  recording = false; clearInterval(recTimer);
  $('btnRec').classList.remove('rec'); $('recBadge').classList.add('hidden');
  stopScrolling();
}
function finishRecording(){
  const type = (mr.mimeType || 'video/webm').split(';')[0];
  lastBlob = new Blob(chunks, {type});
  const ext = type.includes('mp4') ? 'mp4' : 'webm';
  const d = new Date(), z = n => String(n).padStart(2,'0');
  lastName = `LeiaFacil_${d.getFullYear()}-${z(d.getMonth()+1)}-${z(d.getDate())}_${z(d.getHours())}-${z(d.getMinutes())}-${z(d.getSeconds())}.${ext}`;
  const pb = $('playback'); if (pb.src) URL.revokeObjectURL(pb.src);
  pb.src = URL.createObjectURL(lastBlob);
  $('doneInfo').textContent = `${lastName} · ${(lastBlob.size/1048576).toFixed(1)} MB` +
    (ext === 'webm' ? ' (formato WEBM: o YouTube aceita; alguns editores pedem MP4)' : '');
  hideSheets(); $('done').classList.remove('hidden');
  saved = false; $('btnSave').textContent = '💾 Salvar no celular'; $('btnAgain').textContent = '🗑 Excluir este vídeo';
}
let saved = false;
function saveFile(){
  if (!lastBlob) return;
  saved = true;
  $('btnSave').textContent = '✔ Salvo em Downloads'; $('btnAgain').textContent = '🔁 Gravar outro';
  const a = document.createElement('a'); a.href = URL.createObjectURL(lastBlob); a.download = lastName;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  toast('Vídeo salvo na pasta Downloads do celular ✔', 3500);
}
$('btnSave').onclick = saveFile;
$('btnShare').onclick = async () => {
  if (!lastBlob) return;
  const f = new File([lastBlob], lastName, {type: lastBlob.type});
  if (navigator.canShare && navigator.canShare({files:[f]})) {
    try { await navigator.share({files:[f], title: lastName}); } catch(e){}
  } else toast('Compartilhar não funciona aqui. O vídeo está na pasta Downloads.');
};
$('btnAgain').onclick = () => {
  if (!saved && !confirm('Excluir este vídeo? Ele não foi salvo e vai ser apagado.')) return;
  const pb = $('playback'); pb.pause(); if (pb.src) { URL.revokeObjectURL(pb.src); pb.removeAttribute('src'); pb.load(); }
  lastBlob = null; $('done').classList.add('hidden'); curWord = 0; target = offset = 0; markRead();
  if (!saved) toast('Vídeo excluído.');
};

/* ---------------- ajustes ---------------- */
const ranges = {sFont:['font','oFont', v => v + ' px'], sSpeed:['speed','oSpeed', v => v], sSens:['sens','oSens', v => v],
  sMargin:['margin','oMargin', v => v + '%'], sBand:['band','oBand', v => v + '% da tela'], sBg:['bg','oBg', v => v + '%']};
function syncSettingsUI(){
  for (const [id,[k,o,f]] of Object.entries(ranges)) { $(id).value = S[k]; $(o).textContent = f(S[k]); }
  $('sMode').value = S.mode; $('sVoiceKind').value = S.voiceKind; $('sPos').value = S.pos;
  $('sCount').value = S.count; $('sMirror').checked = S.mirror; $('sMirrorCam').checked = S.mirrorCam;
  $('sQuality').value = S.quality; $('sAspect').value = S.aspect;
  document.querySelectorAll('#sColor button').forEach(b => b.classList.toggle('on', b.dataset.c === S.color));
  document.querySelectorAll('#sBgColor button').forEach(b => b.classList.toggle('on', b.dataset.c === S.bgColor));
}
for (const [id,[k,o,f]] of Object.entries(ranges)) $(id).addEventListener('input', () => {
  S[k] = +$(id).value; $(o).textContent = f(S[k]); saveSettings(); applyStyle();
});
const sel = (id, k, num, after) => $(id).addEventListener('change', () => {
  S[k] = num ? +$(id).value : $(id).value; saveSettings(); applyStyle(); after && after();
});
sel('sMode','mode'); sel('sVoiceKind','voiceKind', false, () => { if (scrolling) { stopScrolling(); startScrolling(); } });
sel('sPos','pos'); sel('sCount','count', true);
sel('sQuality','quality', false, () => { if (withCam && !recording) startCamera(); });
sel('sAspect','aspect', false, () => { if (withCam && !recording) startCamera(); });
$('sMirror').onchange = () => { S.mirror = $('sMirror').checked; saveSettings(); applyStyle(); };
$('sMirrorCam').onchange = () => { S.mirrorCam = $('sMirrorCam').checked; saveSettings(); applyStyle(); };
document.querySelectorAll('#sColor button').forEach(b => b.onclick = () => { S.color = b.dataset.c; saveSettings(); syncSettingsUI(); applyStyle(); });
document.querySelectorAll('#sBgColor button').forEach(b => b.onclick = () => { S.bgColor = b.dataset.c; saveSettings(); syncSettingsUI(); applyStyle(); });
$('btnSettings').onclick = () => { hideSheets(); syncSettingsUI(); $('settings').classList.remove('hidden'); };
$('btnCloseSettings').onclick = () => $('settings').classList.add('hidden');
function hideSheets(){ ['settings','perm','done'].forEach(i => $(i).classList.add('hidden')); }
window.addEventListener('resize', () => { if ($('prompter').classList.contains('active')) applyStyle(); });

/* ---------------- aviso rápido ---------------- */
let toastT;
function toast(msg, ms = 2600){
  const t = $('toast'); t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.add('hidden'), ms);
}

/* ---------------- iniciar ---------------- */
renderHome(); syncSettingsUI();
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
window.__lf = {followWords, normalize, get curWord(){ return curWord; }, setWord}; // para testes
})();
