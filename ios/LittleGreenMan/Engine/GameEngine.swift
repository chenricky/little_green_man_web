import Combine
import CoreGraphics
import Foundation
import QuartzCore

/// Core game engine: state, input, player physics, floor transitions, ocean breath, high score persistence.
final class GameEngine: ObservableObject {
    let audio: SoundEngine
    let haptics = HapticsManager()

    @Published var hud = HUDState()
    @Published var bgmEnabled: Bool = true
    @Published var muted: Bool = false

    // High scores (persisted in UserDefaults)
    private let bestScoreKey = "lgm.ios.bestScore"
    private let bestFloorKey = "lgm.ios.bestFloor"
    var bestScore: Int = 100
    var bestFloor: Int = 1
    var newBestThisRun: Bool = false

    // Core loop state
    var running: Bool = false
    var paused: Bool = false
    var phase: GamePhase = .spawning
    var gameTime: Double = 0
    var ambientT: Double = 0
    var hitstop: Double = 0
    var shake: CGFloat = 0

    var floorNum: Int = 1
    var score: Int = 100
    var cleanStreak: Int = 0
    var dryFloorsInRow: Int = 1
    var oceanFloorsInRow: Int = 0
    var lastDeathReason: DeathReason? = nil
    var pitSplashTriggered: Bool = false

    // Input state
    var keyLeft: Bool = false
    var keyRight: Bool = false
    var keyUp: Bool = false
    var keyDown: Bool = false
    var keySpace: Bool = false
    var lastSpaceTap: Double = -100
    var spacePressStart: Double = -100
    var lastSpaceHold: Double = 0
    var ignoreSpaceHoldUntilRelease: Bool = false
    var jumpBuffer: Double = 0

    // Player & world
    var p = PlayerState()
    var world: WorldState!
    var transition: FloorTransition? = nil
    var skyFade: SkyFade? = nil
    var stairPromptVisible: Bool = false

    // Ocean breath
    var breath: Double = WC.oceanMaxBreath
    var refilling: Bool = false
    var wasSubmerged: Bool = false
    var breathBubbleAccum: Double = 0
    var lastBreathWarn: Int = 4
    var lowBreathHint: Bool = false

    // Entities & scenery
    var stars: [StarItem] = []
    var clouds: [CloudItem] = []
    var motes: [MoteItem] = []
    var shootingStars: [ShootingStar] = []
    var shootingTimer: Double = 5
    var birds: [BirdItem] = []
    var birdTimer: Double = 3.5

    var fx: [FxItem] = []
    var weather: [WeatherParticle] = []
    var weatherAccum: Double = 0
    var blackHoles: [BlackHole] = []
    var reds: [RedEnemy] = []
    var flowers: [FlowerMan] = []
    var redTimer: Double = 3.2
    var flowerTimer: Double = 4.2
    var streakAccum: Double = 0

    var companions: [Companion] = []
    var leavingCompanions: [Companion] = []
    var companionTier: Int = 1
    var history: [PlayerSnapshot] = []

    var parallaxX: CGFloat = 0
    let oceanWave = WaterWaveSim(columns: 41)
    var oceanAmbientAccum: Double = 0
    var scoreBadTimer: Double = 0
    var scoreGoodTimer: Double = 0

    init(audio: SoundEngine = SoundEngine()) {
        self.audio = audio
        let defaults = UserDefaults.standard
        self.bestScore = max(100, defaults.integer(forKey: bestScoreKey))
        self.bestFloor = max(1, defaults.integer(forKey: bestFloorKey))

        initScenery()
        resetPlayerState()
        self.world = buildWorld(layout: FloorLayout.build(floorNum: 1))
    }

    // MARK: - Player Helpers

    func resetPlayerState() {
        p = PlayerState()
    }

    func squash(_ sx: CGFloat, _ sy: CGFloat) {
        p.sqX = sx
        p.sqY = sy
        p.sqVX = 0
        p.sqVY = 0
    }

    var comboMultiplier: Double {
        if cleanStreak >= 10 { return 2.0 }
        if cleanStreak >= 6 { return 1.5 }
        if cleanStreak >= 3 { return 1.25 }
        return 1.0
    }

    func comboTag() -> String {
        let m = comboMultiplier
        if m >= 2.0 { return " ×2" }
        if m >= 1.5 { return " ×1.5" }
        if m >= 1.25 { return " ×1.25" }
        return ""
    }

    // MARK: - Control API

    func start() {
        audio.start()
        if running { return }
        running = true
        resetLevel()
    }

    func toggleBgm() {
        audio.start()
        bgmEnabled.toggle()
        audio.setBgmEnabled(bgmEnabled)
    }

    func toggleMute() {
        audio.start()
        muted.toggle()
        audio.setMuted(muted)
    }

    func resetLevel() {
        setPaused(false)
        spawnPlayer(targetFloor: 1, resetScore: true)
    }

    func retryFloor() {
        setPaused(false)
        spawnPlayer(targetFloor: floorNum, resetScore: false)
    }

    var canPause: Bool {
        running && (phase == .playing || phase == .spawning || phase == .transitioning)
    }

    func setPaused(_ v: Bool) {
        if v {
            guard canPause, !paused else { return }
            paused = true
            clearInputs()
            audio.setPaused(true)
            syncHud()
        } else {
            guard paused else { return }
            paused = false
            audio.setPaused(false)
            syncHud()
        }
    }

    func togglePause() {
        setPaused(!paused)
    }

