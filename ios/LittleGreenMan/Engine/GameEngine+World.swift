import CoreGraphics
import Foundation

/// World building, pit hazards (random water/fire eruptions), enemies, golden flowers, particles, weather, wildlife.
extension GameEngine {

    // MARK: - Persistent Scenery

    func initScenery() {
        stars.removeAll()
        for i in 0..<44 {
            let sx = CGFloat((i * 197 + 43) % Int(WC.width - 30) + 15)
            let sy = CGFloat((i * 89 + 31) % 235 + 285)
            let sr = CGFloat(1.1 + Double(i % 3) * 0.65)
            stars.append(StarItem(x: sx, y: sy, r: sr, phase: Double(i) * 0.7))
        }
        clouds = [
            CloudItem(x: 110, y: 456, s: 1.05, v: 11.0, a: 0.88),
            CloudItem(x: 360, y: 482, s: 0.76, v: 6.5, a: 0.72),
            CloudItem(x: 620, y: 440, s: 1.18, v: 13.0, a: 0.90),
            CloudItem(x: 845, y: 470, s: 0.72, v: 8.2, a: 0.75),
            CloudItem(x: 235, y: 388, s: 0.60, v: 4.8, a: 0.55),
        ]
        motes.removeAll()
        for i in 0..<18 {
            motes.append(MoteItem(
                bx: CGFloat((i * 149 + 50) % Int(WC.width - 80) + 40),
                by: CGFloat((i * 73 + 95) % 210 + 95),
                ax: randCG(12, 28), ay: randCG(8, 18),
                sp: randD(0.6, 1.4), ph: Double(i) * 1.1, r: randCG(1.5, 2.8)
            ))
        }
    }

    func buildWorld(layout: FloorLayout) -> WorldState {
        let sc = layout.season.palette
        var blades: [GrassBlade] = []
        for seg in layout.groundSegments {
            let step: CGFloat = layout.isOceanFloor ? 20 : 14
            var gx = seg.x + 8
            while gx < seg.x + seg.width - 8 {
                let gi = Int(floor(gx))
                let h: CGFloat = layout.isOceanFloor ? CGFloat(14 + (gi * 7) % 16) : CGFloat(6 + (gi * 7) % 6)
                let color: RGBAColor
                if layout.isOceanFloor {
                    color = (gi % 3 == 0) ? RGBAColor(36, 199, 163, 0.88) : RGBAColor(20, 158, 128, 0.88)
                } else {
                    color = (gi % 3 == 0)
                        ? RGBAColor(Int(sc.turfTop.r * 255), Int(sc.turfTop.g * 255), Int(sc.turfTop.b * 255), 0.95)
                        : RGBAColor(Int(sc.turfMid.r * 255), Int(sc.turfMid.g * 255), Int(sc.turfMid.b * 255), 0.95)
                }
                blades.append(GrassBlade(x: gx, h: h, phase: randD(0, 6.28), color: color))
                gx += step
            }
        }

        var hazards: [PitHazard] = []
        for (idx, pit) in layout.pits.enumerated() {
            hazards.append(PitHazard(pit: pit, timer: randD(2.4, 5.2) + Double(idx) * 1.65))
        }

        var fish: [FishItem] = []
        if layout.isOceanFloor {
            let tints = [
                RGBAColor(255, 166, 92, 0.5),
                RGBAColor(255, 209, 102, 0.5),
                RGBAColor(140, 224, 255, 0.5),
                RGBAColor(255, 140, 170, 0.45),
            ]
            for i in 0..<6 {
                let dir: CGFloat = i % 2 == 0 ? 1 : -1
                fish.append(FishItem(
                    x: randCG(40, WC.width - 40),
                    baseY: randCG(WC.groundY + 24, WC.oceanWaterY - 22),
                    dir: dir,
                    vx: dir * randCG(24, 46),
                    scale: randCG(0.8, 1.3),
                    phase: randD(0, 6.28),
                    tint: tints[i % tints.count]
                ))
            }
        }

        return WorldState(
            layout: layout,
            skyTheme: SkyTheme.forFloor(layout.floorNum),
            layerImage: GFX.renderLevelLayer(layout: layout),
            blades: blades,
            hazards: hazards,
            fish: fish
        )
    }

    // MARK: - Grass Blades

    func disturbGrass(x: CGFloat, radius: CGFloat, impulse: CGFloat) {
        for i in 0..<world.blades.count {
            let d = abs(world.blades[i].x - x)
            if d > radius { continue }
            let f = 1 - d / radius
            if impulse < 0 {
                world.blades[i].vel += impulse * f * 0.35
            } else {
                world.blades[i].vel += impulse * f * 0.35 * (world.blades[i].x < x ? -1 : 1)
            }
        }
    }

