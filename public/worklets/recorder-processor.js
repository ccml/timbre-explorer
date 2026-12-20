/**
 * Enregistre l'entrée (micro) en mono dans une mémoire réservée d'avance : rien
 * n'est alloué dans process(). Le son est rendu (transféré) quand on envoie
 * { type: 'stop' } ou quand la mémoire est pleine, dans un message
 * { type: 'done', samples, length }.
 */
class RecorderProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const seconds = options?.processorOptions?.seconds ?? 15;
    this.buffer = new Float32Array(Math.ceil(seconds * sampleRate));
    this.length = 0;
    this.done = false;
    this.port.onmessage = ({ data }) => {
      if (data?.type === 'stop') {
        this.finish();
      }
    };
  }

  process(inputs) {
    if (this.done) {
      return false;
    }
    const channels = inputs[0];
    if (channels && channels.length > 0) {
      const frames = channels[0].length;
      const count = Math.min(frames, this.buffer.length - this.length);
      const scale = 1 / channels.length;
      for (let i = 0; i < count; i++) {
        let sum = 0;
        for (let c = 0; c < channels.length; c++) {
          sum += channels[c][i];
        }
        this.buffer[this.length + i] = sum * scale;
      }
      this.length += count;
      if (this.length >= this.buffer.length) {
        this.finish();
      }
    }
    return !this.done;
  }

  finish() {
    if (this.done) {
      return;
    }
    this.done = true;
    // Transférée, la mémoire n'appartient plus au processeur : il s'arrête là.
    const samples = this.buffer;
    this.port.postMessage({ type: 'done', samples, length: this.length }, [samples.buffer]);
  }
}

registerProcessor('recorder-processor', RecorderProcessor);