    func autoPause() {
        clearInputs()
        if !paused && canPause {
            setPaused(true)
        }
    }

    func clearInputs() {
        keyLeft = false
        keyRight = false
        keyUp = false
        keyDown = false
        if keySpace { spaceUp() }
        keySpace = false
    }

    /// Unified input entry point for touch controls and hardware keyboard.
    func press(_ input: GameInput, down: Bool, isRepeat: Bool = false) {
        audio.start()
        guard running, !paused else { return }
        switch input {
        case .left: keyLeft = down
        case .right: keyRight = down
        case .up: keyUp = down
        case .down: keyDown = down
        case .space:
            if down {
                if isRepeat || keySpace { return }
                keySpace = true
                if phase == .playing { spaceDown() }
            } else {
                keySpace = false
                spaceUp()
            }
        }
    }

    // MARK: - Space State Machine (Hold-to-Jump + Double-Tap Hang / Drop)

    private func spaceDown() {
        let now = CACurrentMediaTime()
        let elapsed = now - lastSpaceTap
        let isDouble = elapsed <= WC.doubleTapWindow && lastSpaceHold < WC.doubleTapMaxFirstHold

        if isDouble {
            lastSpaceTap = -100
            spacePressStart = -100
            p.isJumping = false
            p.jumpHold = 0
            jumpBuffer = 0
            ignoreSpaceHoldUntilRelease = true

            if p.state == .onGround {
                if p.regrabCd > 0 || p.grip <= 0.25 {
                    squash(1.12, 0.90)
                    audio.playGripSlip()
                    haptics.gripSlip()
                    return
                }
                spawnZipStreak(x: p.x + WC.playerWidth / 2, fromY: p.y, toY: WC.groundCeilingY - WC.playerHeight)
                p.hangAngle = 0
                p.hangAngVel = clamp(-p.vx * 0.011, -2.6, 2.6)
                p.sproutVel -= 4.5
                p.state = .hanging
                p.hangAnchored = false
                p.onStairs = false
                p.grounded = false
                p.vx = 0
                p.vy = 0
                audio.playCeilingGrab()
                haptics.ceilingGrab()
            } else {
                p.state = .onGround
                p.hangAnchored = false
                p.grounded = false
                p.hangAngle = 0
                p.hangAngVel = 0
                p.sproutVel += 3.5
                p.vy = -20
                squash(0.88, 1.14)
                audio.playCeilingDrop()
            }
            return
        }

        lastSpaceTap = now
        spacePressStart = now
        lastSpaceHold = 0
        ignoreSpaceHoldUntilRelease = false

        if p.state == .hanging { return }
        if (p.grounded || p.coyote > 0) && !p.onStairs {
            initiateJump()
        } else if !p.onStairs {
            jumpBuffer = WC.jumpBufferTime
        }
    }

    private func spaceUp() {
        let now = CACurrentMediaTime()
        if spacePressStart > 0 {
            lastSpaceHold = now - spacePressStart
        }
        ignoreSpaceHoldUntilRelease = false
        if p.state == .onGround && p.isJumping {
            p.isJumping = false
            if p.vy > 0 { p.vy = 0 }
        }
    }

    private func initiateJump() {
        p.vy = WC.jumpInitialVY
        p.grounded = false
        p.coyote = 0
        jumpBuffer = 0
        p.isJumping = true
        p.jumpHold = 0
        squash(0.76, 1.28)
        for c in companions { c.triggerJump() }
        let cx = p.x + WC.playerWidth / 2
        spawnDust(x: cx, y: p.y, count: 7, color: RGBAColor(250, 250, 250, 0.78))
        spawnRing(x: cx, y: p.y + 2, color: RGBAColor(255, 255, 255, 0.55), maxR: 22)
        disturbGrass(x: cx, radius: 34, impulse: 5.5)
        audio.playJump()
        haptics.jump()
    }

    // MARK: - Spawn & Floor Flow

    func spawnPlayer(targetFloor: Int, resetScore: Bool) {
        if resetScore {
            score = 100
            cleanStreak = 0
            newBestThisRun = false
            dryFloorsInRow = 1
            oceanFloorsInRow = 0
        }
        let keepOcean = !resetScore && world.layout.isOceanFloor
        audio.setUnderwater(false)
        floorNum = targetFloor
        transition = nil
        phase = .spawning
        hitstop = 0
        shake = 0
        lastDeathReason = nil
        pitSplashTriggered = false
        resetBreath(isOcean: keepOcean)
        clearEntities()

        let layout = FloorLayout.build(floorNum: targetFloor, isOceanFloor: keepOcean)
        world = buildWorld(layout: layout)
        skyFade = nil

        redTimer = randomRedInterval()
        flowerTimer = randD(2.6, 4.6)
        lastSpaceTap = -100
        spacePressStart = -100
        lastSpaceHold = 0
        ignoreSpaceHoldUntilRelease = false
        jumpBuffer = 0

        resetPlayerState()
        let spawnX = layout.spawnX
        let holeY = WC.height - 66
        p.x = spawnX - WC.playerWidth / 2
        p.y = holeY - WC.playerHeight / 2
        p.facing = layout.dir
        p.nextFidget = randD(3.5, 5.5)
        p.visible = false

        createBlackHole(x: spawnX, y: holeY, maxR: 32, golden: false) { [weak self] in
            guard let self = self else { return }
            self.p.visible = true
            self.p.x = spawnX - WC.playerWidth / 2
            self.p.y = holeY - WC.playerHeight / 2
            self.p.vx = 0
            self.p.vy = -30
            self.companionTier = self.tierForScore(self.score)
            self.syncCompanions(silent: true)
            self.audio.playBlackHoleWarp()
        }

        syncHud()
    }

