import '@fontsource-variable/dm-sans';
import '@fontsource-variable/fraunces';
import '@fontsource-variable/fraunces/wght-italic.css';
import './style.css';
import { Vector3 } from 'three';
import { entrance, media, places, type Place } from './locations';
import { Viewer } from './viewer';

const icons = {
  mark: '<path d="M2 18 9.5 5 16 16m-7 2 6-10 7 10H2Zm2 3h16"/>',
  grid: '<path d="m3 9 9-5 9 5-9 5-9-5Zm0 6 9 5 9-5"/>',
  expand: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/>',
  shrink: '<path d="M3 8h5V3m13 5h-5V3M8 21v-5H3m13 5v-5h5"/>',
  list: '<path d="M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  pin: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/>',
};
const icon = (name: keyof typeof icons) =>
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + icons[name] + '</svg>';
const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const root = element('showcase');
const canvas = element<HTMLCanvasElement>('scene');
const poster = element<HTMLImageElement>('poster');
const portrait = element<HTMLSourceElement>('poster-portrait');
const showStill = (place: Place) => {
  portrait.srcset = media('views/' + place.id + '-portrait.webp');
  poster.src = media('views/' + place.id + '.webp');
};
const title = element('title');
const caption = element('caption');
const hint = element('hint');
const modeLabel = element('mode');
const reset = element<HTMLButtonElement>('reset');
const action = element<HTMLButtonElement>('action');
const display = element<HTMLButtonElement>('display');
const toggle = element<HTMLButtonElement>('locations-toggle');
const list = element('location-list');
const hotspots = element('hotspots');
const load = element('load');
const label = element('load-label');
const progress = element<HTMLProgressElement>('load-progress');
const retry = element<HTMLButtonElement>('retry');
const touch = element('touch');
const stick = element('stick');
const joystick = element('joystick');

const compact = window.matchMedia('(max-width: 760px)');
const coarse = window.matchMedia('(pointer: coarse)');
const touchInput = () => coarse.matches || (compact.matches && navigator.maxTouchPoints > 0);
const projected = new Vector3();
const overview = places[0];
let current = entrance;
let mode: 'overview' | 'view' | 'flight' | 'walk' | 'still' = 'view';
let viewer: Viewer | undefined;
let ready = false;
let fallback = false;
let request = 0;
let walkingPending = false;
let wantsLock = false;
let dragLook = false;

element('wordmark').innerHTML = icon('mark') + '<span>Vila 1 &amp; 3</span>';
reset.innerHTML = icon('grid') + '<span>Lihat tapak</span>';
display.innerHTML = icon('expand');
toggle.innerHTML = icon('list') + '<span>Lokasi</span>' + icon('chevron');
if (!document.fullscreenEnabled) display.hidden = true;

function setList(expanded: boolean) {
  toggle.setAttribute('aria-expanded', String(expanded));
  list.hidden = !expanded;
}

setList(false);
toggle.addEventListener('click', () => setList(Boolean(list.hidden)));

const locationButtons = places.map((place, index) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'location';
  button.innerHTML = '<img alt="" width="55" height="37" src="' + media('views/' + place.id + '-small.webp') + '"><span></span>' + icon('arrow');
  button.querySelector('span')!.textContent = place.title;
  button.addEventListener('click', () => go(places[index]));
  list.append(button);
  return button;
});

const markerButtons = places.filter((place) => place.marker).map((place) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'hotspot';
  button.hidden = true;
  button.innerHTML = '<span class="hotspot-pin" aria-hidden="true"></span><span class="hotspot-text"></span>';
  button.querySelector('.hotspot-text')!.textContent = place.title;
  button.addEventListener('click', () => go(place));
  hotspots.append(button);
  return { place, button };
});