    func updateGrass(_ dt: Double) {
        let fdt = CGFloat(dt)
        let t = gameTime
        for i in 0..<world.blades.count {
            let target = CGFloat(sin(t * 1.7 + world.blades[i].phase)) * 0.06 + CGFloat(sin(t * 0.6 + Double(world.blades[i].x) * 0.01)) * 0.04
            world.blades[i].vel += ((target - world.blades[i].angle) * 65 - world.blades[i].vel * 4.2) * fdt
            world.blades[i].angle = clamp(world.blades[i].angle + world.blades[i].vel * fdt, -1.0, 1.0)
        }
    }

    // MARK: - Particles / FX

    func addFx(_ item: FxItem) {
        var o = item
        o.maxLife = o.life
        if fx.count > 700 { fx.removeFirst() }
        fx.append(o)
    }

    func spawnDust(x: CGFloat, y: CGFloat, count: Int = 10, color: RGBAColor = RGBAColor(240, 230, 204, 0.88)) {
        for _ in 0..<count {
            addFx(FxItem(
                k: .puff, x: x + randCG(-6, 6), y: y + randCG(0, 3),
                vx: randCG(-60, 60), vy: randCG(10, 60), hasVel: true,
                g: -40, drag: 0.94, life: randD(0.28, 0.5), maxLife: 0,
                r: randCG(3, 6), color: color
            ))
        }
    }

    func spawnRing(x: CGFloat, y: CGFloat, color: RGBAColor, maxR: CGFloat) {
        addFx(FxItem(k: .ring, x: x, y: y, life: 0.38, maxLife: 0, r: 4, maxR: maxR, lw: 2.6, color: color))
    }

    func spawnSparkles(x: CGFloat, y: CGFloat, color: RGBAColor, count: Int = 12) {
        for _ in 0..<count {
            let a = randCG(0, .pi * 2)
            let sp = randCG(40, 150)
            addFx(FxItem(
                k: .star, x: x, y: y,
                vx: cos(a) * sp, vy: sin(a) * sp, hasVel: true,
                g: -200, drag: 0.96, life: randD(0.35, 0.7), maxLife: 0,
                r: randCG(2.4, 5), color: color
            ))
        }
    }

    func spawnPetals(x: CGFloat, y: CGFloat, count: Int = 18) {
        for _ in 0..<count {
            let a = randCG(0, .pi * 2)
            let sp = randCG(50, 170)
            addFx(FxItem(
                k: .petal, x: x, y: y,
                vx: cos(a) * sp, vy: sin(a) * sp + 40, hasVel: true,
                g: -260, drag: 0.97, life: randD(0.55, 0.95), maxLife: 0,
                r: randCG(3.2, 5.4),
                color: Bool.random() ? RGBAColor(255, 210, 58) : RGBAColor(255, 241, 161),
                rot: randCG(0, 6.28), spin: randCG(-9, 9)
            ))
        }
    }

    func spawnBubble(x: CGFloat, y: CGFloat, vx: CGFloat, vy: CGFloat, r: CGFloat) {
        addFx(FxItem(
            k: .bubble, x: x, y: y, vx: vx, vy: vy, hasVel: true,
            g: 12, drag: 0.98, life: randD(0.75, 1.3), maxLife: 0,
            r: r, color: RGBAColor(209, 250, 255, 0.62)
        ))
    }

    func spawnCallout(x: CGFloat, y: CGFloat, text: String, color: RGBAColor) {
        addFx(FxItem(
            k: .text, x: clamp(x, 80, WC.width - 80), y: y,
            vx: 0, vy: 40, hasVel: true, g: 0, drag: 0.98,
            life: 1.18, maxLife: 0, r: 18, color: color, text: text
        ))
    }

    func spawnAfterimage() {
        addFx(FxItem(k: .ghost, x: p.x, y: p.y, life: 0.2, maxLife: 0, facing: p.facing))
    }

    func spawnZipStreak(x: CGFloat, fromY: CGFloat, toY: CGFloat) {
        addFx(FxItem(k: .streak, x: x, y: fromY, y2: toY, life: 0.26, maxLife: 0))
    }

    func spawnWaterSplashFX(x: CGFloat, y: CGFloat, waveVelocity: CGFloat = -115) {
        let L = world.layout
        if L.isOceanFloor && abs(y - WC.oceanWaterY) < 40 {
            oceanWave.splash(u: x / WC.width, velocity: waveVelocity, spread: 3)
        } else {
            for hz in world.hazards {
                if hz.pit.kind == .water && x >= hz.pit.x - 8 && x <= hz.pit.x + hz.pit.width + 8 {
                    hz.wave?.splash(u: (x - hz.pit.x) / hz.pit.width, velocity: waveVelocity * 1.15, spread: 2)
                }
            }
        }
        for _ in 0..<14 {
            addFx(FxItem(
                k: .dot, x: x + randCG(-8, 8), y: y,
                vx: randCG(-90, 90), vy: randCG(110, 260), hasVel: true,
                g: -620, drag: 0.99, life: randD(0.45, 0.8), maxLife: 0,
                r: randCG(1.8, 4),
                color: Bool.random() ? RGBAColor(184, 245, 255, 0.9) : RGBAColor(46, 194, 250, 0.85)
            ))
        }
        spawnRing(x: x, y: y, color: RGBAColor(184, 245, 255, 0.7), maxR: 26)
    }