    func randomRedInterval() -> Double { randD(3.0, 6.0) }

    func clearEntities() {
        blackHoles.removeAll()
        reds.removeAll()
        flowers.removeAll()
        fx.removeAll()
        weather.removeAll()
        birds.removeAll()
        companions.removeAll()
        leavingCompanions.removeAll()
        history.removeAll()
    }

    func resetBreath(isOcean: Bool) {
        breath = WC.oceanMaxBreath
        refilling = false
        wasSubmerged = isOcean
        breathBubbleAccum = 0
        lastBreathWarn = 4
        lowBreathHint = false
    }

    private func shouldMakeOcean(nextFloor: Int) -> Bool {
        if nextFloor < 2 { return false }
        if oceanFloorsInRow >= 2 { return false }
        let chance = dryFloorsInRow >= 2 ? 0.65 : 0.40
        return Double.random(in: 0..<1) < chance
    }

    func beginFloorTransition() {
        let nextNum = floorNum + 1
        let makeOcean = shouldMakeOcean(nextFloor: nextNum)
        if makeOcean {
            oceanFloorsInRow += 1
            dryFloorsInRow = 0
        } else {
            dryFloorsInRow += 1
            oceanFloorsInRow = 0
        }

        let nextWorld = buildWorld(layout: FloorLayout.build(floorNum: nextNum, isOceanFloor: makeOcean))
        audio.setUnderwater(false)

        score += 20
        scoreGoodTimer = 0.55
        syncCompanions(silent: false)
        spawnCallout(x: p.x + WC.playerWidth / 2, y: p.y + WC.playerHeight + 22, text: "Floor \(nextNum)!  +20", color: RGBAColor(250, 204, 21))
        audio.playFloorAdvanceChime()
        audio.playFloorSinkRumble()
        haptics.floorAdvance()
        spawnSparkles(x: p.x + WC.playerWidth / 2, y: p.y + WC.playerHeight / 2, color: RGBAColor(253, 224, 71), count: 14)

        reds.removeAll()
        flowers.removeAll()
        blackHoles.removeAll()
        transition = FloorTransition(oldWorld: world, nextWorld: nextWorld, nextNum: nextNum)
        phase = .transitioning
        p.onStairs = false
        p.vx = 0
        p.vy = 0
        syncHud()
    }

    private func updateTransition(_ dt: Double) {
        guard let tr = transition else { return }
        tr.t += dt
        let t = tr.t
        let sinkEnd = WC.transSinkDur
        let dropEnd = sinkEnd + WC.transDropDur

        if t < dropEnd {
            p.alpha = CGFloat(clamp(1.0 - (t - sinkEnd * 0.4) / (sinkEnd * 0.6 + 0.1), 0, 1))
        }

        if t >= sinkEnd && !tr.swapped {
            tr.swapped = true
            skyFade = SkyFade(from: tr.oldWorld.skyTheme, to: tr.nextWorld.skyTheme, t: 0)
        }
        if skyFade != nil {
            skyFade!.t += dt / WC.transDropDur
        }

        if t >= dropEnd && !tr.boomed {
            tr.boomed = true
            floorNum = tr.nextNum
            world = tr.nextWorld
            skyFade = nil
            audio.playFloorSettleBoom()
            shake = max(shake, 3.4)
            p.y = WC.groundY
            p.grounded = true
            p.state = .onGround
            p.vx = 0
            p.vy = 0
            p.facing = world.layout.dir
            p.alpha = 0
            p.appearScale = 0.2
            history.removeAll()
            pitSplashTriggered = false
            lastDeathReason = nil
            resetBreath(isOcean: world.layout.isOceanFloor)
            if world.layout.isOceanFloor {
                spawnWaterSplashFX(x: p.x + WC.playerWidth / 2, y: WC.oceanWaterY)
                audio.playWaterSplash()
                audio.setUnderwater(true)
            }
            spawnDust(x: p.x + WC.playerWidth / 2, y: WC.groundY, count: 14)
            spawnRing(x: p.x + WC.playerWidth / 2, y: WC.groundY + 2, color: RGBAColor(255, 255, 255, 0.6), maxR: 30)
        }

        if t >= dropEnd {
            let k = clamp((t - dropEnd) / WC.transAppearDur, 0, 1)
            p.alpha = CGFloat(min(1.0, k * 2.4))
            p.appearScale = CGFloat(0.2 + 0.8 * easeOutBack(k))
        }

        if t >= WC.transTotalDur {
            transition = nil
            p.alpha = 1
            p.appearScale = 1
            p.y = WC.groundY
            redTimer = randomRedInterval()
            flowerTimer = randD(2.6, 5.2)
            phase = .playing
            syncHud()
        }
    }

    // MARK: - Dying

    func beginDying(_ reason: DeathReason) {
        guard phase == .playing else { return }
        phase = .dying
        p.dyingT = 0
        lastDeathReason = reason
        cleanStreak = 0
        p.state = .onGround
        p.onStairs = false
        p.isJumping = false
        p.vx = 0
        audio.setUnderwater(false)
        haptics.death()
        switch reason {
        case .pitFire:
            p.vy = 320
            squash(0.78, 1.28)
        case .pitWater:
            p.vy = -40
        case .outOfBreath:
            p.vy = 36
        case .pitGeneric:
            p.vy = -80
        }
        syncHud()
    }

