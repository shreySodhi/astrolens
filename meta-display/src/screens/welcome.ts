/**
 * First screen on every launch: says what the app is, states the brightness policy, and takes
 * one confirmation before asking for sensor permission.
 *
 * The confirmation is not ceremony — DeviceOrientationEvent.requestPermission() only resolves
 * when it is called from a user gesture, so something has to be pressed before the sky can
 * work at all. This screen makes that press meaningful instead of a bare "allow?" prompt.
 */

import { BRIGHTNESS_LABELS } from '../theme.js';

export class WelcomeScreen {
  readonly element: HTMLDivElement;
  private readonly button: HTMLButtonElement;

  constructor(onContinue: () => void) {
    this.element = document.createElement('div');
    this.element.className = 'screen welcome';
    this.element.innerHTML = `
      <h1>AstroLens</h1>
      <div class="tagline">Point your head at the sky. Constellations draw themselves.</div>
      <div class="welcome-notes">
        <div class="note"><b>Starting dim.</b> Brightness is at
          <b>${BRIGHTNESS_LABELS[0]}</b> to protect your night vision — full dark adaptation
          takes 20 minutes to build and seconds of bright light to lose. Press ▲ any time in
          the sky to raise it.</div>
        <div class="note"><b>Right eye only.</b> The display sits in the right lens. Sight
          with your right eye and close the left.</div>
        <div class="note"><b>Next: aim at the Moon</b> once, so the display learns where it
          is really pointing.</div>
      </div>
      <button class="focusable" id="welcome-go">Enter · begin</button>
    `;
    this.button = this.element.querySelector<HTMLButtonElement>('#welcome-go')!;
    this.button.addEventListener('click', onContinue);
  }

  activate(): void {
    this.button.focus();
  }

  handleKey(key: string): boolean {
    if (key === 'Enter') {
      this.button.click();
      return true;
    }
    return false;
  }
}