const updateMarkers = () => {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const occupied: { x: number; y: number }[] = [];
  for (const { place, button } of markerButtons) {
    if (!ready || mode !== 'overview' || !viewer || !place.marker) { button.hidden = true; continue; }
    viewer.project(place.marker, projected);
    const x = (projected.x * .5 + .5) * width;
    const y = (-projected.y * .5 + .5) * height;
    const overlapping = occupied.some((point) => Math.abs(point.x - x) < 110 && Math.abs(point.y - y) < 34);
    const leftLabel = x > width - 119;
    button.hidden = projected.z >= 1 || x < 18 || x > width - 18 || y < 82 || y > height * .75 || overlapping;
    if (!button.hidden) {
      button.classList.toggle('hotspot-left', leftLabel);
      const fromLeft = leftLabel ? button.offsetWidth - 17 : 17;
      const translation = Math.round(x - fromLeft) + 'px ' + Math.round(y - 22) + 'px';
      if (button.style.translate !== translation) button.style.translate = translation;
      occupied.push({ x, y });
    }
  }
};

function updateInterface() {
  root.dataset.mode = mode;
  root.toggleAttribute('data-entrance', current === entrance);
  root.toggleAttribute('data-captured', document.pointerLockElement === canvas);
  root.toggleAttribute('data-drag-look', dragLook);
  for (let index = 0; index < places.length; index++) {
    locationButtons[index].setAttribute('aria-current', String(places[index] === current));
    locationButtons[index].disabled = !ready && !fallback;
  }
  reset.disabled = !ready && !fallback;
  if (current === overview || current === entrance) title.innerHTML = 'Vila 1 <em>&amp;</em> 3';
  else title.textContent = current.title;
  caption.textContent = current.description;
  touch.hidden = mode !== 'walk' || !touchInput();
  canvas.tabIndex = mode === 'walk' ? 0 : -1;
  action.disabled = walkingPending || (!ready && !fallback);
  if (walkingPending) {
    action.textContent = 'Menyiapkan jalur';
    return;
  }

  switch (mode) {
    case 'overview':
      modeLabel.textContent = 'Tampilan udara';
      hint.textContent = 'Pilih titik untuk melihat lebih dekat';
      action.innerHTML = 'Mulai dari kolam ' + icon('arrow');
      break;
    case 'flight':
      modeLabel.textContent = 'Menuju ' + current.title;
      hint.textContent = 'Perpindahan kamera';
      action.textContent = 'Lewati';
      break;
    case 'view':
      modeLabel.textContent = current.title;
      hint.textContent = current === entrance
        ? (touchInput() ? 'Ketuk pemandangan untuk menjelajah' : 'Klik pemandangan untuk menjelajah')
        : current.walk ? 'Masuk ke mode jalan bebas' : 'Pilih lokasi lain untuk melanjutkan';
      action.innerHTML = (current.walk ? 'Jelajahi' : 'Lihat lokasi') + icon(current.walk ? 'arrow' : 'list');
      break;
    case 'walk':
      modeLabel.textContent = 'Jalan bebas';
      hint.textContent = touchInput() ? 'Geser untuk melihat'
        : document.pointerLockElement === canvas ? 'WASD jalan · Shift lebih cepat · C merunduk · Esc lepas mouse'
        : dragLook ? 'WASD jalan · Seret pemandangan untuk melihat'
        : 'Klik pemandangan untuk melanjutkan';
      action.textContent = 'Keluar jalan';
      break;
    case 'still':
      modeLabel.textContent = 'Galeri vila';
      hint.textContent = 'Pilih lokasi untuk melihat gambar';
      action.innerHTML = 'Lihat lokasi ' + icon('list');
      break;
  }
  updateMarkers();
}

function go(place: Place) {
  if (!ready && !fallback) return;
  if (fallback) {
    current = place;
    showStill(place);
    load.classList.add('load-compact');
    updateInterface();
    return;
  }
  if (place === current && (mode === 'overview' || mode === 'view')) return;
  request++;
  walkingPending = false;
  current = place;
  mode = 'flight';
  releaseMouse();
  setList(false);
  void viewer?.prefetch();
  updateInterface();
  viewer?.travel(place, () => {
    mode = place === overview ? 'overview' : 'view';
    updateInterface();
  });
}

