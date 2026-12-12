interface AndroidBridgeWindow extends Window {
  AndroidExamLock?: {
    playAlarm?: () => void;
    setExamMode?: (active: boolean) => void;
    setExamLock?: (locked: boolean) => void;
    setExitPin?: (pin: string) => void;
  };
  AndroidBridge?: {
    playAlarm?: () => void;
    setExamMode?: (active: boolean) => void;
    setExamLock?: (locked: boolean) => void;
    setExitPin?: (pin: string) => void;
  };
  AndroidCBT?: {
    playAlarm?: () => void;
    setExamMode?: (active: boolean) => void;
    setExamLock?: (locked: boolean) => void;
    setExitPin?: (pin: string) => void;
  };
  Android?: {
    playAlarm?: () => void;
    setExamMode?: (active: boolean) => void;
    setExamLock?: (locked: boolean) => void;
    setExitPin?: (pin: string) => void;
  };
  android?: {
    playAlarm?: () => void;
    setExamMode?: (active: boolean) => void;
    setExamLock?: (locked: boolean) => void;
    setExitPin?: (pin: string) => void;
  };
  __SYAHILL_CBT_EXAM_ACTIVE__?: boolean;
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
}

let sharedAlarmAudioCtx: AudioContext | null = null;
let audioBufferPrimed = false;

export function unlockExamAlarmAudio(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const win = window as AndroidBridgeWindow;
  const AudioCtx = window.AudioContext || win.webkitAudioContext;
  if (!AudioCtx) return null;

  try {
    if (!sharedAlarmAudioCtx || sharedAlarmAudioCtx.state === 'closed') {
      sharedAlarmAudioCtx = new AudioCtx();
      audioBufferPrimed = false;
    }
    const currentCtx = sharedAlarmAudioCtx;
    if (currentCtx) {
      if (currentCtx.state === 'suspended') {
        void currentCtx.resume().catch(() => {});
      }
      if (!audioBufferPrimed) {
        const buffer = currentCtx.createBuffer(1, 1, 22050);
        const source = currentCtx.createBufferSource();
        source.buffer = buffer;
        source.connect(currentCtx.destination);
        source.start(0);
        audioBufferPrimed = true;
      }
    }
    return currentCtx;
  } catch {
    return sharedAlarmAudioCtx;
  }
}

export function playExamSecurityAlarm(): void {
  if (typeof window === 'undefined') return;
  const win = window as AndroidBridgeWindow;

  // Optional Android WebView native bridge fallback/companion alarm
  try {
    win.AndroidExamLock?.playAlarm?.();
    win.AndroidBridge?.playAlarm?.();
    win.AndroidCBT?.playAlarm?.();
    win.Android?.playAlarm?.();
    win.android?.playAlarm?.();
  } catch {
    // Ignore native bridge errors
  }

  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([200, 100, 200, 100, 300]);
    }
  } catch {
    // Ignore vibration errors
  }

  const ctx = unlockExamAlarmAudio();
  if (!ctx) return;

  const scheduleAlarmTones = () => {
    try {
      const start = ctx.currentTime;
      const tones = [
        { freq: 880, offset: 0, duration: 0.16 },
        { freq: 620, offset: 0.2, duration: 0.16 },
        { freq: 940, offset: 0.4, duration: 0.24 },
      ];
      for (const tone of tones) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(tone.freq, start + tone.offset);
        gain.gain.setValueAtTime(0.001, start + tone.offset);
        gain.gain.linearRampToValueAtTime(0.24, start + tone.offset + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.001, start + tone.offset + tone.duration);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start + tone.offset);
        osc.stop(start + tone.offset + tone.duration + 0.02);
      }
    } catch {
      // Ignore Web Audio scheduling errors
    }
  };

  if (ctx.state === 'suspended') {
    void ctx
      .resume()
      .then(() => {
        scheduleAlarmTones();
      })
      .catch(() => {});
  } else {
    scheduleAlarmTones();
  }
}

export function setNativeExamLockState(active: boolean, examId?: string): void {
  if (typeof window === 'undefined') return;
  const win = window as AndroidBridgeWindow;
  win.__SYAHILL_CBT_EXAM_ACTIVE__ = active;
  try {
    win.AndroidExamLock?.setExamMode?.(active);
    win.AndroidExamLock?.setExamLock?.(active);
    win.AndroidBridge?.setExamMode?.(active);
    win.AndroidBridge?.setExamLock?.(active);
    win.AndroidCBT?.setExamMode?.(active);
    win.AndroidCBT?.setExamLock?.(active);
    win.Android?.setExamMode?.(active);
    win.Android?.setExamLock?.(active);
    win.android?.setExamMode?.(active);
    win.android?.setExamLock?.(active);
    window.dispatchEvent(
      new CustomEvent('syahill-cbt-exam-lock', { detail: { active, examMode: active, examId } })
    );
  } catch {
    // Ignore optional native bridge errors
  }
}
