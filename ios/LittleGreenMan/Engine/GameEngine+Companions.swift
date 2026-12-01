import CoreGraphics
import Foundation

/// Score-based companions: Mint Sprout (130+), Sky Pixie (175+), Peach Berry (225+),
/// evolving into Blossom (280+) and Royal (380+).
extension GameEngine {

    func tierForScore(_ s: Int) -> Int {
        if s >= 380 { return 3 }
        if s >= 280 { return 2 }
        return 1
    }

    func syncCompanions(silent: Bool) {
        let desired = CompanionSlot.all.filter { score >= $0.unlock }
        let newTier = tierForScore(score)
        let cx = p.x + WC.playerWidth / 2

        // Leaving companions
        var i = companions.count - 1
        while i >= 0 {
            let c = companions[i]
            if !desired.contains(c.slot) {
                companions.remove(at: i)
                if !silent {
                    c.leaveT = 0
                    leavingCompanions.append(c)
                    spawnCallout(x: c.x, y: c.y + 28, text: c.slot.leaveText, color: RGBAColor(196, 212, 255))
                    audio.playCompanionLeave()
                }
            }
            i -= 1
        }

        // Joining companions
        for slot in desired {
            if !companions.contains(where: { $0.slot == slot }) {
                let c = Companion(slot: slot, tier: newTier, x: cx - p.facing * 18, y: slot.flying ? p.y + 40 : p.y)
                c.facing = p.facing
                companions.append(c)
                if !silent {
                    c.triggerHappy(1.0)
                    spawnCallout(x: cx, y: p.y + WC.playerHeight + 40, text: slot.joinText, color: RGBAColor(255, 243, 176))
                    spawnSparkles(x: c.x, y: c.y + 10, color: RGBAColor(255, 255, 255), count: 10)
                    audio.playCompanionJoin()
                    haptics.companionJoin()
                }
            }
        }
        companions.sort { $0.slot.z < $1.slot.z }

        // Evolution
        if newTier != companionTier {
            let up = newTier > companionTier
            companionTier = newTier
            for c in companions {
                c.tier = newTier
                if up && !silent {
                    c.happy = 1.1
                    c.sqX = 0.76
                    c.sqY = 1.32
                    if c.slot.flying { c.spinVel = 12.5 }
                }
            }
            if up && !silent && !companions.isEmpty {
                let title = newTier == 2 ? "✿ Buddies Evolved! (Blossom)" : "★ Royal Cutie Buddies!"
                spawnCallout(x: cx, y: p.y + WC.playerHeight + 56, text: title, color: RGBAColor(255, 209, 240))
                audio.playCompanionEvolve()
                haptics.companionJoin()
            }
        } else {
            for c in companions { c.tier = newTier }
        }
    }

    func recordSnapshot() {
        history.append(PlayerSnapshot(
            t: gameTime, x: p.x, y: p.y, vx: p.vx, vy: p.vy, facing: p.facing,
            state: p.state, onStairs: p.onStairs, grounded: p.grounded
        ))
        while history.count > 2 && history[0].t < gameTime - 1.2 {
            history.removeFirst()
        }
    }

    private func snapshotAt(delay: Double) -> PlayerSnapshot? {
        let target = gameTime - delay
        for snap in history.reversed() {
            if snap.t <= target { return snap }
        }
        return history.first
    }

    private func safeRestX(slotIdx: Int, facing: CGFloat) -> CGFloat {
        let L = world.layout
        let cx = p.x + WC.playerWidth / 2
        let pref = clamp(cx - facing * CGFloat(slotIdx) * 24, 16, WC.width - 16)
        if L.isOverSolidGround(x: pref - 8, width: 16) { return pref }
        let alt = clamp(cx + facing * CGFloat(slotIdx) * 24, 16, WC.width - 16)
        if L.isOverSolidGround(x: alt - 8, width: 16) { return alt }
        return clamp(cx - facing * 10, 16, WC.width - 16)
    }