    private func updateDying(_ dt: Double) {
        let fdt = CGFloat(dt)
        p.dyingT += dt
        switch lastDeathReason {
        case .pitFire:
            p.vy += WC.gravity * 0.72 * fdt
            p.y += p.vy * fdt
            p.lean += 7.5 * fdt
            if Double.random(in: 0..<1) < dt * 24 {
                spawnDust(x: p.x + WC.playerWidth / 2, y: p.y + 12, count: 1, color: RGBAColor(64, 56, 56, 0.72))
            }
        case .pitWater:
            p.y += (-24 + CGFloat(sin(p.dyingT * 14)) * 18) * fdt
            p.lean = CGFloat(sin(p.dyingT * 9)) * 0.35
        case .outOfBreath:
            p.y = min(WC.oceanWaterY - 12, p.y + 32 * fdt)
            p.lean = CGFloat(sin(p.dyingT * 6)) * 0.28
        default:
            p.vy += WC.gravity * fdt
            p.y += p.vy * fdt
        }
        if p.dyingT >= 0.68 {
            phase = .pitDead
            syncHud()
        }
    }

    // MARK: - Main Update

    func update(_ rawDt: Double) {
        let dt = min(0.05, max(0, rawDt))

        if !running {
            updateAmbient(dt)
            return
        }
        if paused { return }

        if hitstop > 0 {
            hitstop = max(0, hitstop - dt)
            updateShake(dt)
            return
        }

        gameTime += dt
        updateAmbient(dt)

        if scoreBadTimer > 0 { scoreBadTimer = max(0, scoreBadTimer - dt) }
        if scoreGoodTimer > 0 { scoreGoodTimer = max(0, scoreGoodTimer - dt) }

        updateBlackHoles(dt)
        updateFx(dt)
        updateWeather(dt)
        updateWildlife(dt)
        updateGrass(dt)
        updateOceanVisuals(dt)
        updateShake(dt)

        switch phase {
        case .spawning:
            updateSpawning(dt)
        case .playing:
            updatePlayer(dt)
            checkPitJetCollision()
            updatePitHazards(dt)
            updateOceanBreath(dt)
            updateReds(dt)
            updateFlowers(dt)
        case .transitioning:
            updateTransition(dt)
        case .dying:
            updatePitHazards(dt)
            updateDying(dt)
        case .pitDead:
            updatePitHazards(dt)
        }

        updatePlayerVisuals(dt)
        recordSnapshot()
        updateCompanions(dt)
        syncHud()
    }

    private func updateShake(_ dt: Double) {
        if shake > 0.1 {
            shake *= CGFloat(pow(0.0006, dt))
        } else {
            shake = 0
        }
    }

    private func updateSpawning(_ dt: Double) {
        guard p.visible else {
            updatePitHazards(dt)
            return
        }
        let fdt = CGFloat(dt)
        let L = world.layout
        let prevY = p.y
        let inWater = L.isOceanFloor && (p.y + WC.playerHeight * 0.5 < WC.oceanWaterY)
        p.vy += (inWater ? WC.gravity * 0.52 : WC.gravity) * fdt
        if inWater && p.vy < -240 { p.vy = -240 }
        p.y += p.vy * fdt

        if L.isOceanFloor && prevY + WC.playerHeight * 0.5 >= WC.oceanWaterY && p.y + WC.playerHeight * 0.5 < WC.oceanWaterY {
            spawnWaterSplashFX(x: p.x + WC.playerWidth / 2, y: WC.oceanWaterY, waveVelocity: -125)
            audio.playWaterSplash()
            audio.setUnderwater(true)
        }

        if p.y <= WC.groundY {
            p.y = WC.groundY
            p.vy = 0
            p.grounded = true
            squash(1.34, 0.70)
            shake = 3.2
            let cx = p.x + WC.playerWidth / 2
            spawnDust(x: cx, y: WC.groundY, count: 18)
            spawnRing(x: cx, y: WC.groundY + 2, color: RGBAColor(242, 242, 242, 0.65), maxR: 34)
            disturbGrass(x: cx, radius: 56, impulse: 9)
            if L.isOceanFloor { audio.setUnderwater(true) }
            audio.playLand(impact: 1.25)
            haptics.land(intensity: 0.75)
            phase = .playing
            syncHud()
        }
    }

    // MARK: - Player Physics

    func isNearStairs() -> Bool {
        let st = world.layout.stairs
        let cx = p.x + WC.playerWidth / 2
        return cx >= st.x - 10 && cx <= st.x + st.width + 10 && p.y >= WC.groundY - 4 && p.y <= WC.secondFloorY + 4
    }

