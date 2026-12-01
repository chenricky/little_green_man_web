import AVFoundation
import Foundation
import os

/// Procedural real-time audio synthesizer using AVAudioEngine + AVAudioSourceNode:
/// - 74 BPM swung Lo-Fi Chill BGM (Dm9, G13, Cmaj9, Am9 Rhodes electric piano, sub bass, kick, snare, hi-hat, vinyl crackle)
/// - Warm low-pass filter (smoothly dips underwater & when paused) + stereo ping-pong tape echo
/// - All 24 procedural game SFX (zero external audio files needed)
final class SoundEngine {
    private(set) var muted: Bool = false
    private(set) var bgmEnabled: Bool = true
    private(set) var underwater: Bool = false
    private(set) var paused: Bool = false

    private let engine = AVAudioEngine()
    private var sourceNode: AVAudioSourceNode?
    private var started = false
    private let lock: UnsafeMutablePointer<os_unfair_lock> = {
        let ptr = UnsafeMutablePointer<os_unfair_lock>.allocate(capacity: 1)
        ptr.initialize(to: os_unfair_lock())
        return ptr
    }()

    private let sampleRate: Double = 44100.0

    // Lo-Fi 4-bar progression in C major (MIDI): Dm9, G13, Cmaj9, Am9
    private let chords: [[Int]] = [
        [50, 53, 57, 60, 64],
        [43, 53, 57, 59, 64],
        [48, 52, 55, 59, 62],
        [45, 55, 59, 60, 64],
    ]
    private let bassNotes: [Int] = [38, 43, 36, 45]
    private let melodyNotes: [Int] = [67, 69, 72, 74, 76, 79, 81]
    private let melodyMask: [Int: Int] = [3: 4, 7: 2, 10: 3, 14: 0, 19: 5, 22: 4, 27: 2, 30: 1]

    // Sequencer state (audio thread)
    private var sampleClock: Double = 0
    private var nextStepSample: Double = 44100.0 * 0.25
    private var stepIndex: Int = 0
    private var barCycle: Int = 0

    // Smoothed bus parameters
    private var curMasterGain: Double = 0.85
    private var curBgmGain: Double = 0.62
    private var curBgmCutoff: Double = 1450.0
    private var curVinylGain: Double = 0.05

    // Filter states (one-pole LPF on stereo BGM bus + delay taps)
    private var bgmLpL: Double = 0
    private var bgmLpR: Double = 0
    private var delayLpL: Double = 0
    private var delayLpR: Double = 0

    // Stereo ping-pong tape echo ring buffers (0.275s L, 0.365s R)
    private var delayBufL: [Double]
    private var delayBufR: [Double]
    private var delayIdxL: Int = 0
    private var delayIdxR: Int = 0

    // Vinyl noise generator state
    private var rngState: UInt64 = 0x5EED_CAFE_1234_5678
    private var vinylPink: Double = 0
    private var vinylPop: Double = 0

    // Pre-allocated voice pools (zero allocations on audio thread)
    private enum WaveType: Int {
        case sine, triangle, square, rhodes, subBass, kick, snare, hat, filteredNoise
    }

    private struct Voice {
        var active: Bool = false
        var isBgm: Bool = false
        var type: WaveType = .sine
        var startSample: Double = 0
        var durationSamples: Double = 1
        var attackSamples: Double = 1
        var f0: Double = 440
        var f1: Double = 440
        var vol: Double = 0
        var panL: Double = 1
        var panR: Double = 1
        var phase1: Double = 0
        var phase2: Double = 0
        var phase3: Double = 0
        var lfoPhase: Double = 0
        var lfoRate: Double = 0.55
        var filterState1: Double = 0
        var filterState2: Double = 0
        var lp0: Double = 1200
        var lp1: Double = 300
    }

    private var voices: [Voice] = Array(repeating: Voice(), count: 96)

