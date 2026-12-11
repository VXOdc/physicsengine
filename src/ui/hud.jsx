import { useEffect, useRef } from 'react';
import { Icon } from './icons.jsx';

export function StatsHud({ label, stats }) {
  const rows = [
    ['FPS', stats.fps.toFixed(0)],
    ['Bodies', String(stats.bodies)],
    ['Awake', String(stats.awake)],
    ['Contacts', String(stats.contacts)],
    ['Step', `${stats.stepMs.toFixed(2)} ms`],
    ['Checksum', stats.checksum],
  ];
  return (
    <div className="stats-hud">
      <div className="scene-name">{label}</div>
      {rows.map(([k, v], i) => (
        <div className="stat" key={k}>
          <span>{k}</span>
          <b className={i === 5 ? 'accent' : ''}>{v}</b>
        </div>
      ))}
    </div>
  );
}

function Graph({ label, data, color = '#e29a63' }) {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth || 116;
    const h = canvas.clientHeight || 28;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);
    if (data.length < 2) return;
    let min = Infinity;
    let max = -Infinity;
    for (const v of data) { if (v < min) min = v; if (v > max) max = v; }
    const span = Math.max(max - min, 1e-6);
    ctx.beginPath();
    for (let i = 0; i < data.length; i++) {
      const x = (i / (data.length - 1)) * (w - 2) + 1;
      const y = h - 3 - ((data[i] - min) / span) * (h - 6);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.lineTo(w - 1, h);
    ctx.lineTo(1, h);
    ctx.closePath();
    ctx.fillStyle = 'rgba(226,154,99,0.12)';
    ctx.fill();
  }, [data, color]);
  return (
    <div className="graph">
      <span>{label}</span>
      <canvas ref={ref} />
    </div>
  );
}

export function Timeline({
  paused, onTogglePause, onStep,
  speed, onSpeed,
  simTime, recording, recordingCount, onToggleRecord,
  hasReplay, replaying, replayProgress, onReplay, onStopReplay, onScrub,
  graphs, onExport, onImport,
}) {
  return (
    <div className="timeline">
      <div className="timeline-main">
        <div className="transport">
          <button className="primary" onClick={onTogglePause} title="Play / pause (Space)">
            <Icon name={paused ? 'play' : 'pause'} size={17} />
          </button>
          <button onClick={onStep} title="Single step (.)">
            <Icon name="step" size={17} />
          </button>
          <div className="sep" />
          <button className={`rec${recording ? ' active' : ''}`} onClick={onToggleRecord} title="Record simulation">
            <Icon name="record" size={15} />
          </button>
          <button onClick={onReplay} disabled={!hasReplay || replaying} title="Replay recording">
            <Icon name="replay" size={17} />
          </button>
          {replaying ? (
            <button className="btn small" onClick={onStopReplay}>Stop</button>
          ) : null}
        </div>

        <div className="speed">
          <span>{speed.toFixed(2)}×</span>
          <input
            type="range" min="0.1" max="2" step="0.05" value={speed}
            onChange={(e) => onSpeed(Number(e.target.value))}
            title="Simulation speed"
          />
        </div>

        <div className="time-readout">{simTime.toFixed(2)} s</div>
        {recording ? <div className="time-readout">{recordingCount} fr</div> : null}

        <div style={{ flex: 1 }} />
        <button className="btn small" onClick={onExport} title="Export scene JSON">
          <Icon name="download" size={13} /> Export
        </button>
        <button className="btn small" onClick={onImport} title="Import scene JSON">
          <Icon name="upload" size={13} /> Import
        </button>
      </div>

      <div className="timeline-graphs">
        <Graph label="Step ms" data={graphs.step} />
        <Graph label="Energy" data={graphs.energy} />
        <div className="scrub">
          <input
            type="range" min="0" max="1" step="0.001"
            value={replayProgress}
            onChange={(e) => onScrub(Number(e.target.value))}
            disabled={!replaying}
            title="Replay scrubber"
          />
        </div>
      </div>
    </div>
  );
}
