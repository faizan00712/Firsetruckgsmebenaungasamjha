import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Briefcase,
  Camera,
  Check,
  ChevronDown,
  CloudRain,
  Compass,
  Gauge,
  Lightbulb,
  MapPin,
  Pause,
  Play,
  RotateCcw,
  Settings2,
  Sun,
  Truck,
  X,
} from 'lucide-react';
import { createDelivery, DEMO_JOBS, formatEuro, getDeliveryProgress, readCareerSave, settleDelivery, writeCareerSave } from './game/career.js';
import { TruckGame } from './game/TruckGame.js';

const initialTelemetry = {
  speedKmh: 0,
  rpm: 720,
  gear: 1,
  gearMode: 'D',
  fuel: 620,
  fuelPercent: 100,
  distanceKm: 0,
  damage: 0,
  view: 'FOLLOW',
  timeOfDay: 'DAY',
  weather: 'CLEAR',
  headlights: false,
  trafficCount: 0,
  trafficReady: false,
  offRoad: false,
};

const QUALITY_LABELS = ['LOW', 'MEDIUM', 'HIGH', 'ULTRA'];

function readBrowserCareerSave() {
  try { return readCareerSave(window.localStorage); } catch { return readCareerSave(null); }
}

function persistBrowserCareerSave(save) {
  try { return writeCareerSave(save, window.localStorage); } catch { return false; }
}

function Speedometer({ speed, gearMode, gear }) {
  const max = 120;
  const progress = Math.min(1, Math.max(0, speed / max));
  const arcLength = 224;
  return (
    <div className="speedometer" aria-label={`Speed ${speed} kilometres per hour`}>
      <svg className="speed-arc" viewBox="0 0 128 128" aria-hidden="true">
        <circle className="speed-track" cx="64" cy="64" r="47" />
        <circle className="speed-fill" cx="64" cy="64" r="47" strokeDasharray={`${arcLength} 296`} strokeDashoffset={arcLength * (1 - progress)} />
        <circle className="speed-tick" cx="64" cy="64" r="37" />
      </svg>
      <div className="speed-readout">
        <span className="speed-value">{String(speed).padStart(2, '0')}</span>
        <span className="speed-unit">KM/H</span>
      </div>
      <div className="speed-gear"><span>{gearMode === 'D' ? `D${gear}` : gearMode}</span><small>GEAR</small></div>
    </div>
  );
}

