export function SettingsShortcutsSection() {
  return (
    <div className="settings-section-stack">
      <div className="settings-card">
        <div className="settings-card-header">
          <h3 className="settings-card-title">Shifting &amp; Power</h3>
        </div>
        <div className="shortcuts-section-list">
          <div className="shortcut-row">
            <span className="shortcut-keys">
              <kbd>M</kbd>
            </span>
            <span>Toggle SIM (Virtual Shifting) ↔ ERG Mode</span>
          </div>
          <div className="shortcut-row">
            <span className="shortcut-keys">
              <kbd>↑</kbd> / <kbd>W</kbd>
            </span>
            <span>Gear +1 (SIM) or +5W (ERG; Shift = +25W)</span>
          </div>
          <div className="shortcut-row">
            <span className="shortcut-keys">
              <kbd>↓</kbd> / <kbd>S</kbd>
            </span>
            <span>Gear -1 (SIM) or -5W (ERG; Shift = -25W)</span>
          </div>
          <div className="shortcut-row">
            <span className="shortcut-keys">
              <kbd>1</kbd>–<kbd>5</kbd>
            </span>
            <span>Jump ERG Target to Power Zones Z1–Z5</span>
          </div>
          <div className="shortcut-row">
            <span className="shortcut-keys">
              <kbd>B</kbd>
            </span>
            <span>5-second Sprint Boost (Desk Simulator)</span>
          </div>
        </div>
      </div>

      <div className="settings-card">
        <div className="settings-card-header">
          <h3 className="settings-card-title">Ride Controls</h3>
        </div>
        <div className="shortcuts-section-list">
          <div className="shortcut-row">
            <span className="shortcut-keys">
              <kbd>Space</kbd>
            </span>
            <span>Start / Pause / Resume Ride</span>
          </div>
          <div className="shortcut-row">
            <span className="shortcut-keys">
              <kbd>T</kbd>
            </span>
            <span>Make a 180° U-Turn (3D World only)</span>
          </div>
        </div>
      </div>

      <div className="settings-card">
        <div className="settings-card-header">
          <h3 className="settings-card-title">Bike Computer &amp; View</h3>
        </div>
        <div className="shortcuts-section-list">
          <div className="shortcut-row">
            <span className="shortcut-keys">
              <kbd>←</kbd> / <kbd>→</kbd>
            </span>
            <span>Swipe Bike Computer Page (Data / Map / Pacer)</span>
          </div>
          <div className="shortcut-row">
            <span className="shortcut-keys">
              <kbd>C</kbd>
            </span>
            <span>Cycle 3D Camera — Chase / POV / Side / Drone (3D World only)</span>
          </div>
          <div className="shortcut-row">
            <span className="shortcut-keys">
              <kbd>H</kbd>
            </span>
            <span>Toggle Minimal Cinema HUD</span>
          </div>
          <div className="shortcut-row">
            <span className="shortcut-keys">
              <kbd>G</kbd>
            </span>
            <span>Open Garage (Bikes, Wheels &amp; Apparel)</span>
          </div>
          <div className="shortcut-row">
            <span className="shortcut-keys">
              <kbd>F</kbd>
            </span>
            <span>Toggle Fullscreen Mode</span>
          </div>
          <div className="shortcut-row">
            <span className="shortcut-keys">
              <kbd>U</kbd>
            </span>
            <span>Mute / Unmute Video Audio</span>
          </div>
          <div className="shortcut-row">
            <span className="shortcut-keys">
              <kbd>?</kbd>
            </span>
            <span>Toggle Keyboard Shortcuts</span>
          </div>
        </div>
      </div>
    </div>
  );
}