    func spawnFireBurstFX(x: CGFloat, y: CGFloat) {
        for _ in 0..<20 {
            addFx(FxItem(
                k: .dot, x: x + randCG(-8, 8), y: y,
                vx: randCG(-100, 100), vy: randCG(120, 300), hasVel: true,
                g: -420, drag: 0.98, life: randD(0.4, 0.8), maxLife: 0,
                r: randCG(2, 4.4),
                color: Bool.random() ? RGBAColor(255, 235, 82, 0.95) : RGBAColor(255, 107, 20, 0.92)
            ))
        }
        spawnRing(x: x, y: y, color: RGBAColor(255, 140, 40, 0.75), maxR: 30)
    }

    func updateFx(_ dt: Double) {
        let fdt = CGFloat(dt)
        var i = fx.count - 1
        while i >= 0 {
            fx[i].life -= dt
            if fx[i].life <= 0 {
                fx.remove(at: i)
                i -= 1
                continue
            }
            if fx[i].hasVel {
                let sign: CGFloat = fx[i].k == .puff ? -1 : 1
                fx[i].vy += fx[i].g * fdt * sign
                if fx[i].k == .puff { fx[i].vy = max(0, fx[i].vy) }
                let d = CGFloat(pow(Double(fx[i].drag), dt * 60))
                fx[i].vx *= d
                fx[i].x += fx[i].vx * fdt
                fx[i].y += fx[i].vy * fdt
                if fx[i].k == .puff { fx[i].vy *= d }
            }
            if fx[i].spin != 0 {
                fx[i].rot += fx[i].spin * fdt
            }
            i -= 1
        }
    }

    // MARK: - Black Holes

    func createBlackHole(x: CGFloat, y: CGFloat, maxR: CGFloat, golden: Bool, onRelease: (() -> Void)?) {
        blackHoles.append(BlackHole(x: x, y: y, maxR: maxR, golden: golden, onRelease: onRelease))
    }

    func updateBlackHoles(_ dt: Double) {
        var i = blackHoles.count - 1
        while i >= 0 {
            let b = blackHoles[i]
            b.age += dt
            if !b.released && b.age >= b.openDur {
                b.released = true
                b.onRelease?()
            }
            b.suck += dt
            if b.suck >= 0.05 && b.age < b.openDur + b.holdDur {
                b.suck = 0
                let a = randCG(0, 6.28)
                let d = b.maxR * randCG(1.2, 1.8)
                addFx(FxItem(
                    k: .dot, x: b.x + cos(a) * d, y: b.y + sin(a) * d,
                    vx: -cos(a) * 120, vy: -sin(a) * 120, hasVel: true,
                    g: 0, drag: 0.96, life: 0.25, maxLife: 0, r: randCG(1.3, 2.4),
                    color: b.golden ? RGBAColor(255, 224, 102, 0.9) : RGBAColor(190, 150, 255, 0.85)
                ))
            }
            if b.age >= b.openDur + b.holdDur + b.closeDur {
                blackHoles.remove(at: i)
            }
            i -= 1
        }
    }

    // MARK: - Ambient

    func updateAmbient(_ dt: Double) {
        let fdt = CGFloat(dt)
        ambientT += dt
        if !running { gameTime += dt }
        for i in 0..<clouds.count {
            clouds[i].x += clouds[i].v * fdt
            if clouds[i].x > WC.width + 95 { clouds[i].x = -95 }
        }
        let nx = (p.x + WC.playerWidth / 2 - WC.width / 2) / (WC.width / 2)
        let tp = -nx * 18
        parallaxX += (tp - parallaxX) * min(1, fdt * 5)

        shootingTimer -= dt
        if world.skyTheme.stars && shootingTimer <= 0 {
            shootingTimer = randD(4.5, 9)
            shootingStars.append(ShootingStar(x: randCG(240, 880), y: randCG(410, 510), life: 0.55))
        }
        var i = shootingStars.count - 1
        while i >= 0 {
            shootingStars[i].life -= dt
            shootingStars[i].x -= 330 * fdt
            shootingStars[i].y -= 120 * fdt
            if shootingStars[i].life <= 0 { shootingStars.remove(at: i) }
            i -= 1
        }
    }

    // MARK: - Weather