    init() {
        let lenL = max(1, Int(44100.0 * 0.275))
        let lenR = max(1, Int(44100.0 * 0.365))
        self.delayBufL = Array(repeating: 0, count: lenL)
        self.delayBufR = Array(repeating: 0, count: lenR)
        setupNotifications()
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
        engine.stop()
        lock.deinitialize(count: 1)
        lock.deallocate()
    }

    func start() {
        guard !started else {
            if !engine.isRunning {
                try? engine.start()
            }
            return
        }
        started = true

        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.ambient, mode: .default, options: [.mixWithOthers])
            try session.setActive(true)
        } catch {
            // Continue gracefully even if session setup fails on simulator
        }

        let format = AVAudioFormat(standardFormatWithSampleRate: sampleRate, channels: 2)!
        let node = AVAudioSourceNode(format: format) { [weak self] _, _, frameCount, audioBufferList -> OSStatus in
            guard let self = self else { return noErr }
            let ablPointer = UnsafeMutableAudioBufferListPointer(audioBufferList)
            guard ablPointer.count >= 2,
                  let leftData = ablPointer[0].mData?.assumingMemoryBound(to: Float.self),
                  let rightData = ablPointer[1].mData?.assumingMemoryBound(to: Float.self) else {
                return noErr
            }
            self.render(frameCount: Int(frameCount), left: leftData, right: rightData)
            return noErr
        }

        self.sourceNode = node
        engine.attach(node)
        engine.connect(node, to: engine.mainMixerNode, format: format)

        do {
            try engine.start()
        } catch {
            started = false
        }
    }

    private func setupNotifications() {
        NotificationCenter.default.addObserver(
            forName: AVAudioSession.interruptionNotification,
            object: nil,
            queue: .main
        ) { [weak self] notif in
            guard let self = self,
                  let info = notif.userInfo,
                  let typeVal = info[AVAudioSessionInterruptionTypeKey] as? UInt,
                  let type = AVAudioSession.InterruptionType(rawValue: typeVal) else { return }
            if type == .ended {
                try? AVAudioSession.sharedInstance().setActive(true)
                try? self.engine.start()
            }
        }
    }

    // MARK: - Controls

    func setMuted(_ m: Bool) {
        os_unfair_lock_lock(lock)
        muted = m
        os_unfair_lock_unlock(lock)
    }

    func setBgmEnabled(_ on: Bool) {
        os_unfair_lock_lock(lock)
        bgmEnabled = on
        os_unfair_lock_unlock(lock)
    }

    func setUnderwater(_ v: Bool) {
        os_unfair_lock_lock(lock)
        underwater = v
        os_unfair_lock_unlock(lock)
    }

    func setPaused(_ v: Bool) {
        os_unfair_lock_lock(lock)
        paused = v
        os_unfair_lock_unlock(lock)
    }

    // MARK: - Audio Thread Rendering

    @inline(__always)
    private func nextNoise() -> Double {
        // Fast xorshift64* PRNG (allocation-free)
        rngState ^= rngState >> 12
        rngState ^= rngState << 25
        rngState ^= rngState >> 27
        let val = rngState &* 2685821657736338717
        return Double(Int64(bitPattern: val)) / Double(Int64.max)
    }

    @inline(__always)
    private func hz(_ midi: Int) -> Double {
        440.0 * pow(2.0, Double(midi - 69) / 12.0)
    }

    @inline(__always)
    private func panGains(_ pan: Double) -> (Double, Double) {
        let p = max(-1.0, min(1.0, pan))
        let angle = (p + 1.0) * Double.pi * 0.25
        return (cos(angle), sin(angle))
    }

    private func spawnVoiceLocked(_ v: Voice) {
        for i in 0..<voices.count {
            if !voices[i].active {
                voices[i] = v
                return
            }
        }
        // Steal oldest BGM voice if full
        var stealIdx = 0
        var oldest = Double.greatestFiniteMagnitude
        for i in 0..<voices.count {
            if voices[i].startSample < oldest {
                oldest = voices[i].startSample
                stealIdx = i
            }
        }
        voices[stealIdx] = v
    }

    private func scheduleLofiStepLocked(step: Int, atSample t0: Double) {
        let bar = step / 8
        let sub = step % 8

        if sub == 0 {
            let chord = chords[bar]
            for (i, m) in chord.enumerated() {
                addRhodesLocked(freq: hz(m), start: t0 + Double(i) * 0.022 * sampleRate, dur: 2.95, vol: 0.105, pan: -0.35 + Double(i) * 0.175)
            }
            addSubBassLocked(freq: hz(bassNotes[bar]), start: t0, dur: 2.4, vol: 0.19)
        } else if sub == 5 {
            let chord = chords[bar]
            for i in 1..<chord.count {
                let m = chord[i]
                addRhodesLocked(freq: hz(m), start: t0 + Double(i - 1) * 0.015 * sampleRate, dur: 1.05, vol: 0.048, pan: 0.28 - Double(i - 1) * 0.18)
            }
        }

        if sub == 0 || sub == 5 || (bar % 2 == 1 && sub == 3) {
            addKickLocked(start: t0, vol: sub == 0 ? 0.30 : 0.21)
        }
        if sub == 2 || sub == 6 {
            addSnareLocked(start: t0 + 0.006 * sampleRate, vol: 0.145)
        }
        addHatLocked(start: t0, vol: sub % 2 == 0 ? 0.045 : 0.028)

        if let mIdx = melodyMask[step], (barCycle % 2 == 0 || sub == 3) {
            let idx = (mIdx + (barCycle % 3 == 2 ? 1 : 0)) % melodyNotes.count
            addRhodesLocked(freq: hz(melodyNotes[idx]), start: t0, dur: 1.55, vol: 0.095, pan: step % 2 == 0 ? -0.32 : 0.32)
        }
    }

    private func addRhodesLocked(freq: Double, start: Double, dur: Double, vol: Double, pan: Double) {
        let (pl, pr) = panGains(pan)
        var v = Voice()
        v.active = true
        v.isBgm = true
        v.type = .rhodes
        v.startSample = start
        v.durationSamples = dur * sampleRate
        v.attackSamples = 0.03 * sampleRate
        v.f0 = freq
        v.f1 = freq
        v.vol = vol
        v.panL = pl
        v.panR = pr
        v.lfoRate = 0.52 + abs(nextNoise()) * 0.1
        spawnVoiceLocked(v)
    }

    private func addSubBassLocked(freq: Double, start: Double, dur: Double, vol: Double) {
        var v = Voice()
        v.active = true
        v.isBgm = true
        v.type = .subBass
        v.startSample = start
        v.durationSamples = dur * sampleRate
        v.attackSamples = 0.04 * sampleRate
        v.f0 = freq
        v.f1 = freq
        v.vol = vol
        spawnVoiceLocked(v)
    }

    private func addKickLocked(start: Double, vol: Double) {
        var v = Voice()
        v.active = true
        v.isBgm = true
        v.type = .kick
        v.startSample = start
        v.durationSamples = 0.26 * sampleRate
        v.attackSamples = 0.002 * sampleRate
        v.f0 = 112
        v.f1 = 44
        v.vol = vol
        spawnVoiceLocked(v)
    }

    private func addSnareLocked(start: Double, vol: Double) {
        var v = Voice()
        v.active = true
        v.isBgm = true
        v.type = .snare
        v.startSample = start
        v.durationSamples = 0.18 * sampleRate
        v.attackSamples = 0.001 * sampleRate
        v.f0 = 178
        v.vol = vol
        spawnVoiceLocked(v)
    }

    private func addHatLocked(start: Double, vol: Double) {
        var v = Voice()
        v.active = true
        v.isBgm = true
        v.type = .hat
        v.startSample = start
        v.durationSamples = 0.065 * sampleRate
        v.attackSamples = 0.001 * sampleRate
        v.vol = vol
        spawnVoiceLocked(v)
    }

    private func render(frameCount: Int, left: UnsafeMutablePointer<Float>, right: UnsafeMutablePointer<Float>) {
        os_unfair_lock_lock(lock)

        let targetMaster: Double = muted ? 0.0 : 0.85
        var targetCutoff: Double = 1450.0
        if underwater { targetCutoff = 340.0 }
        if paused { targetCutoff = min(targetCutoff, 800.0) }
        var targetBgm: Double = bgmEnabled ? 0.62 : 0.0
        if paused { targetBgm *= 0.42 }
        let targetVinyl: Double = underwater ? 0.012 : 0.05

        let twoPiOverSR = (2.0 * Double.pi) / sampleRate
        let dLpAlpha = 1.0 - exp(-2.0 * Double.pi * 1100.0 / sampleRate)
        let dLenL = delayBufL.count
        let dLenR = delayBufR.count
        let baseEighthSamples = (60.0 / 74.0 / 2.0) * sampleRate

        for frame in 0..<frameCount {
            // Advance Lo-Fi sequencer
            while sampleClock >= nextStepSample {
                if bgmEnabled {
                    scheduleLofiStepLocked(step: stepIndex, atSample: nextStepSample)
                }
                let even = (stepIndex % 2 == 0)
                nextStepSample += even ? baseEighthSamples * 1.14 : baseEighthSamples * 0.86
                stepIndex = (stepIndex + 1) % 32
                if stepIndex == 0 { barCycle += 1 }
            }

            // Smooth bus controls
            curMasterGain += (targetMaster - curMasterGain) * 0.0008
            curBgmGain += (targetBgm - curBgmGain) * 0.00025
            curBgmCutoff += (targetCutoff - curBgmCutoff) * 0.0002
            curVinylGain += (targetVinyl - curVinylGain) * 0.0002

            var bgmL: Double = 0
            var bgmR: Double = 0
            var sfxL: Double = 0
            var sfxR: Double = 0

            // Cozy vinyl crackle
            if bgmEnabled {
                let n = nextNoise()
                vinylPink = 0.94 * vinylPink + 0.06 * n
                if abs(n) > 0.99992 {
                    vinylPop = 0.55 * (n >= 0 ? 1.0 : -1.0)
                }
                vinylPop *= 0.86
                let vSample = (vinylPink * 0.22 + vinylPop) * curVinylGain
                bgmL += vSample
                bgmR += vSample
            }

            // Render active voices
            for i in 0..<voices.count {
                if !voices[i].active { continue }
                let age = sampleClock - voices[i].startSample
                if age < 0 { continue }
                if age >= voices[i].durationSamples {
                    voices[i].active = false
                    continue
                }

                let dur = voices[i].durationSamples
                let frac = age / dur
                let atk = voices[i].attackSamples
                let env: Double
                if age < atk {
                    env = age / max(1.0, atk)
                } else {
                    let decayFrac = (age - atk) / max(1.0, dur - atk)
                    env = pow(0.0005, decayFrac)
                }

                var sample: Double = 0
                switch voices[i].type {
                case .sine:
                    let freq = voices[i].f0 * pow(max(20.0, voices[i].f1) / max(20.0, voices[i].f0), frac)
                    voices[i].phase1 += freq * twoPiOverSR
                    sample = sin(voices[i].phase1) * env * voices[i].vol

                case .triangle:
                    let freq = voices[i].f0 * pow(max(20.0, voices[i].f1) / max(20.0, voices[i].f0), frac)
                    voices[i].phase1 += freq / sampleRate
                    let p = voices[i].phase1 - floor(voices[i].phase1)
                    let tri = 4.0 * abs(p - 0.5) - 1.0
                    sample = tri * env * voices[i].vol

                case .square:
                    let freq = voices[i].f0 * pow(max(20.0, voices[i].f1) / max(20.0, voices[i].f0), frac)
                    voices[i].phase1 += freq / sampleRate
                    let p = voices[i].phase1 - floor(voices[i].phase1)
                    let sq = p < 0.5 ? 0.7 : -0.7
                    sample = sq * env * voices[i].vol

                case .rhodes:
                    voices[i].lfoPhase += voices[i].lfoRate * twoPiOverSR
                    let wobble = sin(voices[i].lfoPhase) * voices[i].f0 * 0.0022
                    let f = voices[i].f0 + wobble
                    voices[i].phase1 += f * twoPiOverSR
                    voices[i].phase2 += (f * 2.0) * twoPiOverSR
                    voices[i].phase3 += (voices[i].f0 * 3.003) * twoPiOverSR
                    let tSec = age / sampleRate
                    let g2 = 0.16 * exp(-tSec * 3.6)
                    let g3 = 0.24 * exp(-tSec * 15.0)
                    let sig = 0.76 * sin(voices[i].phase1) + g2 * sin(voices[i].phase2) + g3 * sin(voices[i].phase3)
                    sample = sig * env * voices[i].vol

                case .subBass:
                    voices[i].phase1 += voices[i].f0 * twoPiOverSR
                    voices[i].phase2 += (voices[i].f0 * 2.0) * twoPiOverSR
                    sample = (sin(voices[i].phase1) + 0.16 * sin(voices[i].phase2)) * env * voices[i].vol

                case .kick:
                    let kFrac = min(1.0, age / (0.12 * sampleRate))
                    let freq = 112.0 * pow(44.0 / 112.0, kFrac)
                    voices[i].phase1 += freq * twoPiOverSR
                    sample = sin(voices[i].phase1) * env * voices[i].vol

                case .snare:
                    let n = nextNoise()
                    // Bandpass-ish noise + 178 Hz body
                    voices[i].filterState1 += 0.28 * (n - voices[i].filterState1)
                    voices[i].filterState2 += 0.08 * (voices[i].filterState1 - voices[i].filterState2)
                    let bp = voices[i].filterState1 - voices[i].filterState2
                    voices[i].phase1 += 178.0 * twoPiOverSR
                    let bodyEnv = exp(-(age / sampleRate) * 45.0) * 0.42
                    sample = (bp * 1.6 + sin(voices[i].phase1) * bodyEnv) * env * voices[i].vol

                case .hat:
                    let n = nextNoise()
                    voices[i].filterState1 += 0.55 * (n - voices[i].filterState1)
                    let hp = n - voices[i].filterState1
                    sample = hp * env * voices[i].vol

                case .filteredNoise:
                    let n = nextNoise()
                    let cutoff = voices[i].lp0 * pow(max(40.0, voices[i].lp1) / max(40.0, voices[i].lp0), frac)
                    let a = 1.0 - exp(-2.0 * Double.pi * cutoff / sampleRate)
                    voices[i].filterState1 += a * (n - voices[i].filterState1)
                    sample = voices[i].filterState1 * env * voices[i].vol
                }

                if voices[i].isBgm {
                    bgmL += sample * voices[i].panL
                    bgmR += sample * voices[i].panR
                } else {
                    sfxL += sample * voices[i].panL
                    sfxR += sample * voices[i].panR
                }
            }

            // BGM low-pass filter
            let bgmAlpha = 1.0 - exp(-2.0 * Double.pi * curBgmCutoff / sampleRate)
            bgmLpL += bgmAlpha * (bgmL - bgmLpL)
            bgmLpR += bgmAlpha * (bgmR - bgmLpR)

            // Stereo ping-pong tape echo
            let tapL = delayBufL[delayIdxL]
            let tapR = delayBufR[delayIdxR]
            delayLpL += dLpAlpha * (tapL - delayLpL)
            delayLpR += dLpAlpha * (tapR - delayLpR)

            delayBufL[delayIdxL] = bgmLpL + delayLpL * 0.25
            delayBufR[delayIdxR] = delayLpL + delayLpR * 0.25
            delayIdxL = (delayIdxL + 1) % dLenL
            delayIdxR = (delayIdxR + 1) % dLenR

            let bgmOutL = (bgmLpL + delayLpL * 0.28) * curBgmGain
            let bgmOutR = (bgmLpR + delayLpR * 0.28) * curBgmGain

            let mixL = (bgmOutL + sfxL * 0.9) * curMasterGain
            let mixR = (bgmOutR + sfxR * 0.9) * curMasterGain

            // Soft limiter (prevents clipping while preserving warmth)
            left[frame] = Float(tanh(mixL * 1.15))
            right[frame] = Float(tanh(mixR * 1.15))

            sampleClock += 1.0
        }

        os_unfair_lock_unlock(lock)
    }

    // MARK: - SFX Primitives

    private func tone(
        _ type: WaveType,
        _ f0: Double,
        _ f1: Double,
        dur: Double,
        vol: Double,
        delay: Double = 0,
        pan: Double = 0,
        attack: Double = 0.008
    ) {
        os_unfair_lock_lock(lock)
        if !muted {
            let (pl, pr) = panGains(pan)
            var v = Voice()
            v.active = true
            v.isBgm = false
            v.type = type
            v.startSample = sampleClock + delay * sampleRate
            v.durationSamples = max(1, dur * sampleRate)
            v.attackSamples = max(1, attack * sampleRate)
            v.f0 = f0
            v.f1 = f1
            v.vol = vol
            v.panL = pl
            v.panR = pr
            spawnVoiceLocked(v)
        }
        os_unfair_lock_unlock(lock)
    }

    private func noise(dur: Double, vol: Double, delay: Double = 0, lp0: Double = 1200, lp1: Double = 300) {
        os_unfair_lock_lock(lock)
        if !muted {
            var v = Voice()
            v.active = true
            v.isBgm = false
            v.type = .filteredNoise
            v.startSample = sampleClock + delay * sampleRate
            v.durationSamples = max(1, dur * sampleRate)
            v.attackSamples = 0.002 * sampleRate
            v.vol = vol
            v.lp0 = lp0
            v.lp1 = lp1
            spawnVoiceLocked(v)
        }
        os_unfair_lock_unlock(lock)
    }

    private func thud(_ f0: Double, _ f1: Double, dur: Double, vol: Double, delay: Double = 0) {
        tone(.sine, f0, f1, dur: dur, vol: vol * 0.8, delay: delay, pan: 0, attack: 0.004)
        noise(dur: dur * 0.8, vol: vol * 0.5, delay: delay, lp0: f0 * 5, lp1: f1 * 2)
    }

    // MARK: - Game SFX (1:1 parity with audio.js)

    func playBlackHoleWarp() {
        tone(.sine, 310, 135, dur: 0.26, vol: 0.14, attack: 0.02)
        tone(.triangle, 155, 90, dur: 0.28, vol: 0.09, attack: 0.03)
    }

    func playJump() {
        tone(.sine, 270, 510, dur: 0.13, vol: 0.14)
    }

    func playLand(impact: Double = 1.0) {
        thud(135, 58, dur: 0.11, vol: min(0.22, max(0.07, 0.14 * impact)))
    }

    func playCeilingGrab() {
        tone(.triangle, 360, 740, dur: 0.14, vol: 0.15, attack: 0.006)
        tone(.sine, 880, 1120, dur: 0.09, vol: 0.07, delay: 0.04)
    }

    func playCeilingDrop() {
        tone(.triangle, 360, 165, dur: 0.12, vol: 0.12)
    }

    func playCeilingShimmyStep() {
        thud(250, 155, dur: 0.042, vol: 0.055)
    }

    func playGripSlip() {
        tone(.triangle, 460, 150, dur: 0.22, vol: 0.15)
        tone(.sine, 310, 120, dur: 0.18, vol: 0.10, delay: 0.03)
    }

    func playStairStep() {
        thud(210, 130, dur: 0.045, vol: 0.06)
    }

    func playHitWrong() {
        tone(.square, 185, 92, dur: 0.20, vol: 0.10)
    }

    func playPitFall() {
        tone(.triangle, 340, 68, dur: 0.40, vol: 0.18)
    }

    func playFloorAdvanceChime() {
        let notes: [(Double, Double, Double)] = [(440, 0, 0.16), (554.37, 0.09, 0.16), (659.25, 0.18, 0.26)]
        for (hz, d, dur) in notes {
            tone(.triangle, hz, hz, dur: dur, vol: 0.15, delay: d)
        }
    }

    func playFloorSinkRumble() {
        thud(95, 48, dur: 0.45, vol: 0.12)
    }

    func playFloorSettleBoom() {
        thud(120, 42, dur: 0.20, vol: 0.21)
        tone(.sine, 392, 523.25, dur: 0.16, vol: 0.11, delay: 0.06)
    }

    func playEatFlowerChime() {
        tone(.sine, 520, 840, dur: 0.08, vol: 0.16)
        tone(.triangle, 659.25, 659.25, dur: 0.16, vol: 0.15, delay: 0.05, pan: -0.15)
        tone(.triangle, 783.99, 783.99, dur: 0.18, vol: 0.15, delay: 0.11, pan: 0.15)
        tone(.sine, 1046.5, 1046.5, dur: 0.28, vol: 0.14, delay: 0.17)
    }

    func playWaterSplash() {
        thud(260, 95, dur: 0.28, vol: 0.22)
        tone(.sine, 220, 540, dur: 0.16, vol: 0.13, delay: 0.04, pan: -0.2)
        tone(.sine, 310, 690, dur: 0.14, vol: 0.09, delay: 0.10, pan: 0.2)
    }

    func playFireBurn() {
        thud(420, 110, dur: 0.34, vol: 0.22)
        tone(.square, 240, 78, dur: 0.28, vol: 0.08)
    }

    func playBreathRefill() {
        tone(.sine, 420, 780, dur: 0.16, vol: 0.14)
        tone(.sine, 660, 1020, dur: 0.14, vol: 0.09, delay: 0.05, pan: 0.15)
    }

    func playBreathWarnTick() {
        tone(.sine, 310, 240, dur: 0.10, vol: 0.13)
    }

    func playDrownOut() {
        tone(.sine, 380, 120, dur: 0.36, vol: 0.18, delay: 0, pan: -0.1)
        thud(210, 70, dur: 0.32, vol: 0.16, delay: 0.06)
    }

    func playCompanionJoin() {
        let notes: [(Double, Double)] = [(587.33, 0), (783.99, 0.07), (1046.5, 0.14)]
        for (i, (hz, d)) in notes.enumerated() {
            tone(.sine, hz, hz * 1.01, dur: 0.18, vol: 0.13, delay: d, pan: i == 1 ? 0.15 : -0.12)
        }
    }

    func playCompanionEvolve() {
        let notes: [(Double, Double)] = [(523.25, 0), (659.25, 0.06), (783.99, 0.12), (1046.5, 0.18), (1318.51, 0.24)]
        for (i, (hz, d)) in notes.enumerated() {
            tone(.triangle, hz, hz, dur: 0.24, vol: 0.13, delay: d, pan: Double(i - 2) * 0.18)
        }
    }

    func playCompanionLeave() {
        tone(.sine, 523.25, 440, dur: 0.16, vol: 0.11, delay: 0, pan: -0.1)
        tone(.sine, 415.3, 329.63, dur: 0.22, vol: 0.10, delay: 0.11, pan: 0.1)
    }

    func playPitTelegraph(isFire: Bool) {
        if isFire {
            noise(dur: 0.24, vol: 0.085, lp0: 400, lp1: 1200)
        } else {
            tone(.sine, 160, 310, dur: 0.22, vol: 0.08, attack: 0.03)
        }
    }

    func playGeyserErupt() {
        noise(dur: 0.36, vol: 0.17, lp0: 600, lp1: 2400)
        tone(.sine, 210, 680, dur: 0.24, vol: 0.11, pan: -0.18, attack: 0.012)
        tone(.sine, 290, 760, dur: 0.22, vol: 0.09, delay: 0.05, pan: 0.18, attack: 0.012)
    }

    func playFirePillarErupt() {
        noise(dur: 0.40, vol: 0.19, lp0: 500, lp1: 1800)
        tone(.square, 125, 240, dur: 0.28, vol: 0.07, attack: 0.015)
    }
}
