"use client";

type ToneMode = "ringtone" | "ringback";

const SOUND_PREF_KEY = "mayora_chat_sound_enabled";

class CallSoundPlayer {
  private ctx: AudioContext | null = null;
  private timer: number | null = null;
  private subTimers: number[] = [];
  private mode: ToneMode | null = null;
  private unlockBound = false;

  isEnabled(): boolean {
    if (typeof window === "undefined") return true;
    try {
      const saved = window.localStorage.getItem(SOUND_PREF_KEY);
      if (saved === "0" || saved === "false") return false;
      return true;
    } catch {
      return true;
    }
  }

  setEnabled(enabled: boolean) {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(SOUND_PREF_KEY, enabled ? "1" : "0");
    } catch {
      // Abaikan error localStorage (mis. private mode)
    }
    if (!enabled) {
      this.stop();
    } else {
      void this.unlock();
    }
  }

  private getOrCreateContext(): AudioContext | null {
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
      return this.ctx;
    } catch {
      return null;
    }
  }

  async unlock(): Promise<boolean> {
    const ctx = this.getOrCreateContext();
    if (!ctx) return false;
    try {
      if (ctx.state === "suspended") {
        await ctx.resume();
      }
      return ctx.state === "running";
    } catch {
      return false;
    }
  }

  /**
   * Mendaftarkan listener sekali untuk membuka blokir AudioContext browser
   * tepat saat pengguna pertama kali mengetuk / mengklik / menekan tombol.
   */
  bindAutoUnlock() {
    if (typeof window === "undefined" || this.unlockBound) return;
    this.unlockBound = true;

    const handler = () => {
      const ctx = this.getOrCreateContext();
      if (!ctx) return;
      if (ctx.state === "suspended") {
        void ctx.resume().then(() => {
          if (ctx.state === "running") cleanup();
        }).catch(() => {});
      } else if (ctx.state === "running") {
        cleanup();
      }
    };

    const cleanup = () => {
      window.removeEventListener("pointerdown", handler);
      window.removeEventListener("touchstart", handler);
      window.removeEventListener("keydown", handler);
      this.unlockBound = false;
    };

    window.addEventListener("pointerdown", handler, { passive: true });
    window.addEventListener("touchstart", handler, { passive: true });
    window.addEventListener("keydown", handler, { passive: true });
  }

  private vibrate(pattern: number | number[]) {
    try {
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        navigator.vibrate(pattern);
      }
    } catch {
      // Abaikan jika browser/iOS tidak mendukung vibrate
    }
  }

  private stopVibration() {
    try {
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        navigator.vibrate(0);
      }
    } catch {
      // Abaikan
    }
  }

  private clearSubTimers() {
    for (const id of this.subTimers) {
      window.clearTimeout(id);
    }
    this.subTimers = [];
  }

  private scheduleNote(
    ctx: AudioContext,
    startAt: number,
    freq: number,
    durationSec: number,
    volume: number,
    type: OscillatorType = "sine"
  ) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startAt);

    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.linearRampToValueAtTime(volume, startAt + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, startAt + durationSec);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startAt);
    osc.stop(startAt + durationSec + 0.02);
  }

  /**
   * Satu hentakan dering bell telepon klasik (modulasi getar metalik).
   */
  private playBellBurst(ctx: AudioContext, startAt: number, durationSec: number, volume: number) {
    const masterGain = ctx.createGain();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();

    // Envelope keseluruhan burst
    masterGain.gain.setValueAtTime(0.0001, startAt);
    masterGain.gain.linearRampToValueAtTime(volume, startAt + 0.015);
    masterGain.gain.setValueAtTime(volume, startAt + Math.max(0.05, durationSec - 0.03));
    masterGain.gain.exponentialRampToValueAtTime(0.0001, startAt + durationSec);
    masterGain.connect(ctx.destination);

    // Modulasi amplitude ~18 Hz untuk efek getar bell telepon nyata
    const trillGain = ctx.createGain();
    trillGain.gain.setValueAtTime(0.6, startAt);
    trillGain.connect(masterGain);

    lfo.type = "sine";
    lfo.frequency.setValueAtTime(18, startAt);
    lfoGain.gain.setValueAtTime(0.4, startAt);
    lfo.connect(lfoGain);
    lfoGain.connect(trillGain.gain);

    // Harmonic gabungan agar terdengar seperti bell nyaring (bukan beep datar)
    const partials: Array<[number, number, OscillatorType]> = [
      [880, 0.55, "sine"],
      [1174.66, 0.35, "sine"],
      [1760, 0.16, "triangle"],
    ];

    const oscs: OscillatorNode[] = [];
    for (const [freq, weight, type] of partials) {
      const osc = ctx.createOscillator();
      const partialGain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, startAt);
      partialGain.gain.setValueAtTime(weight, startAt);
      osc.connect(partialGain);
      partialGain.connect(trillGain);
      osc.start(startAt);
      osc.stop(startAt + durationSec + 0.03);
      oscs.push(osc);
    }

    lfo.start(startAt);
    lfo.stop(startAt + durationSec + 0.03);
    void oscs;
  }

  private playRingtoneCycle(ctx: AudioContext) {
    const now = ctx.currentTime;
    // Pola "kring-kring" dua kali
    this.playBellBurst(ctx, now, 0.42, 0.24);
    this.playBellBurst(ctx, now + 0.56, 0.42, 0.24);
    this.vibrate([380, 140, 380]);
  }

  private playRingbackCycle(ctx: AudioContext) {
    const now = ctx.currentTime;
    this.scheduleNote(ctx, now, 425, 0.85, 0.09, "sine");
    this.scheduleNote(ctx, now, 450, 0.85, 0.06, "sine");
  }

  start(mode: ToneMode) {
    this.stop();
    if (!this.isEnabled()) return;
    this.mode = mode;

    const trigger = () => {
      if (this.mode !== mode || !this.isEnabled()) return;
      void this.unlock().then((ok) => {
        if (!ok || this.mode !== mode) return;
        const ctx = this.ctx;
        if (!ctx) return;
        if (mode === "ringtone") {
          this.playRingtoneCycle(ctx);
        } else {
          this.playRingbackCycle(ctx);
        }
      });
    };

    trigger();
    this.timer = window.setInterval(
      trigger,
      mode === "ringtone" ? 2400 : 3200
    );
  }

  /**
   * Memainkan satu contoh suara bell telepon masuk (untuk tombol Tes Suara).
   */
  playRingtonePreview() {
    if (!this.isEnabled()) return;
    void this.unlock().then((ok) => {
      if (!ok || !this.ctx) return;
      this.playRingtoneCycle(this.ctx);
    });
  }

  playEndBeep() {
    if (!this.isEnabled()) return;
    void this.unlock().then((ok) => {
      if (!ok || !this.ctx) return;
      const now = this.ctx.currentTime;
      this.scheduleNote(this.ctx, now, 480, 0.12, 0.12, "sine");
      this.scheduleNote(this.ctx, now + 0.11, 360, 0.18, 0.1, "sine");
    });
  }

  /**
   * Suara notifikasi pesan masuk: dua nada chime jernih seperti pesan instan.
   */
  playMessageChime() {
    if (!this.isEnabled()) return;
    this.vibrate(70);
    void this.unlock().then((ok) => {
      if (!ok || !this.ctx) return;
      const now = this.ctx.currentTime;
      // Nada pertama (A5 + overtone lembut)
      this.scheduleNote(this.ctx, now, 880, 0.18, 0.2, "sine");
      this.scheduleNote(this.ctx, now, 1760, 0.12, 0.06, "triangle");
      // Nada kedua naik (E6 + overtone lembut)
      this.scheduleNote(this.ctx, now + 0.085, 1318.51, 0.28, 0.22, "sine");
      this.scheduleNote(this.ctx, now + 0.085, 2637.02, 0.18, 0.05, "triangle");
    });
  }

  stop() {
    this.mode = null;
    this.clearSubTimers();
    this.stopVibration();
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
  }
}

export const callSounds = new CallSoundPlayer();
