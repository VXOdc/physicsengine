import { Icon } from './icons.jsx';
import { MATERIALS } from '../game/materials.js';
import { SCENES } from '../game/scenes.js';

const TABS = [
  ['simulate', 'Sim'],
  ['inspector', 'Inspect'],
  ['materials', 'Finish'],
  ['debug', 'Debug'],
  ['settings', 'Setup'],
];

function Toggle({ on, onClick }) {
  return <button className={`toggle${on ? ' on' : ''}`} onClick={onClick} aria-pressed={on} />;
}

function Row({ label, value, children }) {
  return (
    <div className="row">
      <span className="row-label">{label}</span>
      {children ?? <span className="row-value">{value}</span>}
    </div>
  );
}

function SceneTab(m) {
  return (
    <>
      <div className="group">
        <div className="group-title">Preset scenes</div>
        <div className="scene-list">
          {SCENES.map((s) => (
            <button
              key={s.id}
              className={m.sceneId === s.id ? 'active' : ''}
              onClick={() => m.onScene(s.id)}
              title={s.description}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <div className="group">
        <div className="group-title">World</div>
        <Row label="Gravity" value={`${m.gravity.toFixed(2)} m/s²`} />
        <input
          type="range" min="-20" max="0" step="0.05" value={m.gravity}
          onChange={(e) => m.onGravity(Number(e.target.value))}
        />
        <Row label="Velocity iters" value={m.velIters} />
        <input
          type="range" min="2" max="32" step="1" value={m.velIters}
          onChange={(e) => m.onVelIters(Number(e.target.value))}
        />
        <Row label="Position iters" value={m.posIters} />
        <input
          type="range" min="1" max="6" step="1" value={m.posIters}
          onChange={(e) => m.onPosIters(Number(e.target.value))}
        />
      </div>

      <div className="row" style={{ gap: 6 }}>
        <button className="btn wide" onClick={m.onResetScene}>Reset scene</button>
        <button className="btn wide" onClick={m.onWakeAll}><Icon name="wake" size={14} /> Wake all</button>
      </div>
      <div className="hint">
        Fixed step 1/120 s · split-impulse position correction · warm-started sequential impulses.
      </div>
    </>
  );
}

function InspectorTab(m) {
  const s = m.selected;
  return (
    <>
      {s ? (
        <>
          <div className="group">
            <div className="group-title">Body #{s.id}</div>
            <div className="kv">
              <span className="k">Shape</span><span className="v">{s.type}</span>
              <span className="k">Mass</span><span className="v">{s.mass.toFixed(3)} kg</span>
              <span className="k">State</span><span className="v">{s.sleeping ? 'sleeping' : 'awake'}</span>
              <span className="k">Speed</span><span className="v">{s.speed.toFixed(2)} m/s</span>
              <span className="k">Position</span>
              <span className="v">{s.position.map((v) => v.toFixed(2)).join(', ')}</span>
              <span className="k">Velocity</span>
              <span className="v">{s.velocity.map((v) => v.toFixed(2)).join(', ')}</span>
            </div>
          </div>

          <div className="group">
            <div className="group-title">Transform</div>
            <div className="scene-list" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
              {[['translate', 'Move'], ['rotate', 'Rotate'], ['off', 'Off']].map(([id, label]) => (
                <button
                  key={id}
                  className={m.gizmoMode === id ? 'active' : ''}
                  onClick={() => m.onGizmoMode(id)}
                >
                  {label}
                </button>
              ))}
            </div>
            <Row label="Snap 10 cm / 15°">
              <Toggle on={m.snap} onClick={() => m.onSnap(!m.snap)} />
            </Row>
            <div className="hint">
              Grab any body to throw it. Turn on Move or Rotate to place it precisely; 1 / 2 switch mode.
            </div>
          </div>

          <div className="group">
            <div className="group-title">Surface</div>
            <Row label={`Friction ${s.friction.toFixed(2)}`} />
            <input
              type="range" min="0" max="1.2" step="0.01" value={s.friction}
              onChange={(e) => m.onEditSelected({ friction: Number(e.target.value) })}
            />
            <Row label={`Restitution ${s.restitution.toFixed(2)}`} />
            <input
              type="range" min="0" max="1" step="0.01" value={s.restitution}
              onChange={(e) => m.onEditSelected({ restitution: Number(e.target.value) })}
            />
          </div>

          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            <button className="btn small" onClick={m.onWakeSelected}>Wake</button>
            <button className="btn small" onClick={m.onSleepSelected}>Sleep</button>
            <button className="btn small" onClick={m.onFocusSelected}><Icon name="camera" size={13} /> Focus</button>
            <button className="btn small danger" onClick={m.onDeleteSelected}><Icon name="trash" size={13} /> Delete</button>
          </div>
          <div className="hint">Sleep is island-based: connected slow bodies sleep together.</div>
        </>
      ) : (
        <div className="group">
          <div className="group-title">Nothing selected</div>
          <div className="hint">
            Use the select tool and click a body to inspect it and grab its move / rotate gizmo.
            Drag a body to pull it with a camera-facing spring; release quickly to throw.
          </div>
        </div>
      )}

      <div className="group">
        <div className="group-title">History</div>
        <div className="row" style={{ gap: 6 }}>
          <button className="btn small" style={{ flex: 1 }} disabled={!m.history.undo} onClick={m.onUndo}>Undo</button>
          <button className="btn small" style={{ flex: 1 }} disabled={!m.history.redo} onClick={m.onRedo}>Redo</button>
        </div>
        <div className="hint">
          Ctrl/Cmd+Z undo · Shift+Ctrl/Cmd+Z redo. Spawns, deletes, joints, material changes and
          gizmo moves are undoable.
        </div>
      </div>
    </>
  );
}

const PRODUCE = MATERIALS.filter((m) => m.produce);
const FINISHES = MATERIALS.filter((m) => !m.produce);

function swatchStyle(mat) {
  if (mat.key === 'glass') return 'linear-gradient(135deg, #e7f3f0, #9fc3c6 60%, #7fa6aa)';
  if (mat.produce) {
    return `radial-gradient(circle at 32% 26%, color-mix(in srgb, ${mat.color} 72%, #fff), ${mat.color} 55%, color-mix(in srgb, ${mat.color} 58%, #241a12))`;
  }
  return `linear-gradient(140deg, ${mat.color}, color-mix(in srgb, ${mat.color} 62%, #0d0a08))`;
}

function MaterialsTab(m) {
  return (
    <>
      <div className="group">
        <div className="group-title">Produce</div>
        <div className="swatches">
          {PRODUCE.map((mat) => (
            <button
              key={mat.key}
              className={`swatch${m.material === mat.key ? ' active' : ''}`}
              style={{ background: swatchStyle(mat) }}
              onClick={() => m.onMaterial(mat.key)}
              title={`${mat.label} · μ ${mat.friction} · e ${mat.restitution}`}
            >
              {mat.label}
            </button>
          ))}
        </div>
        <div className="hint">Fruit and vegetables render as lathe-turned meshes with painted skins.</div>
      </div>
      <div className="group">
        <div className="group-title">Surface finishes</div>
        <div className="swatches">
          {FINISHES.map((mat) => (
            <button
              key={mat.key}
              className={`swatch${m.material === mat.key ? ' active' : ''}`}
              style={{ background: swatchStyle(mat) }}
              onClick={() => m.onMaterial(mat.key)}
              title={`${mat.label} · μ ${mat.friction} · e ${mat.restitution}`}
            >
              {mat.label}
            </button>
          ))}
        </div>
        <div className="hint">
          {m.selected
            ? 'Clicking a preset applies it to the selected body and sets the spawn preset.'
            : 'Sets the preset for newly spawned bodies.'}
        </div>
      </div>
      <div className="group">
        <div className="group-title">Physics pairing</div>
        <Row label="Contact friction" value="√(μA·μB)" />
        <Row label="Restitution" value="max(eA, eB)" />
        <Row label="Bounce threshold" value="0.5 m/s" />
      </div>
    </>
  );
}

function DebugTab(m) {
  const rows = [
    ['grid', 'Floor grid'],
    ['aabbs', 'Broadphase AABBs'],
    ['contacts', 'Contact points'],
    ['joints', 'Joint links'],
    ['sleeping', 'Sleep tint'],
    ['trails', 'Motion trails'],
  ];
  return (
    <>
      <div className="group">
        <div className="group-title">Overlays</div>
        {rows.map(([key, label]) => (
          <Row key={key} label={label}>
            <Toggle on={m.debug[key]} onClick={() => m.onDebug(key)} />
          </Row>
        ))}
      </div>
      <div className="group">
        <div className="group-title">Determinism</div>
        <div className="kv">
          <span className="k">Checksum</span><span className="v">{m.stats.checksum}</span>
          <span className="k">Seed</span><span className="v">{m.stats.seed}</span>
          <span className="k">Steps</span><span className="v">{m.stats.steps}</span>
          <span className="k">Energy</span><span className="v">{m.stats.energy.toFixed(1)} J</span>
          <span className="k">Max penetration</span><span className="v">{(m.stats.maxPenetration * 1000).toFixed(2)} mm</span>
        </div>
        <div className="hint">
          Checksum is an FNV-1a hash over quantized poses and velocities. Same seed and input
          ordering reproduce it exactly.
        </div>
      </div>
    </>
  );
}

function SettingsTab(m) {
  const views = [['iso', 'ISO'], ['front', 'Front'], ['top', 'Top'], ['side', 'Side']];
  return (
    <>
      <div className="group">
        <div className="group-title">Appearance</div>
        <Row label="Light theme">
          <Toggle on={m.theme === 'light'} onClick={() => m.onTheme(m.theme === 'light' ? 'dark' : 'light')} />
        </Row>
        <Row label="Impact sound">
          <Toggle on={m.sound} onClick={() => m.onSound(!m.sound)} />
        </Row>
        <Row label="Ambient occlusion">
          <Toggle on={m.ao} onClick={() => m.onAO(!m.ao)} />
        </Row>
      </div>
      <div className="group">
        <div className="group-title">Camera</div>
        <div className="scene-list" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
          {views.map(([id, label]) => (
            <button key={id} onClick={() => m.onView(id)}>{label}</button>
          ))}
        </div>
        <button className="btn wide" onClick={m.onResetCamera}>Reset camera</button>
      </div>
      <div className="group">
        <div className="group-title">Scene file</div>
        <div className="row" style={{ gap: 6 }}>
          <button className="btn wide" onClick={m.onExport}><Icon name="download" size={13} /> Export</button>
          <button className="btn wide" onClick={m.onImport}><Icon name="upload" size={13} /> Import</button>
        </div>
      </div>
      <div className="group">
        <div className="group-title">Shortcuts</div>
        <div className="kv">
          <span className="k">WASD</span><span className="v">pan camera · Shift faster</span>
          <span className="k">← → / ↑ ↓</span><span className="v">orbit / zoom camera</span>
          <span className="k">Space</span><span className="v">pause / play</span>
          <span className="k">.</span><span className="v">single step</span>
          <span className="k">O / G / T</span><span className="v">debug / grid / trails</span>
          <span className="k">F / R</span><span className="v">focus / reset camera</span>
          <span className="k">1 / 2</span><span className="v">move / rotate gizmo</span>
          <span className="k">Ctrl+Z</span><span className="v">undo · +Shift redo</span>
        </div>
      </div>
    </>
  );
}

export function RightPanel({ open, onToggle, tab, onTab, model }) {
  return (
    <div className="panel-shell">
      {open ? (
        <aside className="panel">
          <div className="panel-head">
            <span className="panel-title">PhysicsOne 3D</span>
            <button className="panel-close" onClick={onToggle} title="Collapse panel">
              <Icon name="chevron" size={15} />
            </button>
          </div>
          <div className="tabs">
            {TABS.map(([id, label]) => (
              <button key={id} className={tab === id ? 'active' : ''} onClick={() => onTab(id)}>
                {label}
              </button>
            ))}
          </div>
          <div className="panel-body">
            {tab === 'simulate' && <SceneTab {...model} />}
            {tab === 'inspector' && <InspectorTab {...model} />}
            {tab === 'materials' && <MaterialsTab {...model} />}
            {tab === 'debug' && <DebugTab {...model} />}
            {tab === 'settings' && <SettingsTab {...model} />}
          </div>
        </aside>
      ) : (
        <button className="panel-toggle" onClick={onToggle} title="Open panel">
          <Icon name="chevron" size={16} />
        </button>
      )}
    </div>
  );
}