    private func updatePlayer(_ dt: Double) {
        let fdt = CGFloat(dt)
        let L = world.layout
        if p.invuln > 0 { p.invuln = max(0, p.invuln - dt) }
        if p.redFlash > 0 { p.redFlash = max(0, p.redFlash - dt) }
        if p.goodFlash > 0 { p.goodFlash = max(0, p.goodFlash - dt) }
        if jumpBuffer > 0 { jumpBuffer = max(0, jumpBuffer - dt) }
        if p.regrabCd > 0 { p.regrabCd = max(0, p.regrabCd - dt) }
        if p.kbT > 0 {
            p.kbT = max(0, p.kbT - dt)
            if p.kbT == 0 { p.kbVX = 0 }
        }

        // HANGING: monkey-bar shimmy + grip stamina + pendulum
        if p.state == .hanging {
            p.vy = 0
            p.isJumping = false
            p.grounded = false
            p.coyote = 0
            var moveDir: CGFloat = 0
            if p.hangAnchored {
                if keyLeft { moveDir -= 1 }
                if keyRight { moveDir += 1 }
            }
            p.vx = moveDir * WC.hangMoveSpeed
            if moveDir != 0 {
                p.facing = moveDir
                p.x = clamp(p.x + p.vx * fdt, 4, WC.width - 4 - WC.playerWidth)
                p.hangAngVel = clamp(p.hangAngVel - moveDir * 3.8 * fdt, -2.2, 2.2)
                p.hangWalk += dt * 11.5
                p.hangStepAccum += dt
                if p.hangStepAccum >= 0.24 {
                    p.hangStepAccum = 0
                    audio.playCeilingShimmyStep()
                    spawnDust(x: p.x + WC.playerWidth / 2, y: WC.groundCeilingY - 1, count: 2, color: RGBAColor(199, 245, 219, 0.72))
                }
            } else {
                p.hangStepAccum = 0
            }

            p.grip = max(0, p.grip - dt * (moveDir != 0 ? WC.gripMoveDrain : 1.0))
            if p.grip <= 0 {
                p.state = .onGround
                p.hangAnchored = false
                p.grounded = false
                p.regrabCd = WC.gripSlipCooldown
                p.hangAngle = 0
                p.hangAngVel = 0
                p.vx = 0
                p.vy = -35
                p.sproutVel += 4.0
                squash(0.86, 1.16)
                audio.playGripSlip()
                haptics.gripSlip()
                spawnCallout(x: p.x + WC.playerWidth / 2, y: p.y + WC.playerHeight + 16, text: "Grip!", color: RGBAColor(255, 173, 61))
                return
            }

            let accel = -28.0 * p.hangAngle - 3.6 * p.hangAngVel
            p.hangAngVel += accel * fdt
            p.hangAngle += p.hangAngVel * fdt
            p.lean = p.hangAngle + CGFloat(sin(gameTime * 3.1)) * 0.03

            let targetY = WC.groundCeilingY - WC.playerHeight
            if p.y < targetY {
                p.y = min(targetY, p.y + WC.hangZipSpeed * fdt)
                if p.y == targetY && !p.hangAnchored {
                    p.hangAnchored = true
                    squash(1.22, 0.82)
                    shake = max(shake, 1.6)
                    let cx = p.x + WC.playerWidth / 2
                    spawnSparkles(x: cx, y: WC.groundCeilingY, color: RGBAColor(166, 245, 209), count: 12)
                    spawnRing(x: cx, y: WC.groundCeilingY, color: RGBAColor(166, 245, 209, 0.7), maxR: 24)
                }
            } else {
                p.y = targetY
                p.hangAnchored = true
            }
            return
        }

        // Grip stamina recharges ONLY on the ground / stairs
        if (p.grounded || p.onStairs) && p.grip < WC.maxGripDuration {
            p.grip = min(WC.maxGripDuration, p.grip + dt * WC.gripRegenRate)
        }

        // ON GROUND
        let nearStairs = isNearStairs()
        stairPromptVisible = nearStairs && !p.onStairs

        if keyUp && nearStairs && !p.onStairs {
            p.onStairs = true
            p.isJumping = false
            p.grounded = false
            p.vy = 0
        }

        if p.onStairs {
            let st = L.stairs
            let centerX = st.x + st.width / 2 - WC.playerWidth / 2
            p.x += (centerX - p.x) * min(1, fdt * 12)
            if keyUp {
                p.y += WC.climbSpeed * fdt
                p.walkCycle += dt * 13
                p.stairAccum += dt
                if p.stairAccum >= 0.19 {
                    p.stairAccum = 0
                    audio.playStairStep()
                    squash(1.08, 0.94)
                    spawnDust(x: p.x + WC.playerWidth / 2, y: p.y + 2, count: 2, color: RGBAColor(240, 194, 112, 0.72))
                }
            } else if keyDown {
                p.y -= WC.climbSpeed * fdt
                p.walkCycle += dt * 10
            }
            if p.y <= WC.groundY {
                p.y = WC.groundY
                if keyLeft || keyRight || !keyUp {
                    p.onStairs = false
                    p.grounded = true
                }
            }
            if p.y >= WC.secondFloorY {
                beginFloorTransition()
            }
            return
        }

        let inWater = L.isOceanFloor && (p.y + WC.playerHeight * 0.52 < WC.oceanWaterY)
        var moveDir: CGFloat = 0
        if keyLeft { moveDir -= 1 }
        if keyRight { moveDir += 1 }
        if p.kbT > 0 {
            let w = CGFloat(p.kbT / 0.28)
            p.vx = p.kbVX * w + moveDir * WC.moveSpeed * (1 - w * 0.65)
        } else {
            p.vx = moveDir * WC.moveSpeed * (inWater ? 0.84 : 1.0)
        }

        if moveDir != 0 {
            p.facing = moveDir
            if p.grounded {
                p.walkCycle += dt * (inWater ? 12.5 : 15)
                p.walkDust += dt
                if p.walkDust >= 0.16 {
                    p.walkDust = 0
                    if inWater {
                        spawnBubble(x: p.x + WC.playerWidth / 2 - moveDir * 7, y: p.y + 4, vx: -moveDir * randCG(8, 22), vy: randCG(36, 70), r: randCG(1.4, 2.6))
                    } else {
                        spawnDust(x: p.x + WC.playerWidth / 2 - moveDir * 8, y: p.y + 1, count: 2)
                    }
                }
                disturbGrass(x: p.x + WC.playerWidth / 2, radius: 22, impulse: moveDir * 2.2)
            }
        } else {
            p.walkCycle = 0
            p.walkDust = 0
        }

        let prevX = p.x
        p.x += p.vx * fdt
        p.x = clamp(p.x, 4, WC.width - 4 - WC.playerWidth)

        // Pit wall clipping prevention
        if p.y < WC.groundY - 4 {
            for seg in L.groundSegments {
                if p.x + WC.playerWidth > seg.x && p.x < seg.x + seg.width {
                    if prevX + WC.playerWidth <= seg.x + 2 { p.x = seg.x - WC.playerWidth }
                    else if prevX >= seg.x + seg.width - 2 { p.x = seg.x + seg.width }
                }
            }
        }

        // Stone horizontal collision
        for s in L.stones {
            if p.x < s.x + s.width && p.x + WC.playerWidth > s.x && p.y < s.y + s.height && p.y + WC.playerHeight > s.y {
                if prevX + WC.playerWidth <= s.x + 2 { p.x = s.x - WC.playerWidth }
                else if prevX >= s.x + s.width - 2 { p.x = s.x + s.width }
            }
        }

        // Vertical: hold-to-jump with floaty underwater variant
        let g = inWater ? WC.gravity * 0.46 : WC.gravity
        let gBoost = inWater ? WC.jumpBoostGravity * 0.90 : WC.jumpBoostGravity
        let gGlide = inWater ? WC.jumpGlideGravity * 0.58 : WC.jumpGlideGravity
        if p.isJumping && keySpace && !ignoreSpaceHoldUntilRelease {
            p.jumpHold += dt
            p.trailAccum += dt
            if p.trailAccum >= 0.045 {
                p.trailAccum = 0
                spawnAfterimage()
            }
            if p.jumpHold <= WC.jumpBoostDuration {
                p.vy += gBoost * fdt
            } else if p.jumpHold <= WC.jumpGlideMaxHold {
                p.vy += gGlide * fdt
            } else {
                p.isJumping = false
                p.vy += g * fdt
            }
        } else {
            p.isJumping = false
            p.trailAccum = 0
            p.vy += g * fdt
        }
        if inWater && p.vy < -235 { p.vy = -235 }

        let prevY = p.y
        let wasGrounded = p.grounded
        p.y += p.vy * fdt
        p.grounded = false

        let maxTopY = WC.groundCeilingY - WC.playerHeight
        if p.y > maxTopY {
            p.y = maxTopY
            if p.vy > 0 { p.vy = 0 }
            p.isJumping = false
        }

        // Land on stones
        if p.vy <= 0 {
            for s in L.stones {
                let horiz = p.x + WC.playerWidth - 3 > s.x && p.x + 3 < s.x + s.width
                let top = s.y + s.height
                if horiz && prevY >= top - 6 && p.y <= top {
                    let impact = abs(p.vy)
                    p.y = top
                    p.vy = 0
                    p.grounded = true
                    p.isJumping = false
                    if !wasGrounded && impact > 130 {
                        let ratio = min(1.3, impact / 450)
                        spawnDust(x: p.x + WC.playerWidth / 2, y: top, count: 9, color: RGBAColor(204, 217, 235, 0.88))
                        squash(1 + 0.22 * ratio, 1 - 0.18 * ratio)
                        audio.playLand(impact: Double(ratio))
                        haptics.land(intensity: ratio * 0.55)
                    }
                }
            }
        }

        // Land on solid ground
        if p.vy <= 0 && !p.grounded {
            if L.isOverSolidGround(x: p.x, width: WC.playerWidth) && prevY >= WC.groundY - 8 && p.y <= WC.groundY {
                let impact = abs(p.vy)
                p.y = WC.groundY
                p.vy = 0
                p.grounded = true
                p.isJumping = false
                if !wasGrounded && impact > 120 {
                    let ratio = min(1.5, impact / 430)
                    let cx = p.x + WC.playerWidth / 2
                    spawnDust(x: cx, y: WC.groundY, count: Int(8 + ratio * 7))
                    spawnRing(x: cx, y: WC.groundY + 2, color: RGBAColor(242, 242, 242, 0.55), maxR: 20 + ratio * 16)
                    disturbGrass(x: cx, radius: 42 + ratio * 16, impulse: 6.5 * ratio)
                    squash(1 + 0.25 * ratio, 1 - 0.20 * ratio)
                    if impact > 460 { shake = max(shake, 2.4 * ratio) }
                    audio.playLand(impact: Double(ratio))
                    haptics.land(intensity: ratio * 0.55)
                }
            }
        }

        // Coyote time & buffered jump
        if p.grounded {
            p.coyote = WC.coyoteTime
            if jumpBuffer > 0 && keySpace && !ignoreSpaceHoldUntilRelease {
                initiateJump()
            }
        } else if p.coyote > 0 {
            p.coyote = max(0, p.coyote - dt)
        }

        // Clean-streak shimmer trail
        if cleanStreak >= 2 && (abs(p.vx) > 10 || !p.grounded) {
            streakAccum += dt
            if streakAccum >= 0.085 {
                streakAccum = 0
                addFx(FxItem(
                    k: .dot,
                    x: p.x + WC.playerWidth / 2 + randCG(-8, 8),
                    y: p.y + randCG(4, WC.playerHeight - 4),
                    vx: randCG(-18, 18), vy: randCG(12, 42), hasVel: true,
                    g: -20, drag: 0.97,
                    life: randD(0.30, 0.52), maxLife: 0,
                    r: randCG(1.6, 3.0),
                    color: Bool.random() ? RGBAColor(255, 235, 89, 0.9) : RGBAColor(158, 255, 189, 0.85)
                ))
            }
        }

        // Water / fire pit contact
        if p.y < 54 && !pitSplashTriggered {
            if let pit = pitAt(x: p.x + WC.playerWidth / 2) {
                pitSplashTriggered = true
                let cx = p.x + WC.playerWidth / 2
                if pit.kind == .water {
                    spawnWaterSplashFX(x: cx, y: 52, waveVelocity: -155)
                    audio.playWaterSplash()
                    shake = 4.2
                    beginDying(.pitWater)
                } else {
                    spawnFireBurstFX(x: cx, y: 48)
                    audio.playFireBurn()
                    shake = 6.5
                    beginDying(.pitFire)
                }
                return
            }
        }
        if p.y + WC.playerHeight < -24 {
            shake = 6.5
            audio.playPitFall()
            if let pit = pitAt(x: p.x + WC.playerWidth / 2) {
                beginDying(pit.kind == .water ? .pitWater : .pitFire)
            } else {
                beginDying(.pitGeneric)
            }
        }
    }

