// Created only inside a user gesture and released when the editor closes.
export class NotePreview {
  private context?:AudioContext
  private previous?:OscillatorNode
  async play(midi:number) {
    const context=this.context??=new AudioContext()
    await context.resume()
    if (context.state!=='running') return
    this.stop()
    const voice=context.createOscillator()
    const gain=context.createGain()
    const now=context.currentTime
    voice.frequency.value=440*2**((midi-69)/12)
    voice.type='triangle'
    gain.gain.setValueAtTime(0,now)
    gain.gain.linearRampToValueAtTime(.16,now+.015)
    gain.gain.exponentialRampToValueAtTime(.001,now+.85)
    voice.connect(gain).connect(context.destination)
    voice.start(now)
    voice.stop(now+.9)
    this.previous=voice
  }
  stop() {
    try { this.previous?.stop() } catch { /* Already stopped. */ }
    this.previous=undefined
  }
  close() {
    this.stop()
    void this.context?.close()
    this.context=undefined
  }
}
