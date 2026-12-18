/**
 * AudioWorklet: downsample the microphone (usually 44.1/48 kHz float) to
 * 16 kHz mono 16-bit PCM and post ~100 ms frames to the main thread.
 * Downsampling uses box-filter averaging which is sufficient for speech
 * recognition and works in every browser (Firefox refuses mismatched
 * AudioContext sample rates on MediaStream sources).
 */
class PcmDownsampler extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / 16000;
    this.frameSize = 1600; // 100 ms @ 16 kHz
    this.out = new Int16Array(this.frameSize);
    this.outIndex = 0;
    this.acc = 0;
    this.accCount = 0;
    this.pos = 0; // fractional position within the current output sample
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0) return true;
    const ch0 = input[0];
    const ch1 = input[1];
    for (let i = 0; i < ch0.length; i++) {
      const s = ch1 ? (ch0[i] + ch1[i]) * 0.5 : ch0[i];
      this.acc += s;
      this.accCount++;
      this.pos += 1;
      if (this.pos >= this.ratio) {
        this.pos -= this.ratio;
        let v = this.acc / this.accCount;
        this.acc = 0;
        this.accCount = 0;
        v = Math.max(-1, Math.min(1, v));
        this.out[this.outIndex++] = v < 0 ? v * 0x8000 : v * 0x7fff;
        if (this.outIndex === this.frameSize) {
          const frame = this.out.slice(0);
          this.port.postMessage(frame.buffer, [frame.buffer]);
          this.outIndex = 0;
        }
      }
    }
    return true;
  }
}

registerProcessor('pcm-downsampler', PcmDownsampler);