async function beginWalk() {
  const activeViewer = viewer;
  if (!ready || !activeViewer || !current.walk || walkingPending) return;
  const place = current;
  const directly = place === entrance;
  const sequence = ++request;
  walkingPending = true;
  captureMouse();
  updateInterface();
  try {
    const space = await activeViewer.prepareWalk();
    if (sequence !== request) return;
    const spawn = place.walk;
    if (!spawn || !space.canSpawn(spawn)) throw new Error('Titik masuk berada di luar permukaan pijak.');
    walkingPending = false;
    const enter = () => {
      mode = activeViewer.startWalking(directly) ? 'walk' : 'view';
      if (mode === 'walk') {
        setList(false);
        canvas.focus({ preventScroll: true });
      } else {
        releaseMouse();
      }
      updateInterface();
    };
    if (directly) {
      enter();
    } else {
      mode = 'flight';
      updateInterface();
      activeViewer.travel({ ...place, eye: spawn, look: place.walkLook ?? place.look }, enter, true);
    }
  } catch (error) {
    if (sequence !== request) return;
    walkingPending = false;
    releaseMouse();
    updateInterface();
    hint.textContent = 'Jalur belum siap. Coba lagi.';
    console.warn(error);
  }
}

function exitWalk() {
  if (mode !== 'walk' || !viewer) return;
  mode = 'flight';
  releaseMouse();
  updateInterface();
  viewer.travel(current, () => {
    mode = 'view';
    updateInterface();
    action.focus({ preventScroll: true });
  });
}

reset.addEventListener('click', () => go(overview));
element('wordmark').addEventListener('click', (event) => { event.preventDefault(); go(overview); });
action.addEventListener('click', () => {
  if (mode === 'overview') go(entrance);
  else if (mode === 'flight') viewer?.skip();
  else if (mode === 'walk') exitWalk();
  else if (mode === 'view' && current.walk) void beginWalk();
  else { setList(true); locationButtons[0].focus(); }
});
display.addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await root.requestFullscreen();
  } catch { display.hidden = true; }
});
document.addEventListener('fullscreenchange', () => {
  display.innerHTML = icon(document.fullscreenElement ? 'shrink' : 'expand');
  display.setAttribute('aria-label', document.fullscreenElement ? 'Keluar layar penuh' : 'Layar penuh');
  display.title = display.getAttribute('aria-label')!;
});

const movementKeys = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight', 'KeyC']);
window.addEventListener('keydown', (event) => {
  if (event.code === 'Escape') {
    if (mode === 'walk' || walkingPending) {
      releaseMouse();
      if (!list.hidden) { setList(false); toggle.focus(); }
    }
    else if (mode === 'flight') {
      releaseMouse();
      viewer?.skip();
    }
    else if (!list.hidden) { setList(false); toggle.focus(); }
    return;
  }
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  if (mode !== 'walk' || !(document.pointerLockElement === canvas || dragLook || touchInput())
    || !movementKeys.has(event.code)) return;
  event.preventDefault();
  viewer?.press(event.code, true);
});
window.addEventListener('keyup', (event) => viewer?.press(event.code, false));
window.addEventListener('blur', () => viewer?.clearInput());
document.addEventListener('visibilitychange', () => { if (document.hidden) viewer?.clearInput(); });

let lookPointer: { id: number; x: number; y: number } | undefined;
let dragDistance = 0;

function releaseMouse() {
  wantsLock = false;
  viewer?.clearInput();
  if (document.pointerLockElement === canvas) document.exitPointerLock();
}

function captureMouse() {
  if (touchInput() || document.pointerLockElement === canvas || wantsLock) return;
  wantsLock = true;
  const fallbackLook = () => {
    if (!wantsLock || document.pointerLockElement === canvas) return;
    wantsLock = false;
    dragLook = true;
    updateInterface();
  };
  try {
    void Promise.resolve(canvas.requestPointerLock()).catch(fallbackLook);
  } catch {
    fallbackLook();
  }
}