    func pitAt(x: CGFloat) -> PitDef? {
        for pit in world.layout.pits {
            if x >= pit.x - 10 && x <= pit.x + pit.width + 10 {
                return pit
            }
        }
        return nil
    }

    // MARK: - Ocean Breath

    private func updateOceanBreath(_ dt: Double) {
        let L = world.layout
        guard L.isOceanFloor && phase == .playing else { return }
        let headY = p.y + WC.playerHeight * 0.68
        let submerged = p.state != .hanging && headY < WC.oceanWaterY
        let cx = p.x + WC.playerWidth / 2

        if submerged != wasSubmerged {
            wasSubmerged = submerged
            audio.setUnderwater(submerged)
            spawnWaterSplashFX(x: cx, y: WC.oceanWaterY, waveVelocity: submerged ? -135 : 115)
            if !submerged {
                p.happyEye = 0.55
                squash(1.12, 0.92)
                if breath < WC.oceanMaxBreath - 0.4 {
                    audio.playBreathRefill()
                    spawnSparkles(x: cx, y: p.y + WC.playerHeight, color: RGBAColor(166, 247, 255), count: 10)
                }
                lastBreathWarn = 4
                lowBreathHint = false
            } else {
                audio.playWaterSplash()
            }
        }

        if submerged {
            refilling = false
            breath = max(0, breath - dt)
            breathBubbleAccum += dt
            let rate = breath <= 3 ? 0.16 : 0.36
            if breathBubbleAccum >= rate {
                breathBubbleAccum = 0
                spawnBubble(x: cx + p.facing * 5, y: p.y + WC.playerHeight - 6, vx: randCG(-14, 14), vy: randCG(45, 85), r: randCG(2.0, 4.2))
            }
            if breath <= 3 && breath > 0 {
                let sec = Int(ceil(breath))
                if sec < lastBreathWarn {
                    lastBreathWarn = sec
                    audio.playBreathWarnTick()
                }
                if !lowBreathHint {
                    lowBreathHint = true
                    spawnCallout(x: cx, y: p.y + WC.playerHeight + 26, text: "↑ 2× Jump for Air!", color: RGBAColor(143, 242, 255))
                }
            }
            if breath <= 0 {
                shake = 5.5
                audio.playDrownOut()
                for _ in 0..<22 {
                    spawnBubble(x: cx + randCG(-12, 12), y: p.y + WC.playerHeight / 2, vx: randCG(-55, 55), vy: randCG(55, 150), r: randCG(2.5, 5.8))
                }
                beginDying(.outOfBreath)
                return
            }
        } else {
            let wasFull = breath >= WC.oceanMaxBreath - 0.01
            refilling = !wasFull
            breath = min(WC.oceanMaxBreath, breath + dt * 5.5)
        }
    }

