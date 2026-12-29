import { Keyboard } from 'lucide-react';
import { ModalShell } from './ModalShell';

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

export function ShortcutsModal({ open, onClose }: ShortcutsModalProps) {
  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title={
        <span className="flex-val">
          <Keyboard size={20} /> Laptop Keyboard Shortcuts
        </span>
      }
    >
      <div className="shortcuts-grid">
        <div>
          <kbd>M</kbd>
          <span>Toggle SIM (Virtual Shifting) ↔ ERG Mode</span>
        </div>
        <div>
          <kbd>↑</kbd> / <kbd>W</kbd>
          <span>Gear +1 (SIM) or +5W (ERG; Shift = +25W)</span>
        </div>
        <div>
          <kbd>↓</kbd> / <kbd>S</kbd>
          <span>Gear -1 (SIM) or -5W (ERG; Shift = -25W)</span>
        </div>
        <div>
          <kbd>←</kbd> / <kbd>→</kbd>
          <span>Swipe Bike Computer Page (Data / Map / Pacer)</span>
        </div>
        <div>
          <kbd>1</kbd>–<kbd>5</kbd>
          <span>Jump ERG Target to Power Zones Z1–Z5</span>
        </div>
        <div>
          <kbd>Space</kbd>
          <span>Start / Pause / Resume Ride</span>
        </div>
        <div>
          <kbd>B</kbd>
          <span>5-second Sprint Boost (Desk Simulator)</span>
        </div>
        <div>
          <kbd>T</kbd>
          <span>Make a 180° U-Turn</span>
        </div>
        <div>
          <kbd>H</kbd>
          <span>Toggle Minimal Cinema HUD</span>
        </div>
        <div>
          <kbd>C</kbd>
          <span>Cycle 3D Camera (Chase / POV / Side / Drone)</span>
        </div>
        <div>
          <kbd>G</kbd>
          <span>Open Garage (Bikes, Wheels &amp; Apparel)</span>
        </div>
        <div>
          <kbd>F</kbd>
          <span>Toggle Fullscreen Mode</span>
        </div>
        <div>
          <kbd>U</kbd>
          <span>Mute / Unmute Video Audio</span>
        </div>
        <div>
          <kbd>?</kbd>
          <span>Show / Hide This Cheat Sheet</span>
        </div>
      </div>
    </ModalShell>
  );
}