    func updateWeather(_ dt: Double) {
        let fdt = CGFloat(dt)
        let L = world.layout
        if !L.isOceanFloor {
            weatherAccum += dt
            let interval: Double
            switch L.season {
            case .spring: interval = 0.24
            case .summer: interval = 0.45
            case .fall: interval = 0.30
            case .winter: interval = 0.10
            }
            while weatherAccum >= interval && weather.count < 90 {
                weatherAccum -= interval
                spawnSeasonal(L.season)
            }
            if weatherAccum > 1 { weatherAccum = 0 }
        }
        var i = weather.count - 1
        while i >= 0 {
            weather[i].age += dt
            let w = weather[i]
            if w.age >= w.maxAge || (w.y < WC.groundY - 4 && w.kind != .firefly && w.y < 70) {
                weather.remove(at: i)
                i -= 1
                continue
            }
            weather[i].y += w.vy * fdt
            weather[i].x += (w.vx + CGFloat(sin(w.age * w.freq + w.phase)) * w.sway) * fdt
            weather[i].rot += w.spin * fdt
            if w.kind == .firefly {
                weather[i].vy = CGFloat(sin(w.age * 0.9 + w.phase)) * 14
            }
            i -= 1
        }
    }

    private func spawnSeasonal(_ season: Season) {
        let fallColors = [
            RGBAColor(232, 102, 31), RGBAColor(217, 72, 43),
            RGBAColor(240, 163, 43), RGBAColor(184, 67, 30),
        ]
        switch season {
        case .spring:
            weather.append(WeatherParticle(
                kind: .petal, x: randCG(-20, WC.width + 20), y: WC.height - 10,
                vx: randCG(-10, 10), vy: -randCG(26, 46), sway: randCG(18, 34),
                freq: randD(1.6, 2.8), spin: randCG(-3, 3), phase: randD(0, 6.28),
                rot: randCG(0, 6.28), maxAge: 14, size: randCG(3, 5), hue: RGBAColor(255, 184, 214)
            ))
        case .summer:
            weather.append(WeatherParticle(
                kind: .firefly, x: randCG(-20, WC.width + 20), y: randCG(WC.groundY + 14, 330),
                vx: randCG(-12, 12), vy: 0, sway: randCG(10, 24),
                freq: randD(0.8, 1.6), spin: 0, phase: randD(0, 6.28),
                rot: 0, maxAge: randD(6, 10), size: randCG(1.8, 3), hue: RGBAColor(255, 240, 128)
            ))
        case .fall:
            weather.append(WeatherParticle(
                kind: .leaf, x: randCG(-20, WC.width + 20), y: WC.height - 10,
                vx: randCG(-10, 10), vy: -randCG(36, 62), sway: randCG(28, 50),
                freq: randD(1.8, 3.2), spin: randCG(-4.5, 4.5), phase: randD(0, 6.28),
                rot: randCG(0, 6.28), maxAge: 12, size: randCG(3.6, 5.6),
                hue: fallColors.randomElement()!
            ))
        case .winter:
            weather.append(WeatherParticle(
                kind: .snow, x: randCG(-20, WC.width + 20), y: WC.height - 10,
                vx: randCG(-10, 10), vy: -randCG(38, 74), sway: randCG(10, 24),
                freq: randD(1.2, 2.4), spin: 0, phase: randD(0, 6.28),
                rot: 0, maxAge: 11, size: randCG(1.5, 3.4), hue: RGBAColor(255, 255, 255)
            ))
        }
    }

    // MARK: - Wildlife & Ocean Visuals

    func updateWildlife(_ dt: Double) {
        let fdt = CGFloat(dt)
        let L = world.layout
        if !L.isOceanFloor && L.season != .winter {
            birdTimer -= dt
            if birdTimer <= 0 && birds.count < 4 {
                birdTimer = randD(4, 9)
                let dir: CGFloat = Bool.random() ? 1 : -1
                birds.append(BirdItem(
                    x: dir == 1 ? -20 : WC.width + 20, y: randCG(360, 480),
                    vx: dir * randCG(38, 64), phase: randD(0, 6.28),
                    flap: randD(6.5, 9), scale: randCG(0.8, 1.2)
                ))
            }
        }
        var i = birds.count - 1
        while i >= 0 {
            birds[i].x += birds[i].vx * fdt
            if birds[i].x < -40 || birds[i].x > WC.width + 40 { birds.remove(at: i) }
            i -= 1
        }
        for j in 0..<world.fish.count {
            world.fish[j].x += world.fish[j].vx * fdt
            if world.fish[j].dir > 0 && world.fish[j].x > WC.width + 36 { world.fish[j].x = -36 }
            else if world.fish[j].dir < 0 && world.fish[j].x < -36 { world.fish[j].x = WC.width + 36 }
        }
    }