    // MARK: - Damage

    func applyHit(label: String) {
        score = max(0, score - 10)
        cleanStreak = 0
        p.sproutVel -= 6.0
        syncCompanions(silent: false)
        p.invuln = WC.invulnDuration
        p.redFlash = 0.48
        scoreBadTimer = 0.50
        shake = 6.2
        hitstop = 0.045
        squash(1.32, 0.72)
        let cx = p.x + WC.playerWidth / 2
        spawnRing(x: cx, y: p.y + WC.playerHeight / 2, color: RGBAColor(250, 82, 82, 0.85), maxR: 34)
        spawnSparkles(x: cx, y: p.y + WC.playerHeight / 2, color: RGBAColor(250, 97, 97), count: 10)
        spawnCallout(x: cx, y: p.y + WC.playerHeight + 20, text: label, color: RGBAColor(245, 82, 82))
        audio.playHitWrong()
        haptics.hitDamage()
        syncHud()
    }

    // MARK: - Expressive Player Visuals

    func playerFlags() -> PlayerFlags {
        let L = world.layout
        let lowBreath = L.isOceanFloor && breath <= 3.2 && !refilling && phase == .playing
        var teetering = false
        var teeterDir: CGFloat = 0
        if p.grounded && abs(p.vx) < 1 && !p.onStairs && p.state != .hanging && phase == .playing && !L.isOceanFloor {
            let leftOver = L.isOverSolidGround(x: p.x, width: 6)
            let rightOver = L.isOverSolidGround(x: p.x + WC.playerWidth - 6, width: 6)
            if leftOver != rightOver {
                teetering = true
                teeterDir = leftOver ? 1 : -1
            }
        }
        let lowGrip = p.state == .hanging && p.grip <= 1.5 && phase == .playing
        return PlayerFlags(lowBreath: lowBreath, teetering: teetering, teeterDir: teeterDir, lowGrip: lowGrip)
    }

