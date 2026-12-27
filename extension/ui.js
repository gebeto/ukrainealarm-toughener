// On-page control: start/stop, volume and a status line, isolated in a shadow root
// so the map's CSS and ours never touch.

const STYLE = `
  :host { all: initial; }
  .box {
    position: fixed; left: 16px; bottom: 16px; z-index: 2147483000;
    display: flex; flex-direction: column; gap: 8px; min-width: 220px; max-width: 300px;
    padding: 10px 12px; border-radius: 12px;
    background: rgba(24, 24, 27, 0.92); color: #f4f4f5;
    font: 13px/1.35 system-ui, -apple-system, "Segoe UI", sans-serif;
    box-shadow: 0 6px 24px rgba(0, 0, 0, 0.35);
  }
  .row { display: flex; align-items: center; gap: 8px; }
  button {
    font: inherit; font-weight: 600; cursor: pointer; border: 0; border-radius: 8px;
    padding: 6px 12px; background: #e4e4e7; color: #18181b;
  }
  button.playing { background: #3f3f46; color: #f4f4f5; }
  button[hidden] { display: none; }
  button.radar { align-self: flex-start; background: #f97316; color: #18181b; }
  input[type=range] { flex: 1; accent-color: #f4f4f5; }
  .status { color: #d4d4d8; }
  .meter { height: 4px; border-radius: 2px; background: #3f3f46; overflow: hidden; }
  .meter > div { height: 100%; width: 0; background: linear-gradient(90deg, #a1a1aa, #f97316 60%, #dc2626); transition: width .4s; }
  .warn { color: #fbbf24; }
  .title { font-weight: 600; letter-spacing: .02em; }
`;

/**
 * Plain-text status line for a radar reading, also used by tests and logs.
 * @param {{radar:string, km:number|null, approaching:boolean, intensity:number}} state
 */
export function describe(state) {
  const pct = `${Math.round((state.intensity || 0) * 100)}%`;
  switch (state.radar) {
    case 'tracking':
      return { text: `Radar · ${Math.round(state.km)} km · ${state.approaching ? 'closing' : 'not closing'} · ${pct}`, warn: false };
    case 'no target':
      return { text: `Radar on · no target · ${pct}`, warn: false };
    case 'off':
      return { text: 'Radar off: enable it to track targets', warn: false };
    case 'paused':
      return { text: 'Radar paused while the tab is hidden', warn: false };
    default:
      return { text: 'Radar unavailable: sign in with Diia on the map to use it', warn: true };
  }
}

/**
 * @param {{onStart:()=>void, onStop:()=>void, onVolume:(v:number)=>void, onEnableRadar:()=>void, volume:number}} handlers
 */
export function createControl({ onStart, onStop, onVolume, onEnableRadar, volume }) {
  const host = document.createElement('air-tough-control');
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `
    <style>${STYLE}</style>
    <div class="box" role="region" aria-label="Threat music">
      <div class="row"><span class="title">Threat music</span></div>
      <div class="row">
        <button type="button" class="toggle">Start music</button>
        <input class="volume" type="range" min="0" max="1" step="0.01" aria-label="Volume">
      </div>
      <div class="meter" aria-hidden="true"><div></div></div>
      <div class="status" role="status" aria-live="polite">Starting…</div>
      <button type="button" class="radar" hidden>Enable radar</button>
    </div>`;
  const toggle = root.querySelector('.toggle');
  const slider = root.querySelector('.volume');
  const status = root.querySelector('.status');
  const meter = root.querySelector('.meter > div');
  const radar = root.querySelector('.radar');
  let playing = false;

  slider.value = String(volume);
  toggle.addEventListener('click', () => (playing ? onStop() : onStart()));
  radar.addEventListener('click', () => onEnableRadar());
  slider.addEventListener('input', () => onVolume(Number(slider.value)));
  (document.body || document.documentElement).appendChild(host);

  return {
    update(state) {
      const { text, warn } = describe(state);
      if (status.textContent !== text) status.textContent = text;
      status.classList.toggle('warn', warn);
      meter.style.width = `${Math.round((state.intensity || 0) * 100)}%`;
      radar.hidden = state.radar !== 'off';
    },
    setPlaying(value) {
      playing = value;
      toggle.textContent = value ? 'Stop' : 'Start music';
      toggle.classList.toggle('playing', value);
    },
    setVolume(value) {
      if (document.activeElement !== host) slider.value = String(value);
    },
    destroy() {
      host.remove();
    },
  };
}