    func updateOceanVisuals(_ dt: Double) {
        guard world.layout.isOceanFloor else { return }
        oceanWave.step(dt: dt)
        if phase == .playing {
            oceanAmbientAccum += dt
            if oceanAmbientAccum >= 0.24 {
                oceanAmbientAccum = 0
                spawnBubble(x: randCG(24, WC.width - 24), y: WC.groundY + randCG(4, 24), vx: randCG(-10, 10), vy: randCG(36, 64), r: randCG(1.8, 3.6))
            }
        }
    }

    // MARK: - Pit Hazards

    private func hasTrafficInsidePit(_ pit: PitDef) -> Bool {
        let minX = pit.x - 4
        let maxX = pit.x + pit.width + 4
        for r in reds where r.landed && r.x + WC.redWidth > minX && r.x < maxX { return true }
        for f in flowers where f.landed && f.x + 26 > minX && f.x < maxX { return true }
        return false
    }

    private func hazardBlocking(_ hz: PitHazard) -> Bool {
        hz.state == .telegraph || hz.state == .erupting || hz.jetTop > WC.groundY + 14
    }

    private func hazardJetActive(_ hz: PitHazard) -> Bool {
        hz.state == .erupting || (hz.state == .subsiding && hz.jetTop > WC.groundY + 26)
    }

    private func blockingPitAhead(x: CGFloat, width: CGFloat, walkDir: CGFloat) -> PitHazard? {
        for hz in world.hazards {
            if !hazardBlocking(hz) { continue }
            let pit = hz.pit
            if walkDir < 0 {
                let edge = pit.x + pit.width
                if x >= edge - 6 && x <= edge + 18 { return hz }
            } else {
                let right = x + width
                if right <= pit.x + 6 && right >= pit.x - 18 { return hz }
            }
        }
        return nil
    }

    func updatePitHazards(_ dt: Double) {
        let hazards = world.hazards
        let maxConcurrent = floorNum >= 4 ? 2 : 1
        var active = hazards.filter { $0.state != .idle }.count

        for hz in hazards {
            hz.wave?.step(dt: dt)

            if phase == .playing {
                hz.timer -= dt
                switch hz.state {
                case .idle:
                    hz.jetTop = 52
                    if hz.timer <= 0 {
                        if active >= maxConcurrent {
                            hz.timer = randD(0.7, 1.4)
                        } else if hasTrafficInsidePit(hz.pit) {
                            hz.timer = 0.35
                        } else {
                            hz.state = .telegraph
                            hz.timer = WC.pitTelegraphDur
                            hz.eruptDur = randD(WC.pitEruptMin, WC.pitEruptMax)
                            active += 1
                            audio.playPitTelegraph(isFire: hz.pit.kind == .fire)
                            hz.wave?.splash(u: 0.5, velocity: 95, spread: 3)
                        }
                    }
                case .telegraph:
                    let prog = CGFloat(clamp(1.0 - hz.timer / WC.pitTelegraphDur, 0, 1))
                    hz.jetTop = 56 + prog * 34 + CGFloat(sin(gameTime * 28)) * 3.5
                    if hz.timer <= 0 {
                        hz.state = .erupting
                        hz.timer = hz.eruptDur
                        hz.wave?.splash(u: 0.5, velocity: 155, spread: 4)
                        shake = max(shake, 2.2)
                        if hz.pit.kind == .water { audio.playGeyserErupt() } else { audio.playFirePillarErupt() }
                    }
                case .erupting:
                    let elapsed = hz.eruptDur - hz.timer
                    let ease = CGFloat(easeOutCubic(elapsed / 0.16))
                    hz.jetTop = 86 + (WC.pitJetMaxY - 86) * ease + CGFloat(sin(gameTime * 20)) * 5
                    if hz.timer <= 0 {
                        hz.state = .subsiding
                        hz.timer = WC.pitSubsideDur
                    }
                case .subsiding:
                    let f = CGFloat(clamp(hz.timer / WC.pitSubsideDur, 0, 1))
                    hz.jetTop = 52 + (WC.pitJetMaxY - 52) * f * f
                    if hz.timer <= 0 {
                        hz.state = .idle
                        hz.jetTop = 52
                        let speedUp = min(1.4, Double(max(0, floorNum - 1)) * 0.18)
                        hz.timer = randD(max(2.4, 3.8 - speedUp), max(4.6, 7.2 - speedUp))
                        active = max(0, active - 1)
                    }
                }
            } else if phase != .dying && phase != .pitDead {
                hz.state = .idle
                hz.jetTop = 52
            }

            if hz.state == .telegraph || hz.state == .erupting {
                hz.jetFxAccum += dt
                let rate = hz.state == .erupting ? 0.055 : 0.11
                if hz.jetFxAccum >= rate {
                    hz.jetFxAccum = 0
                    let px = hz.pit.x + randCG(10, hz.pit.width - 10)
                    let py = hz.state == .erupting ? randCG(WC.groundY + 12, max(WC.groundY + 16, hz.jetTop)) : randCG(58, 84)
                    if hz.pit.kind == .water {
                        addFx(FxItem(
                            k: .dot, x: px, y: py, vx: randCG(-75, 75), vy: randCG(55, 155), hasVel: true,
                            g: -460, drag: 0.98, life: randD(0.35, 0.65), maxLife: 0, r: randCG(2, 4.2),
                            color: Bool.random() ? RGBAColor(184, 245, 255, 0.88) : RGBAColor(46, 194, 250, 0.85)
                        ))
                    } else {
                        addFx(FxItem(
                            k: .dot, x: px, y: py, vx: randCG(-68, 68), vy: randCG(85, 180), hasVel: true,
                            g: -25, drag: 0.97, life: randD(0.32, 0.62), maxLife: 0, r: randCG(2, 4),
                            color: Bool.random() ? RGBAColor(255, 235, 82, 0.96) : RGBAColor(255, 107, 20, 0.92)
                        ))
                    }
                }
            }
            hz.fxAccum += dt
            if hz.pit.kind == .water {
                if hz.fxAccum >= 0.34 {
                    hz.fxAccum = 0
                    addFx(FxItem(
                        k: .bubble, x: hz.pit.x + randCG(8, hz.pit.width - 8), y: randCG(12, 36),
                        vx: randCG(-8, 8), vy: randCG(24, 44), hasVel: true,
                        g: 10, drag: 0.99, life: randD(0.45, 0.75), maxLife: 0, r: randCG(1.8, 3.4),
                        color: RGBAColor(191, 245, 255, 0.72)
                    ))
                }
            } else if hz.fxAccum >= 0.14 {
                hz.fxAccum = 0
                addFx(FxItem(
                    k: .dot, x: hz.pit.x + randCG(6, hz.pit.width - 6), y: randCG(26, 52),
                    vx: randCG(-22, 22), vy: randCG(48, 95), hasVel: true,
                    g: -15, drag: 0.98, life: randD(0.45, 0.85), maxLife: 0, r: randCG(1.6, 3),
                    color: Bool.random() ? RGBAColor(255, 224, 71, 0.95) : RGBAColor(255, 107, 20, 0.92)
                ))
            }
        }
    }