canvas.addEventListener('pointerdown', (event) => {
  if (mode !== 'walk' || lookPointer !== undefined || event.button !== 0 || document.pointerLockElement === canvas) return;
  dragDistance = 0;
  lookPointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
  canvas.setPointerCapture(event.pointerId);
});
canvas.addEventListener('pointermove', (event) => {
  if (!lookPointer || event.pointerId !== lookPointer.id) return;
  const dx = event.clientX - lookPointer.x;
  const dy = event.clientY - lookPointer.y;
  dragDistance += Math.hypot(dx, dy);
  viewer?.drag(dx, dy);
  lookPointer.x = event.clientX;
  lookPointer.y = event.clientY;
});
canvas.addEventListener('lostpointercapture', () => { lookPointer = undefined; });
root.addEventListener('click', (event) => {
  if (event.target instanceof Element && event.target.closest('button, a, #joystick')) return;
  if (mode === 'view' && current === entrance) {
    void beginWalk();
  } else if (mode === 'walk' && dragDistance <= 5 && (!('pointerType' in event) || event.pointerType === 'mouse')) {
    captureMouse();
  }
});
document.addEventListener('pointerlockchange', () => {
  viewer?.clearInput();
  if (document.pointerLockElement === canvas) {
    if (!wantsLock) document.exitPointerLock();
    else dragLook = false;
  } else {
    wantsLock = false;
  }
  updateInterface();
});
document.addEventListener('mousemove', (event) => {
  if (mode === 'walk' && document.pointerLockElement === canvas) viewer?.drag(event.movementX, event.movementY);
});

function moveJoystick(event: PointerEvent) {
  if (!joystick.hasPointerCapture(event.pointerId)) return;
  const box = joystick.getBoundingClientRect();
  const x = event.clientX - box.left - box.width / 2;
  const z = event.clientY - box.top - box.height / 2;
  const ratio = Math.max(33, Math.hypot(x, z));
  viewer?.joystick(x / ratio, z / ratio);
  stick.style.translate = (33 * x / ratio) + 'px ' + (33 * z / ratio) + 'px';
}

joystick.addEventListener('pointerdown', (event) => {
  joystick.setPointerCapture(event.pointerId);
  moveJoystick(event);
});
joystick.addEventListener('pointermove', moveJoystick);
joystick.addEventListener('lostpointercapture', () => {
  viewer?.joystick(0, 0);
  stick.style.translate = '';
});

function useGallery(error: unknown) {
  console.warn('Penampil 3D tidak tersedia.', error);
  ready = false;
  fallback = true;
  walkingPending = false;
  mode = 'still';
  releaseMouse();
  delete root.dataset.ready;
  showStill(current);
  label.textContent = 'Tur 3D belum dapat ditampilkan';
  progress.hidden = true;
  retry.hidden = false;
  load.hidden = false;
  updateInterface();
}

async function start() {
  releaseMouse();
  dragLook = false;
  viewer?.dispose();
  current = entrance;
  fallback = false;
  ready = false;
  mode = 'view';
  load.hidden = false;
  load.classList.remove('load-compact');
  retry.hidden = true;
  progress.hidden = false;
  progress.removeAttribute('value');
  label.textContent = 'Menyiapkan model 3D';
  showStill(entrance);
  updateInterface();
  try {
    viewer = new Viewer(canvas, updateMarkers, () => useGallery('WebGL context lost'));
    const active = viewer;
    const collisionReady = active.prepareWalk().catch(() => undefined);
    await active.load((fraction) => {
      if (fraction === undefined) return;
      progress.value = fraction;
      label.textContent = fraction >= 1 ? 'Menata cahaya dan material' : 'Memuat model 3D · ' + Math.round(fraction * 100) + '%';
    });
    await collisionReady;
    load.hidden = true;
    root.dataset.ready = 'true';
    ready = true;
    updateInterface();
    const afterIntro = () => {
      if (active !== viewer || !ready) return;
      void active.prefetch();
      void active.prepareWalk().catch(() => { /* The walk action can retry a failed download. */ });
    };
    if ('requestIdleCallback' in window) window.requestIdleCallback(afterIntro, { timeout: 2300 });
    else setTimeout(afterIntro, 1200);
    if (import.meta.env.DEV) Object.assign(window, { villaDebug: active, villaGo: go, villaPlaces: places });
  } catch (error) { useGallery(error); }
}

retry.addEventListener('click', () => void start());
void start();
