/* AudioWorklet for mikrofonen i Leiv (ui/src/tale.ts). Blander ned til mono og sender lyden
   til hovedtråden i biter (Float32), pluss lydnivået (RMS) omtrent 40 ganger i sekundet.
   Ligger i ui/public fordi CSP-en er default-src 'self' (ikke blob:-URL). */
class OpptakProsessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = new Float32Array(8192);
    this.n = 0;
    this.sum = 0;
    this.antall = 0;
    this.ferdig = false;
    this.port.onmessage = (e) => {
      if (e.data === "tom") this.tom();
    };
  }

  send() {
    if (this.n === 0) return;
    const bit = this.buf.slice(0, this.n);
    this.n = 0;
    this.port.postMessage({ type: "lyd", data: bit }, [bit.buffer]);
  }

  /** Send resten og si fra at opptaket er ferdig. */
  tom() {
    this.send();
    this.ferdig = true;
    this.port.postMessage({ type: "ferdig" });
  }

  process(inputs) {
    if (this.ferdig) return false;
    const inn = inputs[0];
    if (inn && inn.length > 0) {
      const kanaler = inn.length;
      const lengde = inn[0].length;
      for (let i = 0; i < lengde; i++) {
        let s = 0;
        for (let k = 0; k < kanaler; k++) s += inn[k][i];
        s /= kanaler;
        this.buf[this.n++] = s;
        this.sum += s * s;
        if (this.n === this.buf.length) this.send();
      }
      this.antall += lengde;
      if (this.antall >= sampleRate / 40) {
        this.port.postMessage({ type: "niva", rms: Math.sqrt(this.sum / this.antall) });
        this.sum = 0;
        this.antall = 0;
      }
    }
    return true;
  }
}

registerProcessor("opptak-prosessor", OpptakProsessor);