    func checkPitJetCollision() {
        guard phase == .playing && p.invuln <= 0 else { return }
        let pr = CGRect(x: p.x + 2, y: p.y + 2, width: WC.playerWidth - 4, height: WC.playerHeight - 4)
        let cx = p.x + WC.playerWidth / 2
        for hz in world.hazards {
            if !hazardJetActive(hz) { continue }
            let pit = hz.pit
            let jRect = CGRect(
                x: pit.x + 8, y: WC.groundY - 4,
                width: max(12, pit.width - 16), height: max(0, hz.jetTop - WC.groundY + 4)
            )
            if !pr.intersects(jRect) { continue }

            let pitCX = pit.x + pit.width / 2
            var push: CGFloat = cx < pitCX ? -1 : 1
            if pit.x < 40 { push = 1 }
            if pit.x + pit.width > WC.width - 40 { push = -1 }

            if p.state == .hanging {
                p.state = .onGround
                p.hangAnchored = false
                p.hangAngle = 0
                p.hangAngVel = 0
                p.regrabCd = 0.25
            }
            p.grounded = false
            p.isJumping = false
            p.onStairs = false
            p.kbVX = push * 255
            p.kbT = 0.28
            p.vy = pit.kind == .water ? 245 : 265

            score = max(0, score - 10)
            cleanStreak = 0
            p.sproutVel -= 6.5
            syncCompanions(silent: false)
            p.invuln = WC.invulnDuration
            p.redFlash = 0.48
            scoreBadTimer = 0.5
            shake = 6.5
            hitstop = 0.045
            squash(1.32, 0.72)
            haptics.hitDamage()

            if pit.kind == .water {
                spawnWaterSplashFX(x: cx, y: p.y + WC.playerHeight / 2, waveVelocity: -120)
                audio.playWaterSplash()
                spawnCallout(x: cx, y: p.y + WC.playerHeight + 22, text: "Splash! -10", color: RGBAColor(107, 234, 255))
            } else {
                spawnFireBurstFX(x: cx, y: p.y + WC.playerHeight / 2)
                audio.playFireBurn()
                spawnCallout(x: cx, y: p.y + WC.playerHeight + 22, text: "Burn! -10", color: RGBAColor(255, 148, 51))
            }
            syncHud()
            return
        }
    }

    // MARK: - Red Enemies