function ControlButton({ label, icon: Icon, onPress, onRelease, tone = 'neutral', className = '', children }) {
  const release = (event) => {
    event.preventDefault();
    onRelease?.();
  };
  return (
    <button
      type="button"
      className={`control-button ${tone} ${className}`}
      aria-label={label}
      onPointerDown={(event) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture?.(event.pointerId);
        onPress?.();
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onContextMenu={(event) => event.preventDefault()}
    >
      {children ?? (Icon ? <Icon size={21} strokeWidth={1.8} /> : null)}
      <span>{label}</span>
    </button>
  );
}

function App() {
  const canvasHost = useRef(null);
  const game = useRef(null);
  const [telemetry, setTelemetry] = useState(initialTelemetry);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [paused, setPaused] = useState(false);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const [careerBalance, setCareerBalance] = useState(() => readBrowserCareerSave().balance);
  const [jobOpen, setJobOpen] = useState(false);
  const [activeJob, setActiveJob] = useState(null);
  const [deliveredJobs, setDeliveredJobs] = useState(() => readBrowserCareerSave().deliveredJobs);
  const toastTimer = useRef(0);

  const showToast = useCallback((message) => {
    if (!message) return;
    setToast(message);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 2300);
  }, []);

  useEffect(() => {
    if (!canvasHost.current) return undefined;
    let instance;
    try {
      instance = new TruckGame(canvasHost.current, {
        onTelemetry: (next) => setTelemetry((current) => ({ ...current, ...next })),
        onEvent: (event) => {
          if (event.type === 'warning') showToast(event.message);
          if (event.type === 'collision') showToast('BARRIER CONTACT  ·  ease off and steer back');
        },
      });
      game.current = instance;
    } catch (cause) {
      console.error('FAIZAN TRUCK could not initialise WebGL:', cause);
      setError('3D graphics could not start on this device. Try a browser with WebGL enabled, then reload the drive.');
    }
    return () => {
      instance?.dispose();
      game.current = null;
      window.clearTimeout(toastTimer.current);
    };
  }, [showToast]);

  useEffect(() => {
    const activeKeys = new Set();
    const updateKeys = () => {
      if (!game.current) return;
      const left = activeKeys.has('ArrowLeft') || activeKeys.has('KeyA');
      const right = activeKeys.has('ArrowRight') || activeKeys.has('KeyD');
      game.current.setControl('throttle', activeKeys.has('ArrowUp') || activeKeys.has('KeyW'));
      game.current.setControl('brake', activeKeys.has('ArrowDown') || activeKeys.has('KeyS') || activeKeys.has('Space'));
      game.current.setControl('steer', (right ? 1 : 0) - (left ? 1 : 0));
    };
    const onKeyDown = (event) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) event.preventDefault();
      if (event.repeat) return;
      activeKeys.add(event.code);
      updateKeys();
      if (event.code === 'KeyC') game.current?.cycleCamera();
      if (event.code === 'KeyL') game.current?.toggleHeadlights();
      if (event.code === 'KeyT') game.current?.cycleLighting();
      if (event.code === 'KeyP') {
        setPaused((value) => {
          const next = !value;
          if (next) game.current?.pauseForBackground();
          else game.current?.resume();
          return next;
        });
      }
      if (event.code === 'KeyR') game.current?.setGearMode('R');
      if (event.code === 'KeyN') game.current?.setGearMode('N');
    };
    const onKeyUp = (event) => {
      activeKeys.delete(event.code);
      updateKeys();
    };
    const onBlur = () => {
      activeKeys.clear();
      updateKeys();
    };
    window.addEventListener('keydown', onKeyDown, { passive: false });
    window.addEventListener('keyup', onKeyUp, { passive: false });
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  const press = (name, value = 1) => () => game.current?.setControl(name, value);
  const release = (name) => () => game.current?.setControl(name, 0);
  const togglePause = () => {
    setPaused((value) => {
      const next = !value;
      if (next) game.current?.pauseForBackground();
      else game.current?.resume();
      return next;
    });
  };

  const distanceText = telemetry.distanceKm < 10
    ? `${telemetry.distanceKm.toFixed(1)} km`
    : `${telemetry.distanceKm.toFixed(0)} km`;
  const restStopText = telemetry.restStopPassed
    ? 'PASSED'
    : `${(telemetry.restStopKm ?? 1).toFixed(1)} KM`;

  const deliveryProgress = getDeliveryProgress(activeJob, telemetry.distanceKm);
  const deliveryReady = Boolean(activeJob && deliveryProgress >= 1);
  const chooseJob = (job) => {
    const delivery = createDelivery(job.id, telemetry.distanceKm);
    if (!delivery || deliveredJobs.includes(delivery.id)) return;
    setActiveJob(delivery);
    setJobOpen(false);
    showToast(`${job.cargo.toUpperCase()} · DELIVERY ACCEPTED`);
  };
  const finishDelivery = () => {
    const result = settleDelivery(activeJob, telemetry.distanceKm, { balance: careerBalance, deliveredJobs });
    if (!result) return;
    setCareerBalance(result.save.balance);
    setDeliveredJobs(result.save.deliveredJobs);
    persistBrowserCareerSave(result.save);
    setActiveJob(null);
    showToast(`DELIVERY COMPLETE · ${formatEuro(result.reward)} EARNED`);
  };

  return (
    <main className={`game-shell ${telemetry.weather === 'RAIN' ? 'rain-active' : ''}`}>
      <div className="scene-host" ref={canvasHost} />
      <div className="scene-vignette" aria-hidden="true" />
      <div className="rain-streaks" aria-hidden="true" />
      <div className="hud-layer">
        <header className="topbar">
          <div className="brand-lockup">
            <div className="brand-mark"><Truck size={20} strokeWidth={1.85} /></div>
            <div className="brand-copy"><strong>FAIZAN<span> TRUCK</span></strong><small>EUROPEAN HAULAGE</small></div>
          </div>
          <div className="drive-status">
            <span className="status-dot" />
            <span>FREE DRIVE</span>
            <i />
            <span className="route-name">A 71 <span>·</span> BAVARIA</span>
          </div>
          <div className="top-actions">
            <button className="icon-button" onClick={() => game.current?.cycleLighting()} aria-label="Change time of day" title="Cycle day / dusk / night"><Sun size={17} /><span>{telemetry.timeOfDay}</span></button>
            <button className={`icon-button ${telemetry.weather === 'RAIN' ? 'active' : ''}`} onClick={() => game.current?.toggleWeather()} aria-label="Toggle rain" title="Toggle rain"><CloudRain size={17} /><span>{telemetry.weather}</span></button>
            <button className="icon-button career-button" onClick={() => setJobOpen(true)} aria-label="Open career deliveries" title="Career and deliveries"><Briefcase size={16} /><span>CAREER · {formatEuro(careerBalance)}</span></button>
            <button className="icon-button" onClick={() => setSettingsOpen(true)} aria-label="Open graphics settings" title="Graphics settings"><Settings2 size={18} /><span>SETUP</span></button>
          </div>
        </header>

        <div className="route-chip"><MapPin size={14} /><span>GERMANY</span><b>·</b><span>RIGHT-HAND TRAFFIC</span></div>
        {activeJob && (
          <section className="job-tracker" aria-label="Active delivery">
            <div className="job-tracker-label"><span>ACTIVE LOAD</span><b>{formatEuro(activeJob.reward)}</b></div>
            <strong>{activeJob.cargo}</strong>
            <small>{activeJob.detail}</small>
            <div className="job-progress"><i style={{ width: `${deliveryProgress * 100}%` }} /></div>
            <div className="job-tracker-foot"><span>{deliveryReady ? 'DELIVERY READY' : `${Math.max(0, activeJob.distanceKm * (1 - deliveryProgress)).toFixed(1)} KM TO GO`}</span>
              {deliveryReady && <button onClick={finishDelivery}>DELIVER <Check size={12} /></button>}
            </div>
          </section>
        )}

        <section className="route-card" aria-label="Route information">
          <div className="route-card-top"><span className="route-kicker">UP NEXT</span><span className="route-badge">A 71</span></div>
          <strong>ERFURT <span>→</span> NÜRNBERG</strong>
          <div className="route-progress"><i style={{ width: `${telemetry.restStopProgress ?? 0}%` }} /></div>
          <div className="route-card-foot"><span><Compass size={12} /> HEADING SOUTH</span><span>REST STOP <b>{restStopText}</b></span></div>
        </section>

        <div className="right-shortcuts">
          <button className="shortcut" onClick={() => game.current?.cycleCamera()} aria-label={`Change camera, current ${telemetry.view}`}>
            <Camera size={18} /><span>VIEW</span><b>{telemetry.view}</b>
          </button>
          <button className={`shortcut ${telemetry.headlights ? 'lit' : ''}`} onClick={() => game.current?.toggleHeadlights()} aria-label="Toggle headlights">
            <Lightbulb size={18} /><span>LIGHTS</span><b>{telemetry.headlights ? 'ON' : 'OFF'}</b>
          </button>
        </div>

        <div className="lower-hud">
          <div className="left-hud">
            <Speedometer speed={telemetry.speedKmh} gearMode={telemetry.gearMode} gear={telemetry.gear} />
            <div className="trip-stack">
              <div className="trip-readout"><span>TRIP</span><strong>{distanceText}</strong></div>
              <div className="trip-readout"><span>FUEL</span><strong>{telemetry.fuel} <small>L</small></strong></div>
              <div className="fuel-meter"><i style={{ width: `${telemetry.fuelPercent}%` }} /></div>
            </div>
          </div>

          <div className="center-hud">
            <div className="rpm-header"><span>ENGINE LOAD</span><strong><b>{telemetry.rpm}</b><small> RPM</small></strong></div>
            <div className="rpm-meter" aria-label={`Engine speed ${telemetry.rpm} RPM`}>
              {Array.from({ length: 18 }, (_, index) => <i key={index} className={index < telemetry.rpm / 145 ? (index > 14 ? 'hot' : 'on') : ''} />)}
            </div>
            <div className="dash-foot"><span>EURO VI</span><i /><span>6×2 TRACTOR</span><i /><span>{telemetry.timeOfDay}</span></div>
          </div>

            <div className="right-hud">
            <div className="gear-selector" aria-label="Transmission selector">
              <span className="gear-caption">TRANSMISSION</span>
              {['D', 'N', 'R'].map((mode) => (
                <button key={mode} className={telemetry.gearMode === mode ? 'selected' : ''} onClick={() => game.current?.setGearMode(mode)} aria-label={`Select ${mode === 'D' ? 'drive' : mode === 'N' ? 'neutral' : 'reverse'} gear`}>{mode}</button>
              ))}
            </div>
            <button className={`pause-button ${paused ? 'paused' : ''}`} onClick={togglePause} aria-label={paused ? 'Resume drive' : 'Pause drive'}>
              {paused ? <Play size={17} fill="currentColor" /> : <Pause size={17} fill="currentColor" />}
              <span>{paused ? 'RESUME' : 'PAUSE'}</span>
            </button>
          </div>
        </div>

        <div className="touch-controls" aria-label="Touch driving controls">
          <div className="steering-pad">
            <ControlButton label="STEER LEFT" icon={ArrowLeft} tone="steer" onPress={press('steer', -1)} onRelease={release('steer')} />
            <ControlButton label="STEER RIGHT" icon={ArrowRight} tone="steer" onPress={press('steer', 1)} onRelease={release('steer')} />
          </div>
          <div className="pedal-pad">
            <ControlButton label="BRAKE" icon={ArrowDown} tone="brake" onPress={press('brake')} onRelease={release('brake')} />
            <ControlButton label="ACCELERATE" icon={ArrowUp} tone="accelerate" onPress={press('throttle')} onRelease={release('throttle')} />
          </div>
        </div>

        <div className="bottom-hint"><span className="keycap">W</span><span className="keycap">A</span><span className="keycap">S</span><span className="keycap">D</span><small>DRIVE</small><i /> <span className="keycap wide">C</span><small>CAMERA</small><i /><span className="keycap wide">SPACE</span><small>BRAKE</small></div>
        <div className={`road-alert ${telemetry.offRoad ? 'visible' : ''}`}><span /> SHOULDER / BARRIER</div>
      </div>

      {jobOpen && (
        <div className="jobs-backdrop" role="presentation" onPointerDown={(event) => { if (event.target === event.currentTarget) setJobOpen(false); }}>
          <section className="jobs-panel" role="dialog" aria-modal="true" aria-labelledby="career-heading">
            <div className="settings-heading">
              <div><span className="settings-eyebrow">CAREER · DISPATCH</span><h2 id="career-heading">Delivery board</h2></div>
              <button className="close-button" onClick={() => setJobOpen(false)} aria-label="Close deliveries"><X size={18} /></button>
            </div>
            <p className="settings-description">Take a local freight contract, drive the required distance, then return here to claim your pay.</p>
            <div className="career-balance-card"><span>HAULAGE FUNDS</span><strong>{formatEuro(careerBalance)}</strong><small>{deliveredJobs.length} completed · saved on this device</small></div>
            {activeJob ? (
              <div className="career-active-card">
                <div className="job-tracker-label"><span>LOAD ASSIGNED</span><b>{formatEuro(activeJob.reward)}</b></div>
                <strong>{activeJob.cargo}</strong><small>{activeJob.detail}</small>
                <div className="job-progress"><i style={{ width: `${deliveryProgress * 100}%` }} /></div>
                <div className="job-tracker-foot"><span>{deliveryReady ? 'READY TO DELIVER' : `${(activeJob.distanceKm * (1 - deliveryProgress)).toFixed(1)} KM REMAINING`}</span></div>
                <button className="job-cancel" onClick={() => { setActiveJob(null); setJobOpen(false); showToast('DELIVERY CANCELLED · NO FEE'); }}>ABANDON LOAD</button>
              </div>
            ) : (
              <div className="delivery-list">
                {DEMO_JOBS.map((job) => {
                  const completed = deliveredJobs.includes(job.id);
                  return (
                    <article className={`delivery-card ${completed ? 'completed' : ''}`} key={job.id}>
                      <div className="delivery-card-top"><span>ERFURT → NÜRNBERG</span><b>{formatEuro(job.reward)}</b></div>
                      <h3>{job.cargo}</h3>
                      <p>{job.detail}</p>
                      <div className="delivery-card-foot"><span><MapPin size={13} /> {job.distanceKm.toFixed(1)} KM ROUTE</span>
                        <button disabled={completed} onClick={() => chooseJob(job)}>{completed ? 'DELIVERED' : 'ACCEPT LOAD'} {!completed && <ArrowRight size={13} />}</button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
            <p className="career-footnote">Career demo only · contracts and balance are stored locally in this browser. No real money or online account.</p>
          </section>
        </div>
      )}

      {settingsOpen && (
        <div className="settings-backdrop" role="presentation" onPointerDown={(event) => { if (event.target === event.currentTarget) setSettingsOpen(false); }}>
          <section className="settings-panel" role="dialog" aria-modal="true" aria-labelledby="settings-heading">
            <div className="settings-heading">
              <div><span className="settings-eyebrow">SIMULATOR OPTIONS</span><h2 id="settings-heading">Drive setup</h2></div>
              <button className="close-button" onClick={() => setSettingsOpen(false)} aria-label="Close settings"><X size={18} /></button>
            </div>
            <p className="settings-description">Adjust the live 3D scene for your device. Low and Medium reduce render resolution and shadow cost.</p>
            <div className="quality-label"><span>GRAPHICS QUALITY</span><b>{telemetry.quality ?? 'HIGH'}</b></div>
            <div className="quality-options">
              {QUALITY_LABELS.map((level, index) => (
                <button key={level} className={(telemetry.quality ?? 'HIGH') === level ? 'current' : ''} onClick={() => { game.current?.setQuality(level); setTelemetry((current) => ({ ...current, quality: level })); }}>
                  <span className={`quality-glyph q-${index}`} />
                  <strong>{level}</strong>
                  {(telemetry.quality ?? 'HIGH') === level && <Check size={14} />}
                </button>
              ))}
            </div>
            <div className="settings-divider" />
            <div className="setting-row"><span>TIME OF DAY</span><button onClick={() => game.current?.cycleLighting()}><Sun size={15} /> {telemetry.timeOfDay} <ChevronDown size={13} /></button></div>
            <div className="setting-row"><span>WEATHER</span><button onClick={() => game.current?.toggleWeather()}><CloudRain size={15} /> {telemetry.weather} <ChevronDown size={13} /></button></div>
            <div className="settings-note"><Gauge size={15} /><span>
              Prototype build · landscape mode recommended · Android APK source is included.<br />
              AI traffic: {telemetry.trafficCount ?? 0} mixed units · {telemetry.trafficReady ? 'LIVE' : 'LOADING'}<br />
              AI traffic models by Daniel Zhabotinsky and Chenzoss · <a href={`${import.meta.env.BASE_URL}models/FAIZAN_AI_TRAFFIC_CREDITS.txt`} target="_blank" rel="noreferrer">asset credits</a> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>.
            </span></div>
          </section>
        </div>
      )}

      {paused && <div className="pause-overlay"><div className="pause-card"><span>FAIZAN TRUCK</span><h2>Drive paused</h2><p>Your rig is safe. Resume when you’re ready.</p><button onClick={togglePause}><Play size={17} fill="currentColor" /> RESUME DRIVE</button></div></div>}
      {toast && <div className="toast-message"><span />{toast}</div>}
      {error && <div className="error-backdrop"><div className="error-card"><Truck size={28} /><h2>3D scene unavailable</h2><p>{error}</p><button onClick={() => window.location.reload()}><RotateCcw size={16} /> TRY AGAIN</button></div></div>}
      <div className="portrait-lock"><div className="phone-orient"><span /><i /></div><strong>ROTATE TO LANDSCAPE</strong><small>FAIZAN TRUCK is built for a wide cab view.</small></div>
    </main>
  );
}

export default App;