    func updateCompanions(_ dt: Double) {
        let fdt = CGFloat(dt)

        var i = leavingCompanions.count - 1
        while i >= 0 {
            leavingCompanions[i].leaveT += dt
            leavingCompanions[i].worried = true
            if leavingCompanions[i].leaveT >= 0.65 {
                leavingCompanions.remove(at: i)
            }
            i -= 1
        }
        if companions.isEmpty { return }

        let hideAll = !p.visible || phase == .pitDead
        let L = world.layout
        let cx = p.x + WC.playerWidth / 2

        for c in companions {
            c.hidden = hideAll
            if hideAll { continue }
            if c.happy > 0 { c.happy = max(0, c.happy - dt) }
            c.blink -= dt
            if c.blink < -0.11 { c.blink = randD(1.8, 4.2) }
            let snap = snapshotAt(delay: c.slot.delay)
            let h = c.slot.h
            let prevX = c.x
            let prevY = c.y

            if c.slot.flying {
                let tx: CGFloat
                let ty: CGFloat
                if p.state == .hanging {
                    tx = clamp(cx - p.facing * 28 + CGFloat(sin(gameTime * 3.0)) * 8, 24, WC.width - 24)
                    ty = WC.groundCeilingY - 26 + CGFloat(cos(gameTime * 3.8)) * 5
                } else if phase == .dying {
                    tx = cx + CGFloat(sin(gameTime * 6.0)) * 22
                    ty = max(WC.groundY + 20, p.y + 34)
                } else {
                    tx = clamp(cx - p.facing * 26 + CGFloat(sin(gameTime * 2.3)) * 15, 24, WC.width - 24)
                    ty = min(WC.groundCeilingY - 24, max(WC.groundY + 26, p.y + WC.playerHeight + 22 + CGFloat(cos(gameTime * 3.4)) * 9.5))
                }
                let stiff: CGFloat = 24
                let damp: CGFloat = 6.2
                c.vx += ((tx - c.x) * stiff - c.vx * damp) * fdt
                c.vy += ((ty - c.y) * stiff - c.vy * damp) * fdt
                c.x += c.vx * fdt
                c.y += c.vy * fdt
                c.facing = abs(c.vx) > 8 ? (c.vx >= 0 ? 1 : -1) : p.facing

                if abs(c.spinVel) > 0.1 || abs(c.spin) > 0.05 {
                    c.spin += c.spinVel * fdt
                    c.spinVel *= CGFloat(pow(0.86, dt * 60))
                    if abs(c.spinVel) < 0.8 {
                        c.spin *= CGFloat(pow(0.82, dt * 60))
                        if abs(c.spin) < 0.04 { c.spin = 0; c.spinVel = 0 }
                    }
                }
                c.lean = clamp(-c.vx * 0.0014, -0.32, 0.32) + c.spin
                c.flap = CGFloat(sin(gameTime * (c.tier >= 2 ? 24 : 19))) * 0.52
                c.bubble = L.isOceanFloor && c.y + h * 0.5 < WC.oceanWaterY

                c.sparkle += dt
                let gi = c.tier == 3 ? 0.14 : (c.tier == 2 ? 0.22 : 0.34)
                if c.sparkle >= gi && phase == .playing {
                    c.sparkle = 0
                    addFx(FxItem(
                        k: .dot, x: c.x + randCG(-5, 5), y: c.y + 4,
                        vx: randCG(-12, 12), vy: randCG(-14, -4), hasVel: true,
                        g: 10, drag: 0.98, life: randD(0.28, 0.52), maxLife: 0,
                        r: randCG(1.2, 2.2),
                        color: c.tier == 3 ? RGBAColor(255, 240, 122, 0.85) : RGBAColor(204, 242, 255, 0.82)
                    ))
                }
            } else {
                let tState = snap?.state ?? p.state
                let tOnStairs = snap?.onStairs ?? p.onStairs
                let tGrounded = snap?.grounded ?? p.grounded
                let tFacing = snap?.facing ?? p.facing
                c.facing = tFacing
                let wasHanging = c.isHanging
                c.isHanging = tState == .hanging && phase == .playing
                c.isOnStairs = tOnStairs && phase == .playing
                c.bubble = false

                if phase == .transitioning {
                    let rx = clamp(cx - p.facing * CGFloat(c.slot.landIdx) * 24, 18, WC.width - 18)
                    c.x += (rx - c.x) * min(1, fdt * 12)
                    c.y = p.y
                    c.isHanging = false
                    c.isOnStairs = false
                } else if phase == .dying {
                    c.isHanging = false
                    c.isOnStairs = false
                    c.lean = CGFloat(sin(gameTime * 14)) * 0.14
                } else if c.isHanging {
                    let ceilY = WC.groundCeilingY - h
                    let hx = clamp(cx - p.facing * CGFloat(c.slot.landIdx) * 24, 18, WC.width - 18)
                    if !wasHanging {
                        c.hangAngle = 0
                        c.hangAngVel = clamp(-c.vx * 0.012, -2.4, 2.4)
                        c.sqX = 0.78
                        c.sqY = 1.26
                    }
                    c.x += (hx - c.x) * min(1, fdt * 12)
                    c.y = min(ceilY, c.y + WC.hangZipSpeed * 0.92 * fdt)
                    let acc = -32.0 * c.hangAngle - 3.8 * c.hangAngVel
                    c.hangAngVel += acc * fdt
                    c.hangAngle += c.hangAngVel * fdt
                    c.lean = c.hangAngle + CGFloat(sin(gameTime * 3.4 + Double(c.slot.z))) * 0.04
                } else if c.isOnStairs, let snap = snap {
                    let sx = L.stairs.x + L.stairs.width / 2
                    let ty = clamp(snap.y - CGFloat(c.slot.landIdx) * 14, WC.groundY, WC.secondFloorY)
                    c.x += (sx - c.x) * min(1, fdt * 14)
                    c.y += (ty - c.y) * min(1, fdt * 14)
                    c.walkCycle += dt * 13
                    c.lean = CGFloat(sin(c.walkCycle)) * 0.08
                } else if let snap = snap {
                    let airborne = !snap.grounded && (snap.y > WC.groundY + 3 || !L.isOverSolidGround(x: snap.x, width: WC.playerWidth))
                    let tx: CGFloat
                    let ty: CGFloat
                    if airborne {
                        tx = snap.x + WC.playerWidth / 2
                        ty = snap.y
                    } else {
                        tx = safeRestX(slotIdx: c.slot.landIdx, facing: snap.facing)
                        ty = max(WC.groundY, snap.y)
                    }
                    c.x += (tx - c.x) * min(1, fdt * (airborne ? 18 : 11.5))
                    c.y += (ty - c.y) * min(1, fdt * (airborne ? 20 : 14))
                    if !c.wasGrounded && tGrounded && c.y <= WC.groundY + 4 {
                        c.sqX = 1.24
                        c.sqY = 0.78
                    }
                    c.wasGrounded = tGrounded
                }

                c.vx = dt > 0.0001 ? (c.x - prevX) / fdt : 0
                c.vy = dt > 0.0001 ? (c.y - prevY) / fdt : 0
                c.moving = abs(c.vx) > 14 && !c.isHanging && !c.isOnStairs && c.y <= WC.groundY + 6
                if c.moving { c.walkCycle += dt * 16.5 }
                else if !c.isOnStairs { c.walkCycle = 0 }
                if !c.isHanging && !c.isOnStairs && phase != .dying {
                    let tl: CGFloat = c.moving ? -c.facing * 0.095 : 0
                    c.lean += (tl - c.lean) * min(1, fdt * 14)
                }
            }

            c.sqX += (1 - c.sqX) * min(1, fdt * 12)
            c.sqY += (1 - c.sqY) * min(1, fdt * 12)
            c.worried = phase == .dying || (L.isOceanFloor && breath <= 2.5 && !refilling)
        }
    }
}