    private func spawnRed() {
        let dir = world.layout.dir
        let spawnX: CGFloat = dir == 1 ? 842 : 118
        let holeY = WC.groundCeilingY - 34
        createBlackHole(x: spawnX, y: holeY, maxR: 24, golden: false) { [weak self] in
            guard let self = self else { return }
            let spinSign: CGFloat = Bool.random() ? 1 : -1
            self.reds.append(RedEnemy(
                x: spawnX - WC.redWidth / 2,
                y: holeY - WC.redHeight / 2,
                walkDir: -dir,
                dropSpin: spinSign * randCG(7.5, 11)
            ))
        }
    }

    func updateReds(_ dt: Double) {
        let fdt = CGFloat(dt)
        let L = world.layout
        redTimer -= dt
        if redTimer <= 0 {
            spawnRed()
            redTimer = randomRedInterval()
        }

        let pr = CGRect(x: p.x, y: p.y, width: WC.playerWidth, height: WC.playerHeight)
        var i = reds.count - 1
        while i >= 0 {
            reds[i].sqX += (1 - reds[i].sqX) * min(1, fdt * 14)
            reds[i].sqY += (1 - reds[i].sqY) * min(1, fdt * 14)

            if !reds[i].landed {
                let prevY = reds[i].y
                reds[i].vy += WC.gravity * fdt
                reds[i].y += reds[i].vy * fdt
                reds[i].rot += reds[i].dropSpin * fdt
                if L.isOceanFloor && prevY >= WC.oceanWaterY && reds[i].y < WC.oceanWaterY {
                    oceanWave.splash(u: (reds[i].x + WC.redWidth / 2) / WC.width, velocity: -95, spread: 2)
                }
                if reds[i].y <= WC.groundY {
                    reds[i].y = WC.groundY
                    reds[i].vy = 0
                    reds[i].landed = true
                    reds[i].rot = 0
                    reds[i].vx = reds[i].walkDir * WC.redWalkSpeed
                    reds[i].sqX = 1.32
                    reds[i].sqY = 0.72
                    spawnDust(x: reds[i].x + WC.redWidth / 2, y: WC.groundY, count: 8, color: RGBAColor(252, 173, 173, 0.86))
                    disturbGrass(x: reds[i].x + WC.redWidth / 2, radius: 34, impulse: 5)
                }
            } else {
                let r = reds[i]
                let wasWaiting = r.waiting
                let blockedByPit = blockingPitAhead(x: r.x, width: WC.redWidth, walkDir: r.walkDir) != nil
                var blockedByQueue = false
                for j in 0..<reds.count where j != i {
                    let o = reds[j]
                    if !o.landed || !o.waiting || o.walkDir != r.walkDir { continue }
                    let gap = r.walkDir < 0 ? (r.x - (o.x + WC.redWidth)) : (o.x - (r.x + WC.redWidth))
                    if gap >= -4 && gap <= 10 {
                        blockedByQueue = true
                        break
                    }
                }
                reds[i].waiting = blockedByPit || blockedByQueue
                if reds[i].waiting {
                    if !wasWaiting { reds[i].sqX = 1.16; reds[i].sqY = 0.86 }
                } else {
                    if wasWaiting { reds[i].sqX = 0.88; reds[i].sqY = 1.15 }
                    reds[i].x += reds[i].vx * fdt
                    reds[i].walkCycle += dt * 14
                    reds[i].dust += dt
                    if reds[i].dust >= 0.24 {
                        reds[i].dust = 0
                        spawnDust(x: reds[i].x + WC.redWidth / 2 - reds[i].walkDir * 8, y: WC.groundY + 1, count: 1, color: RGBAColor(250, 184, 184, 0.6))
                    }
                    disturbGrass(x: reds[i].x + WC.redWidth / 2, radius: 18, impulse: reds[i].walkDir * 1.8)
                }
            }

            if reds[i].x < -WC.redWidth - 14 || reds[i].x > WC.width + 14 {
                reds.remove(at: i)
                i -= 1
                continue
            }

            let rr = CGRect(x: reds[i].x, y: reds[i].y, width: WC.redWidth, height: WC.redHeight)
            if pr.intersects(rr) && p.invuln <= 0 {
                applyHit(label: "-10")
            }
            i -= 1
        }
    }

    // MARK: - Golden Flower Men

    private func spawnFlower() {
        let dir = world.layout.dir
        let spawnX: CGFloat = dir == 1 ? 824 : 136
        let holeY = WC.groundCeilingY - 34
        createBlackHole(x: spawnX, y: holeY, maxR: 23, golden: true) { [weak self] in
            guard let self = self else { return }
            self.flowers.append(FlowerMan(
                x: spawnX - 13,
                y: holeY - 14,
                walkDir: -dir,
                dropSpin: randCG(6.5, 9.5)
            ))
        }
    }