    func updatePlayerVisuals(_ dt: Double) {
        let fdt = CGFloat(dt)
        let fl = playerFlags()
        let hanging = p.state == .hanging
        let dying = phase == .dying
        if p.happyEye > 0 { p.happyEye = max(0, p.happyEye - dt) }
        if p.chomp > 0 { p.chomp = max(0, p.chomp - dt) }

        // Idle fidgets
        if p.grounded && abs(p.vx) < 1 && !p.onStairs && !hanging && phase == .playing && !fl.lowBreath {
            p.idle += dt
            if p.idleLookT > 0 { p.idleLookT = max(0, p.idleLookT - dt) }
            if p.idle >= p.nextFidget {
                p.idle = 0
                p.nextFidget = randD(3.4, 5.8)
                if Bool.random() {
                    p.idleLook = Bool.random() ? 1 : -1
                    p.idleLookT = 0.85
                    p.sproutVel += p.idleLook * 2.8
                } else {
                    squash(0.88, 1.15)
                    p.sproutVel += 3.5
                }
            }
        } else {
            p.idle = 0
        }

        // Squash & stretch spring
        let kS: CGFloat = 280
        let kD: CGFloat = 17.5
        let breathe: CGFloat = (p.grounded && abs(p.vx) < 1 && !p.onStairs) ? CGFloat(sin(gameTime * 3.4)) * 0.032 : 0
        let airSt: CGFloat = (!p.grounded && !hanging && !p.onStairs && !dying) ? clamp(p.vy / 2100, -0.10, 0.14) : 0
        let tSX = 1 - breathe * 0.65 - airSt * 0.5
        let tSY = 1 + breathe + airSt
        p.sqVX += ((tSX - p.sqX) * kS - p.sqVX * kD) * fdt
        p.sqVY += ((tSY - p.sqY) * kS - p.sqVY * kD) * fdt
        p.sqX += p.sqVX * fdt
        p.sqY += p.sqVY * fdt

        // Sprout spring
        let velTilt = (p.vx / WC.moveSpeed) * 0.36
        let airTilt: CGFloat = (!p.grounded && !hanging) ? clamp(-p.vy / 1150, -0.24, 0.28) : 0
        let droop: CGFloat = fl.lowBreath ? 0.55 : 0
        let breeze = CGFloat(sin(gameTime * 3.8)) * 0.06
        let target = clamp(velTilt + airTilt + droop + breeze, -0.8, 0.8)
        p.sproutVel += ((target - p.sprout) * 145 - p.sproutVel * 10.5) * fdt
        p.sprout = clamp(p.sprout + p.sproutVel * fdt, -0.88, 0.88)

        // Body lean
        if !hanging && !dying {
            let tl: CGFloat
            if p.onStairs { tl = CGFloat(sin(p.walkCycle)) * 0.075 }
            else if fl.teetering { tl = -fl.teeterDir * 0.14 + CGFloat(sin(gameTime * 11)) * 0.09 }
            else if abs(p.vx) > 1 { tl = -p.facing * 0.085 }
            else { tl = 0 }
            p.lean += (tl - p.lean) * min(1, fdt * 14)
        }

        p.blink -= dt
        if p.blink < -0.11 { p.blink = randD(2.2, 4.8) }
    }

    // MARK: - Persistence & HUD Sync

    private func saveRecords() {
        let defaults = UserDefaults.standard
        defaults.set(bestScore, forKey: bestScoreKey)
        defaults.set(bestFloor, forKey: bestFloorKey)
    }

    func syncHud() {
        let displayFloor = transition?.nextNum ?? floorNum
        var changed = false
        if score > bestScore {
            bestScore = score
            if score > 100 { newBestThisRun = true }
            changed = true
        }
        if displayFloor > bestFloor {
            bestFloor = displayFloor
            changed = true
        }
        if changed { saveRecords() }

        let next = HUDState(
            score: score,
            bestScore: bestScore,
            bestFloor: bestFloor,
            floor: displayFloor,
            isOcean: world.layout.isOceanFloor,
            season: Season.forFloor(displayFloor),
            hanging: p.state == .hanging,
            combo: cleanStreak,
            mult: comboMultiplier,
            paused: paused,
            dead: phase == .pitDead,
            deathReason: lastDeathReason,
            newBest: newBestThisRun,
            scoreBad: scoreBadTimer > 0,
            scoreGood: scoreGoodTimer > 0
        )
        if next != hud {
            hud = next
        }
    }
}
