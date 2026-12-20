"use client";

type ToneMode = "ringtone" | "ringback";

class CallSoundPlayer {
  private ctx: AudioContext | null = null;
  private timer: number | null = null;
  private mode: ToneMode | null = null;

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      if (!this.ctx) {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === "suspended") {
        void this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  private playTone(
    freqA: number,
    freqB: number,
    durationSec: number,
    volume: number
  ) {
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== "running") return;

    try {
      const now = ctx.currentTime;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(volume, now + 0.03);
      gain.gain.setValueAtTime(volume, now + Math.max(0.04, durationSec - 0.05));
      gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
      gain.connect(ctx.destination);

      const oscA = ctx.createOscillator();
      oscA.type = "sine";
      oscA.frequency.setValueAtTime(freqA, now);
      oscA.connect(gain);

      const oscB = ctx.createOscillator();
      oscB.type = "sine";
      oscB.frequency.setValueAtTime(freqB, now);
      oscB.connect(gain);

      oscA.start(now);
      oscB.start(now);
      oscA.stop(now + durationSec + 0.02);
      oscB.stop(now + durationSec + 0.02);
    } catch {
      // Abaikan jika browser memblokir AudioContext sebelum interaksi user
    }
  }

  start(mode: ToneMode) {
    this.stop();
    this.mode = mode;

    const trigger = () => {
      if (this.mode !== mode) return;
      if (mode === "ringtone") {
        // Nada dering masuk dua ketukan lembut
        this.playTone(587.33, 880, 0.35, 0.07);
        window.setTimeout(() => {
          if (this.mode === "ringtone") {
            this.playTone(659.25, 987.77, 0.35, 0.07);
          }
        }, 420);
      } else {
        // Nada tunggu panggilan keluar
        this.playTone(440, 480, 0.9, 0.035);
      }
    };

    trigger();
    this.timer = window.setInterval(
      trigger,
      mode === "ringtone" ? 2600 : 3200
    );
  }

  playEndBeep() {
    this.playTone(392, 330, 0.18, 0.04);
  }

  playMessageChime() {
    this.playTone(784, 1046.5, 0.14, 0.03);
  }

  stop() {
    this.mode = null;
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
  }
}

export const callSounds = new CallSoundPlayer();