    func updateFlowers(_ dt: Double) {
        let fdt = CGFloat(dt)
        let L = world.layout
        flowerTimer -= dt
        if flowerTimer <= 0 {
            spawnFlower()
            flowerTimer = randD(4.5, 7.8)
        }

        let pr = CGRect(x: p.x, y: p.y, width: WC.playerWidth, height: WC.playerHeight)
        var i = flowers.count - 1
        while i >= 0 {
            flowers[i].sqX += (1 - flowers[i].sqX) * min(1, fdt * 14)
            flowers[i].sqY += (1 - flowers[i].sqY) * min(1, fdt * 14)
            flowers[i].crown += dt * 2.6

            if !flowers[i].landed {
                let prevY = flowers[i].y
                flowers[i].vy += WC.gravity * fdt
                flowers[i].y += flowers[i].vy * fdt
                flowers[i].rot += flowers[i].dropSpin * fdt
                if L.isOceanFloor && prevY >= WC.oceanWaterY && flowers[i].y < WC.oceanWaterY {
                    oceanWave.splash(u: (flowers[i].x + 13) / WC.width, velocity: -85, spread: 2)
                }
                if flowers[i].y <= WC.groundY {
                    flowers[i].y = WC.groundY
                    flowers[i].vy = 0
                    flowers[i].landed = true
                    flowers[i].rot = 0
                    flowers[i].vx = flowers[i].walkDir * WC.flowerWalkSpeed
                    flowers[i].sqX = 1.30
                    flowers[i].sqY = 0.74
                    spawnDust(x: flowers[i].x + 13, y: WC.groundY, count: 8, color: RGBAColor(255, 235, 115, 0.9))
                    disturbGrass(x: flowers[i].x + 13, radius: 32, impulse: 4.8)
                }
            } else {
                let f = flowers[i]
                let wasWaiting = f.waiting
                let blockedByPit = blockingPitAhead(x: f.x, width: 26, walkDir: f.walkDir) != nil
                var blockedByQueue = false
                for j in 0..<flowers.count where j != i {
                    let o = flowers[j]
                    if !o.landed || !o.waiting || o.walkDir != f.walkDir { continue }
                    let gap = f.walkDir < 0 ? (f.x - (o.x + 26)) : (o.x - (f.x + 26))
                    if gap >= -4 && gap <= 10 {
                        blockedByQueue = true
                        break
                    }
                }
                flowers[i].waiting = blockedByPit || blockedByQueue
                if flowers[i].waiting {
                    if !wasWaiting { flowers[i].sqX = 1.18; flowers[i].sqY = 0.84 }
                } else {
                    if wasWaiting { flowers[i].sqX = 0.86; flowers[i].sqY = 1.18 }
                    flowers[i].x += flowers[i].vx * fdt
                    flowers[i].walkCycle += dt * 11.5
                    flowers[i].sparkle += dt
                    if flowers[i].sparkle >= 0.22 {
                        flowers[i].sparkle = 0
                        addFx(FxItem(
                            k: .dot, x: flowers[i].x + 13 + randCG(-6, 6), y: flowers[i].y + randCG(8, 24),
                            vx: randCG(-18, 18), vy: randCG(15, 40), hasVel: true,
                            g: 25, drag: 0.97, life: randD(0.35, 0.6), maxLife: 0,
                            r: randCG(1.5, 2.8), color: RGBAColor(255, 230, 77, 0.92)
                        ))
                    }
                    disturbGrass(x: flowers[i].x + 13, radius: 18, impulse: flowers[i].walkDir * 1.6)
                }
            }

            if flowers[i].x < -40 || flowers[i].x > WC.width + 40 {
                flowers.remove(at: i)
                i -= 1
                continue
            }

            // Eat the golden flower man!
            let fr = CGRect(x: flowers[i].x - 2, y: flowers[i].y, width: 30, height: 30)
            if pr.intersects(fr) {
                let fxPos = flowers[i].x + 13
                let fyPos = flowers[i].y + 15
                flowers.remove(at: i)
                cleanStreak += 1
                let gain = Int((15.0 * comboMultiplier).rounded())
                score += gain
                scoreGoodTimer = 0.55
                p.goodFlash = 0.42
                p.happyEye = 0.65
                p.chomp = 0.24
                p.sproutVel += 5.0
                p.invuln = max(p.invuln, 0.28)
                squash(1.30, 0.76)
                syncCompanions(silent: false)
                for c in companions { c.triggerHappy(0.75) }
                spawnPetals(x: fxPos, y: fyPos, count: 20)
                spawnSparkles(x: fxPos, y: fyPos, color: RGBAColor(255, 235, 92), count: 14)
                spawnRing(x: fxPos, y: fyPos, color: RGBAColor(255, 219, 56, 0.9), maxR: 40)
                spawnCallout(x: p.x + WC.playerWidth / 2, y: p.y + WC.playerHeight + 24, text: "✿ +\(gain)\(comboTag())", color: RGBAColor(255, 230, 66))
                audio.playEatFlowerChime()
                haptics.eatFlower()
                syncHud()
            }
            i -= 1
        }
    }
}
