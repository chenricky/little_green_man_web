import CoreGraphics
import Foundation
import UIKit

/// Complete 1:1 CoreGraphics renderer for Little Green Man (Y-UP 960x540 world).
enum GameRenderer {

    static func draw(_ engine: GameEngine, in ctx: CGContext) {
        let tr = engine.transition
        let t = engine.gameTime

        ctx.saveGState()
        if engine.shake > 0.1 {
            ctx.translateBy(x: randCG(-1, 1) * engine.shake, y: randCG(-1, 1) * engine.shake)
        }

        let world = engine.world!
        let theme = world.skyTheme
        GFX.drawSky(ctx, theme: theme, alpha: 1)

        var starA: CGFloat = theme.stars ? 1 : 0
        if let sf = engine.skyFade {
            let k = CGFloat(clamp(sf.t, 0, 1))
            GFX.drawSky(ctx, theme: sf.to, alpha: k)
            starA = lerp(sf.from.stars ? 1 : 0, sf.to.stars ? 1 : 0, k)
        }

        // Stars & shooting stars
        if starA > 0.02 {
            ctx.saveGState()
            for s in engine.stars {
                let a = starA * CGFloat(clamp(0.42 + 0.54 * sin(t * 2.5 + s.phase), 0, 1))
                ctx.setFillColor(RGBAColor(255, 255, 255, a).cgColor)
                GFX.addCircle(ctx, x: s.x, y: s.y, r: s.r)
                ctx.fillPath()
            }
            for s in engine.shootingStars {
                let a = CGFloat(clamp(s.life / 0.55, 0, 1))
                ctx.setStrokeColor(RGBAColor(255, 255, 255, a).cgColor)
                ctx.setLineWidth(2)
                ctx.setLineCap(.round)
                ctx.move(to: CGPoint(x: s.x, y: s.y))
                ctx.addLine(to: CGPoint(x: s.x + 28, y: s.y + 10))
                ctx.strokePath()
            }
            ctx.restoreGState()
        }

        GFX.drawSun(ctx, theme: theme, t: t, season: world.layout.season)
        for c in engine.clouds {
            GFX.drawCloud(ctx, x: c.x + engine.parallaxX * 0.3, y: c.y, scale: c.s, alpha: c.a)
        }

        // Birds
        for b in engine.birds {
            let flap = CGFloat(sin(t * b.flap + b.phase)) * 5.2
            ctx.saveGState()
            ctx.translateBy(x: b.x, y: b.y)
            ctx.scaleBy(x: b.scale, y: b.scale)
            ctx.setStrokeColor(RGBAColor(36, 48, 71, 0.52).cgColor)
            ctx.setLineWidth(2)
            ctx.setLineCap(.round)
            ctx.move(to: CGPoint(x: -10, y: flap))
            ctx.addQuadCurve(to: .zero, control: CGPoint(x: -4, y: 3.5 + flap * 0.3))
            ctx.addQuadCurve(to: CGPoint(x: 10, y: flap), control: CGPoint(x: 4, y: 3.5 + flap * 0.3))
            ctx.strokePath()
            ctx.restoreGState()
        }

        GFX.drawMountains(ctx, color: theme.hillFar, offX: engine.parallaxX * 0.55)
        GFX.drawHills(ctx, color: theme.hillNear, offX: engine.parallaxX * 1.15, baseY: 150, amp: 28)

        for m in engine.motes {
            let ma = CGFloat(0.28 + 0.45 * (0.5 + 0.5 * sin(t * 2.2 + m.ph)))
            ctx.setFillColor(RGBAColor(255, 250, 199, ma).cgColor)
            let mx = m.bx + CGFloat(sin(t * m.sp + m.ph)) * m.ax
            let my = m.by + CGFloat(cos(t * m.sp * 0.8 + m.ph)) * m.ay
            GFX.addCircle(ctx, x: mx, y: my, r: m.r)
            ctx.fillPath()
        }

        // World(s) + vertical transition offsets
        var oyOld: CGFloat = 0
        if let tr = tr, tr.t < WC.transSinkDur + WC.transDropDur {
            oyOld = -CGFloat(easeInCubic(tr.t / 0.8)) * 560
            drawWorld(engine, world: tr.oldWorld, oy: oyOld, in: ctx)
            if tr.t >= WC.transSinkDur {
                let nOy = CGFloat(1.0 - easeOutBack((tr.t - WC.transSinkDur) / WC.transDropDur)) * 560
                drawWorld(engine, world: tr.nextWorld, oy: nOy, in: ctx)
            }
        } else {
            drawWorld(engine, world: world, oy: 0, in: ctx)
        }

        // Stair prompt
        if engine.phase == .playing && engine.stairPromptVisible {
            let st = world.layout.stairs
            let sx = st.x + st.width / 2
            let sy = WC.groundY + 72 + CGFloat(sin(t * 6)) * 4
            ctx.saveGState()
            ctx.setFillColor(RGBAColor(14, 22, 38, 0.82).cgColor)
            ctx.setStrokeColor(RGBAColor(250, 204, 21, 0.9).cgColor)
            ctx.setLineWidth(1.6)
            GFX.addRoundedRect(ctx, x: sx - 24, y: sy - 11, w: 48, h: 22, r: 8)
            ctx.drawPath(using: .fillStroke)
            GFX.drawText(ctx, "▲ Up", x: sx, y: sy, size: 12, weight: .heavy, fill: UIColor(red: 253/255, green: 224/255, blue: 71/255, alpha: 1))
            ctx.restoreGState()
        }

        // Enemies & golden flowers
        for r in engine.reds { drawRed(engine, r, in: ctx) }
        for f in engine.flowers { drawFlower(engine, f, in: ctx) }

        // Player + companions
        ctx.saveGState()
        ctx.translateBy(x: 0, y: oyOld)
        for c in engine.leavingCompanions {
            let k = CGFloat(c.leaveT / 0.65)
            ctx.saveGState()
            ctx.translateBy(x: -c.facing * 18 * CGFloat(easeOutCubic(Double(k))), y: 42 * CGFloat(easeOutCubic(Double(k))))
            drawCompanion(engine, c, alpha: 1 - k, scale: 1 - 0.55 * k, in: ctx)
            ctx.restoreGState()
        }
        ctx.saveGState()
        ctx.setAlpha(engine.p.alpha)
        for c in engine.companions where !c.hidden && !c.slot.flying {
            drawCompanion(engine, c, alpha: 1, scale: 1, in: ctx)
        }
        drawPlayer(engine, in: ctx)
        for c in engine.companions where !c.hidden && c.slot.flying {
            drawCompanion(engine, c, alpha: 1, scale: 1, in: ctx)
        }
        ctx.restoreGState()
        ctx.restoreGState()

        // Ocean water overlay
        if let tr = tr, tr.t < WC.transSinkDur + WC.transDropDur {
            if tr.oldWorld.layout.isOceanFloor {
                drawOceanWater(engine, oy: oyOld, in: ctx)
            }
            if tr.t >= WC.transSinkDur && tr.nextWorld.layout.isOceanFloor {
                let nOy = CGFloat(1.0 - easeOutBack((tr.t - WC.transSinkDur) / WC.transDropDur)) * 560
                drawOceanWater(engine, oy: nOy, in: ctx)
            }
        } else if world.layout.isOceanFloor {
            drawOceanWater(engine, oy: 0, in: ctx)
        }

        // Weather, FX, Black Holes, Badges
        drawWeather(engine, in: ctx)
        drawFx(engine, in: ctx)
        for b in engine.blackHoles { drawBlackHole(b, in: ctx) }
        drawBadges(engine, in: ctx)

        // Metallic roof
        ctx.setFillColor(RGBAColor(43, 56, 77).cgColor)
        ctx.fill(CGRect(x: -30, y: WC.topRoofY, width: WC.width + 60, height: 24))
        ctx.setFillColor(RGBAColor(20, 28, 46).cgColor)
        ctx.fill(CGRect(x: -30, y: WC.topRoofY, width: WC.width + 60, height: 2))
        ctx.setFillColor(RGBAColor(255, 255, 255, 0.12).cgColor)
        ctx.fill(CGRect(x: -30, y: WC.topRoofY + 12, width: WC.width + 60, height: 2))

        ctx.restoreGState()
    }

    // MARK: - World

    private static func drawWorld(_ engine: GameEngine, world: WorldState, oy: CGFloat, in ctx: CGContext) {
        let t = engine.gameTime
        let L = world.layout
        ctx.saveGState()
        ctx.translateBy(x: 0, y: oy)

        if L.isOceanFloor {
            for f in world.fish {
                ctx.saveGState()
                ctx.translateBy(x: f.x, y: f.baseY + CGFloat(sin(t * 2.2 + f.phase)) * 4.5)
                ctx.scaleBy(x: f.dir * f.scale, y: f.scale)
                ctx.setFillColor(f.tint.cgColor)
                GFX.addEllipse(ctx, cx: 0, cy: 0, rx: 9, ry: 4.75)
                ctx.fillPath()
                let tw = CGFloat(0.72 + 0.28 * sin(t * 10.5 + f.phase))
                ctx.beginPath()
                ctx.move(to: CGPoint(x: -7.5, y: 0))
                ctx.addLine(to: CGPoint(x: -7.5 - 8 * tw, y: 5.5))
                ctx.addLine(to: CGPoint(x: -7.5 - 8 * tw, y: -5.5))
                ctx.closePath()
                ctx.fillPath()
                ctx.setFillColor(RGBAColor(255, 255, 255, 0.72).cgColor)
                GFX.addCircle(ctx, x: 5.2, y: 1.4, r: 1.2)
                ctx.fillPath()
                ctx.restoreGState()
            }
        }

        if let img = world.layerImage {
            ctx.draw(img, in: CGRect(x: 0, y: 0, width: WC.width, height: WC.height))
        }

        for hz in world.hazards { drawPitJet(engine, hz, in: ctx) }
        for hz in world.hazards { drawPitSurface(engine, hz, in: ctx) }

        // Swaying grass / kelp
        for b in world.blades {
            ctx.saveGState()
            ctx.translateBy(x: b.x, y: WC.groundY - 1)
            ctx.rotate(by: -b.angle)
            ctx.setFillColor(b.color.cgColor)
            ctx.beginPath()
            ctx.move(to: CGPoint(x: -1.8, y: 0))
            ctx.addQuadCurve(to: CGPoint(x: 0.6, y: b.h), control: CGPoint(x: -2.2, y: b.h * 0.55))
            ctx.addQuadCurve(to: CGPoint(x: 1.8, y: 0), control: CGPoint(x: 1.8, y: b.h * 0.45))
            ctx.closePath()
            ctx.fillPath()
            ctx.restoreGState()
        }

        // Goal flag at top of stairs
        let st = L.stairs
        let fx = st.x + st.width / 2
        let fy = WC.secondFloorY
        ctx.setStrokeColor(RGBAColor(224, 214, 196).cgColor)
        ctx.setLineWidth(2.6)
        ctx.setLineCap(.round)
        ctx.move(to: CGPoint(x: fx, y: fy))
        ctx.addLine(to: CGPoint(x: fx, y: fy + 56))
        ctx.strokePath()

        ctx.setFillColor(RGBAColor(250, 204, 21).cgColor)
        GFX.addCircle(ctx, x: fx, y: fy + 58, r: 3)
        ctx.fillPath()

        let dir: CGFloat = L.isOdd ? -1 : 1
        ctx.setFillColor(RGBAColor(239, 68, 68).cgColor)
        ctx.setStrokeColor(RGBAColor(153, 27, 27).cgColor)
        ctx.setLineWidth(1.3)
        ctx.beginPath()
        ctx.move(to: CGPoint(x: fx, y: fy + 54))
        for i in 1...6 {
            let u = CGFloat(i) / 6
            let wy = fy + 54 - u * 4 + CGFloat(sin(t * 5 - Double(u) * 5)) * 3 * u
            ctx.addLine(to: CGPoint(x: fx + dir * u * 30, y: wy))
        }
        for i in stride(from: 6, through: 1, by: -1) {
            let u = CGFloat(i) / 6
            let wy = fy + 40 + CGFloat(sin(t * 5 - Double(u) * 5)) * 3 * u - u * 2
            ctx.addLine(to: CGPoint(x: fx + dir * u * 30, y: wy))
        }
        ctx.addLine(to: CGPoint(x: fx, y: fy + 40))
        ctx.closePath()
        ctx.drawPath(using: .fillStroke)

        ctx.restoreGState()
    }

    // MARK: - Pit Hazards

    private static func drawPitSurface(_ engine: GameEngine, _ hz: PitHazard, in ctx: CGContext) {
        let pit = hz.pit
        let t = engine.gameTime
        let x0 = pit.x
        let x1 = pit.x + pit.width
        let glowA: Double = hz.state == .telegraph
            ? 0.95 + 0.35 * abs(sin(t * 22))
            : (hz.state == .erupting ? 1.25 : 0.75)

        // Glow
        ctx.saveGState()
        ctx.translateBy(x: pit.x + pit.width / 2, y: pit.kind == .water ? 36 : 34)
        ctx.scaleBy(x: 1, y: pit.kind == .water ? 0.55 : 0.72)
        let r = pit.width * (pit.kind == .water ? 0.65 : 0.75)
        let gc = pit.kind == .water ? RGBAColor(38, 199, 250) : RGBAColor(255, 112, 20)
        let baseA = pit.kind == .water ? (0.7 + 0.18 * sin(t * 2.8)) : (0.75 + 0.25 * sin(t * 11))
        ctx.setAlpha(CGFloat(clamp(baseA, 0, 1) * min(1.3, glowA)))
        GFX.fillRadialGradient(
            ctx,
            colors: [gc.withAlpha(0.65), gc.withAlpha(0.2), gc.withAlpha(0)],
            locations: [0, 0.45, 1],
            center: .zero, startRadius: 0, endRadius: r
        )
        ctx.restoreGState()

        if pit.kind == .water, let wave = hz.wave {
            let off = wave.offsets
            let steps = wave.count - 1
            let sw = pit.width / CGFloat(steps)

            ctx.beginPath()
            ctx.move(to: CGPoint(x: x0, y: 0))
            for i in 0...steps {
                let y = 55 + CGFloat(sin(Double(i) * 0.65 - t * 3.8)) * 3.5 + off[i] * 0.55
                ctx.addLine(to: CGPoint(x: x0 + CGFloat(i) * sw, y: y))
            }
            ctx.addLine(to: CGPoint(x: x1, y: 0))
            ctx.closePath()
            ctx.setFillColor(RGBAColor(13, 107, 194, 0.85).cgColor)
            ctx.fillPath()

            ctx.beginPath()
            ctx.move(to: CGPoint(x: x0, y: 0))
            for i in 0...steps {
                let y = 50 + CGFloat(sin(Double(i) * 0.78 + t * 4.8)) * 3.8 + CGFloat(cos(Double(i) * 0.35 - t * 2.4)) * 1.4 + off[i]
                ctx.addLine(to: CGPoint(x: x0 + CGFloat(i) * sw, y: y))
            }
            ctx.addLine(to: CGPoint(x: x1, y: 0))
            ctx.closePath()
            ctx.setFillColor(RGBAColor(31, 173, 240, 0.82).cgColor)
            ctx.fillPath()

            ctx.beginPath()
            for i in 0...steps {
                let y = 50 + CGFloat(sin(Double(i) * 0.78 + t * 4.8)) * 3.8 + CGFloat(cos(Double(i) * 0.35 - t * 2.4)) * 1.4 + off[i]
                let pt = CGPoint(x: x0 + CGFloat(i) * sw, y: y)
                if i == 0 { ctx.move(to: pt) } else { ctx.addLine(to: pt) }
            }
            ctx.setStrokeColor(RGBAColor(199, 247, 255, 0.9).cgColor)
            ctx.setLineWidth(2.6)
            ctx.setLineCap(.round)
            ctx.strokePath()
        } else {
            let tongues = max(6, Int(floor(pit.width / 13)))
            let tw = pit.width / CGFloat(tongues)

            func drawFlame(baseH: CGFloat, amp: CGFloat, speed: Double, phaseOff: Double, fill: RGBAColor) {
                ctx.beginPath()
                ctx.move(to: CGPoint(x: x0, y: 0))
                ctx.addLine(to: CGPoint(x: x0, y: baseH * 0.55))
                for i in 0..<tongues {
                    let lx = x0 + CGFloat(i) * tw
                    let rx = lx + tw
                    let sway = CGFloat(sin(t * speed + Double(i) * 1.7 + phaseOff)) * (tw * 0.28)
                    let tipY = baseH + CGFloat(sin(t * speed * 1.35 + Double(i) * 2.3 + phaseOff)) * amp
                    let dipY = baseH * 0.48 + CGFloat(cos(t * speed + Double(i) * 1.1)) * 4
                    ctx.addQuadCurve(to: CGPoint(x: (lx + rx) / 2 + sway, y: tipY), control: CGPoint(x: lx + tw * 0.25, y: baseH * 0.78))
                    ctx.addQuadCurve(to: CGPoint(x: rx, y: dipY), control: CGPoint(x: rx - tw * 0.22, y: baseH * 0.74))
                }
                ctx.addLine(to: CGPoint(x: x1, y: 0))
                ctx.closePath()
                ctx.setFillColor(fill.cgColor)
                ctx.fillPath()
            }

            drawFlame(baseH: 52, amp: 14, speed: 7.5, phaseOff: 0.0, fill: RGBAColor(235, 56, 15, 0.92))
            drawFlame(baseH: 38, amp: 11, speed: 9.2, phaseOff: 1.4, fill: RGBAColor(255, 143, 20, 0.9))
            drawFlame(baseH: 23, amp: 8, speed: 11.4, phaseOff: 2.9, fill: RGBAColor(255, 235, 92, 0.92))
        }
    }

    private static func drawPitJet(_ engine: GameEngine, _ hz: PitHazard, in ctx: CGContext) {
        guard hz.state != .idle && hz.jetTop > 56 else { return }
        let pit = hz.pit
        let t = engine.gameTime
        let cx = pit.x + pit.width / 2
        let topY = hz.jetTop
        let baseY: CGFloat = 34
        let tele = hz.state == .telegraph

        if pit.kind == .water {
            let outerW = tele ? pit.width * 0.78 : pit.width * 0.68
            let innerW = outerW * 0.54
            let steps = 8
            let segH = max(4, (topY - baseY) / CGFloat(steps))

            func traceColumn(halfW: CGFloat, wob: CGFloat, freq: Double, phase: Double) {
                ctx.beginPath()
                ctx.move(to: CGPoint(x: cx - halfW * 1.12, y: baseY))
                for s in 1...steps {
                    let frac = CGFloat(s) / CGFloat(steps)
                    let y = baseY + CGFloat(s) * segH
                    let taper = 1 - 0.16 * sin(frac * .pi)
                    ctx.addLine(to: CGPoint(x: cx - halfW * taper + CGFloat(sin(t * freq - Double(s) * 0.9 + phase)) * wob, y: y))
                }
                for s in stride(from: steps, through: 1, by: -1) {
                    let frac = CGFloat(s) / CGFloat(steps)
                    let y = baseY + CGFloat(s) * segH
                    let taper = 1 - 0.16 * sin(frac * .pi)
                    ctx.addLine(to: CGPoint(x: cx + halfW * taper + CGFloat(sin(t * freq - Double(s) * 0.9 + phase + 1.3)) * wob, y: y))
                }
                ctx.addLine(to: CGPoint(x: cx + halfW * 1.12, y: baseY))
                ctx.closePath()
            }

            ctx.saveGState()
            ctx.setAlpha(tele ? 0.52 : 0.76)
            traceColumn(halfW: outerW * 0.5, wob: tele ? 2.5 : 4.2, freq: 14, phase: 0)
            ctx.setFillColor(RGBAColor(26, 163, 245).cgColor)
            ctx.fillPath()

            ctx.setAlpha(tele ? 0.62 : 0.86)
            traceColumn(halfW: innerW * 0.5, wob: tele ? 1.8 : 3.0, freq: 18, phase: 1.8)
            ctx.setFillColor(RGBAColor(158, 240, 255).cgColor)
            ctx.fillPath()

            let capW = topY >= WC.pitJetMaxY - 12 ? pit.width * 0.96 : outerW * 1.05
            let capH: CGFloat = tele ? 12 : 18
            ctx.setAlpha(tele ? CGFloat(0.55 + 0.35 * abs(sin(t * 16))) : 0.92)
            ctx.setFillColor(RGBAColor(230, 252, 255).cgColor)
            GFX.addEllipse(ctx, cx: cx, cy: topY, rx: capW * 0.5, ry: capH * 0.5)
            ctx.fillPath()
            GFX.addEllipse(ctx, cx: cx, cy: topY + capH * 0.2, rx: capW * 0.34, ry: capH * 0.36)
            ctx.fillPath()
            ctx.restoreGState()
        } else {
            let outerW = tele ? pit.width * 0.80 : pit.width * 0.72
            let innerW = outerW * 0.56
            let steps = 9
            let segH = max(4, (topY - baseY) / CGFloat(steps))

            func traceFire(halfW: CGFloat, sway: CGFloat, freq: Double, phase: Double) {
                ctx.beginPath()
                ctx.move(to: CGPoint(x: cx - halfW * 1.10, y: baseY))
                for s in 1...steps {
                    let frac = CGFloat(s) / CGFloat(steps)
                    let y = baseY + CGFloat(s) * segH
                    let flare: CGFloat = s == steps ? 0.75 : 1 - 0.12 * frac
                    ctx.addLine(to: CGPoint(x: cx - halfW * flare + CGFloat(sin(t * freq - Double(s) * 1.1 + phase)) * sway * (0.4 + frac), y: y))
                }
                ctx.addLine(to: CGPoint(x: cx + CGFloat(sin(t * (freq + 3) + phase)) * sway, y: topY + (tele ? 6 : 10)))
                for s in stride(from: steps, through: 1, by: -1) {
                    let frac = CGFloat(s) / CGFloat(steps)
                    let y = baseY + CGFloat(s) * segH
                    let flare: CGFloat = s == steps ? 0.75 : 1 - 0.12 * frac
                    ctx.addLine(to: CGPoint(x: cx + halfW * flare + CGFloat(sin(t * freq - Double(s) * 1.1 + phase + 1.5)) * sway * (0.4 + frac), y: y))
                }
                ctx.addLine(to: CGPoint(x: cx + halfW * 1.10, y: baseY))
                ctx.closePath()
            }

            ctx.saveGState()
            ctx.setAlpha(tele ? 0.55 : 0.84)
            traceFire(halfW: outerW * 0.5, sway: tele ? 3.2 : 5.8, freq: 15, phase: 0)
            ctx.setFillColor(RGBAColor(245, 61, 15).cgColor)
            ctx.fillPath()

            ctx.setAlpha(tele ? 0.65 : 0.92)
            traceFire(halfW: innerW * 0.5, sway: tele ? 2.4 : 4.2, freq: 19, phase: 1.7)
            ctx.setFillColor(RGBAColor(255, 163, 26).cgColor)
            ctx.fillPath()

            let capW = topY >= WC.pitJetMaxY - 12 ? pit.width * 0.90 : outerW * 0.72
            let capH: CGFloat = tele ? 12 : 16
            ctx.setAlpha(tele ? CGFloat(0.5 + 0.45 * abs(sin(t * 18))) : 0.92)
            ctx.setFillColor(RGBAColor(255, 242, 122).cgColor)
            GFX.addEllipse(ctx, cx: cx, cy: topY, rx: capW * 0.5, ry: capH * 0.5)
            ctx.fillPath()
            ctx.restoreGState()
        }
    }

    // MARK: - Ocean Water Overlay

    private static func drawOceanWater(_ engine: GameEngine, oy: CGFloat, in ctx: CGContext) {
        let t = engine.gameTime
        let baseY = WC.oceanWaterY
        let steps = engine.oceanWave.count - 1
        let sw = WC.width / CGFloat(steps)
        let off = engine.oceanWave.offsets

        ctx.saveGState()
        ctx.translateBy(x: 0, y: oy)

        // Body gradient
        ctx.saveGState()
        ctx.beginPath()
        ctx.move(to: CGPoint(x: 0, y: WC.groundY))
        for i in 0...steps {
            let y = baseY + CGFloat(sin(Double(i) * 0.50 + t * 3.2)) * 3.4 + CGFloat(cos(Double(i) * 0.22 - t * 1.6)) * 1.5 + off[i]
            ctx.addLine(to: CGPoint(x: CGFloat(i) * sw, y: y))
        }
        ctx.addLine(to: CGPoint(x: WC.width, y: WC.groundY))
        ctx.closePath()
        ctx.clip()
        GFX.fillLinearGradient(
            ctx,
            colors: [RGBAColor(10, 92, 163, 0.52).cgColor, RGBAColor(56, 199, 235, 0.34).cgColor],
            locations: [0, 1],
            start: CGPoint(x: 0, y: WC.groundY),
            end: CGPoint(x: 0, y: baseY)
        )
        ctx.restoreGState()

        // Back wave tint
        ctx.beginPath()
        ctx.move(to: CGPoint(x: 0, y: WC.groundY))
        for i in 0...steps {
            let y = baseY + 4 + CGFloat(sin(Double(i) * 0.4 - t * 2.6)) * 3 + off[i] * 0.6
            ctx.addLine(to: CGPoint(x: CGFloat(i) * sw, y: y))
        }
        ctx.addLine(to: CGPoint(x: WC.width, y: WC.groundY))
        ctx.closePath()
        ctx.setFillColor(RGBAColor(13, 115, 199, 0.18).cgColor)
        ctx.fillPath()

        // Caustics
        let ca = CGFloat(0.70 + 0.30 * sin(t * 1.8)) * 0.10
        ctx.setFillColor(RGBAColor(190, 250, 255, ca).cgColor)
        for i in 0..<9 {
            let raw = (Double(i) * 131 + t * 18).truncatingRemainder(dividingBy: Double(WC.width + 80))
            let cx = CGFloat(raw) - 40
            let drift = CGFloat(sin(t + Double(i))) * 10
            ctx.beginPath()
            ctx.move(to: CGPoint(x: cx, y: baseY - 4))
            ctx.addLine(to: CGPoint(x: cx + 22, y: baseY - 4))
            ctx.addLine(to: CGPoint(x: cx + 8 + drift, y: WC.groundY + 6))
            ctx.addLine(to: CGPoint(x: cx - 6 + drift, y: WC.groundY + 6))
            ctx.closePath()
            ctx.fillPath()
        }

        // Crest
        ctx.beginPath()
        for i in 0...steps {
            let y = baseY + CGFloat(sin(Double(i) * 0.50 + t * 3.2)) * 3.4 + CGFloat(cos(Double(i) * 0.22 - t * 1.6)) * 1.5 + off[i]
            let pt = CGPoint(x: CGFloat(i) * sw, y: y)
            if i == 0 { ctx.move(to: pt) } else { ctx.addLine(to: pt) }
        }
        ctx.setStrokeColor(RGBAColor(214, 252, 255, 0.9).cgColor)
        ctx.setLineWidth(2.4)
        ctx.setLineCap(.round)
        ctx.strokePath()

        ctx.restoreGState()
    }

    // MARK: - Red Enemy & Golden Flower

    private static func drawRed(_ engine: GameEngine, _ r: RedEnemy, in ctx: CGContext) {
        let t = engine.gameTime
        let p = engine.p
        let marching = r.landed && !r.waiting
        let bounce: CGFloat = marching ? CGFloat(abs(sin(r.walkCycle))) * 2.4 : (r.waiting ? CGFloat(abs(sin(t * 7.5))) * 1.0 : 0)
        let cx = r.x + WC.redWidth / 2

        ctx.saveGState()
        ctx.translateBy(x: cx, y: r.y + bounce)
        if !r.landed {
            ctx.translateBy(x: 0, y: 14)
            ctx.rotate(by: r.rot)
            ctx.translateBy(x: 0, y: -14)
        } else if r.waiting {
            ctx.rotate(by: r.walkDir * 0.08 + CGFloat(sin(t * 9)) * 0.03)
        } else {
            ctx.rotate(by: -r.walkDir * 0.06 + CGFloat(sin(r.walkCycle)) * 0.045)
        }
        ctx.scaleBy(x: r.sqX, y: r.sqY)

        let step: CGFloat = marching ? CGFloat(sin(r.walkCycle)) * 3.2 : 0
        let pump: CGFloat = marching ? CGFloat(sin(r.walkCycle)) * 2.8 : 0
        let C = GFX.redColors

        ctx.setFillColor(C.foot.cgColor)
        ctx.setStrokeColor(C.stroke.cgColor)
        ctx.setLineWidth(1.2)
        GFX.addCircle(ctx, x: -5 + step, y: 2.6, r: 3.2); ctx.drawPath(using: .fillStroke)
        GFX.addCircle(ctx, x: 5 - step, y: 2.6, r: 3.2); ctx.drawPath(using: .fillStroke)

        ctx.setFillColor(C.top.cgColor)
        GFX.addCircle(ctx, x: -14, y: 11 - pump, r: 3.1); ctx.drawPath(using: .fillStroke)
        GFX.addCircle(ctx, x: 14, y: 11 + pump, r: 3.1); ctx.drawPath(using: .fillStroke)

        GFX.drawBlobBody(ctx, x0: -13, y0: 4, w: 26, h: 24, top: C.top, bot: C.bot, stroke: C.stroke, r: 7.5, lw: 2.2)

        // Angry face
        let lookUp = r.landed && p.state == .hanging && abs(cx - (p.x + WC.playerWidth / 2)) < 44
        let eyeY = WC.redHeight - 10.5
        for ex: CGFloat in [-5, 5] {
            ctx.setFillColor(UIColor.white.cgColor)
            GFX.addCircle(ctx, x: ex, y: eyeY, r: 4); ctx.fillPath()
            let px = ex + (lookUp ? 0 : r.walkDir * 1.4)
            let py = eyeY + (lookUp ? 2.1 : 0)
            ctx.setFillColor(RGBAColor(26, 13, 18).cgColor)
            GFX.addCircle(ctx, x: px, y: py, r: 2.2); ctx.fillPath()
            ctx.setFillColor(UIColor.white.cgColor)
            GFX.addCircle(ctx, x: px - 0.7, y: py + 0.8, r: 0.8); ctx.fillPath()
        }
        ctx.setStrokeColor(RGBAColor(77, 10, 13).cgColor)
        ctx.setLineWidth(2)
        ctx.setLineCap(.round)
        ctx.move(to: CGPoint(x: -9, y: eyeY + 6)); ctx.addLine(to: CGPoint(x: -2, y: eyeY + 3.4))
        ctx.move(to: CGPoint(x: 9, y: eyeY + 6)); ctx.addLine(to: CGPoint(x: 2, y: eyeY + 3.4))
        ctx.strokePath()

        ctx.setLineWidth(1.6)
        ctx.addArc(center: CGPoint(x: 0, y: 7.6), radius: 3.2, startAngle: .pi * 0.18, endAngle: .pi * 0.82, clockwise: false)
        ctx.strokePath()

        ctx.setFillColor(RGBAColor(255, 170, 170, 0.35).cgColor)
        GFX.addEllipse(ctx, cx: -10, cy: eyeY - 5, rx: 3.2, ry: 2); ctx.fillPath()
        GFX.addEllipse(ctx, cx: 10, cy: eyeY - 5, rx: 3.2, ry: 2); ctx.fillPath()

        if lookUp {
            GFX.drawText(
                ctx, "?", x: 0, y: WC.redHeight + 14 + CGFloat(sin(t * 11)) * 2.5,
                size: 20, weight: .black,
                fill: UIColor(red: 253/255, green: 224/255, blue: 71/255, alpha: 1),
                stroke: UIColor(red: 20/255, green: 12/255, blue: 0, alpha: 0.9),
                strokeWidth: 3.5
            )
        }
        ctx.restoreGState()
    }

    private static func drawFlower(_ engine: GameEngine, _ f: FlowerMan, in ctx: CGContext) {
        let t = engine.gameTime
        let isSkip = f.landed && !f.waiting
        let hop: CGFloat = isSkip ? CGFloat(abs(sin(f.walkCycle * 0.72))) * 6.8 : (f.waiting ? CGFloat(abs(sin(t * 6))) * 1.6 : 0)

        ctx.saveGState()
        ctx.translateBy(x: f.x + 13, y: f.y + hop)

        // Glow halo
        let hs = CGFloat(0.92 + 0.16 * sin(t * 5.2))
        GFX.fillRadialGradient(
            ctx,
            colors: [RGBAColor(255, 224, 102, 0.55).cgColor, RGBAColor(255, 224, 102, 0).cgColor],
            locations: [0, 1],
            center: CGPoint(x: 0, y: 14), startRadius: 0, endRadius: 30 * hs
        )

        if !f.landed {
            ctx.translateBy(x: 0, y: 14)
            ctx.rotate(by: f.rot)
            ctx.translateBy(x: 0, y: -14)
        } else if f.waiting {
            ctx.rotate(by: f.walkDir * 0.08 + CGFloat(sin(t * 7.2)) * 0.04)
        } else {
            ctx.rotate(by: CGFloat(sin(f.walkCycle * 0.72)) * 0.11)
        }
        ctx.scaleBy(x: f.sqX, y: f.sqY)

        // Rotating petal crown
        ctx.saveGState()
        ctx.translateBy(x: 0, y: 14)
        ctx.rotate(by: CGFloat(f.crown))
        for i in 0..<8 {
            ctx.saveGState()
            ctx.rotate(by: CGFloat(i) * .pi / 4)
            ctx.saveGState()
            GFX.addEllipse(ctx, cx: 0, cy: 11.6, rx: 5.2, ry: 6.1)
            ctx.clip()
            GFX.fillLinearGradient(
                ctx,
                colors: [RGBAColor(245, 163, 13).cgColor, RGBAColor(255, 224, 56).cgColor, RGBAColor(255, 247, 166).cgColor],
                locations: [0, 0.58, 1],
                start: CGPoint(x: 0, y: 5), end: CGPoint(x: 0, y: 18)
            )
            ctx.restoreGState()
            GFX.addEllipse(ctx, cx: 0, cy: 11.6, rx: 5.2, ry: 6.1)
            ctx.setStrokeColor(RGBAColor(184, 102, 8, 0.9).cgColor)
            ctx.setLineWidth(1.2)
            ctx.strokePath()
            ctx.restoreGState()
        }
        ctx.restoreGState()

        let stepF: CGFloat = isSkip ? CGFloat(sin(f.walkCycle)) * 3.2 : 0
        let flutter: CGFloat = isSkip ? CGFloat(sin(f.walkCycle * 1.8)) * 0.34 : CGFloat(sin(t * 8)) * 0.18
        let C = GFX.goldColors
        ctx.setFillColor(C.foot.cgColor)
        ctx.setStrokeColor(C.stroke.cgColor)
        ctx.setLineWidth(1.1)
        GFX.addCircle(ctx, x: -5 + stepF, y: 2.4, r: 3); ctx.drawPath(using: .fillStroke)
        GFX.addCircle(ctx, x: 5 - stepF, y: 2.4, r: 3); ctx.drawPath(using: .fillStroke)

        // Leaf arms
        for d: CGFloat in [-1, 1] {
            ctx.saveGState()
            ctx.translateBy(x: d * 12, y: 11)
            ctx.rotate(by: d * (0.45 - d * flutter))
            ctx.setFillColor(RGBAColor(87, 222, 112).cgColor)
            ctx.setStrokeColor(RGBAColor(31, 117, 51).cgColor)
            ctx.setLineWidth(1)
            GFX.addEllipse(ctx, cx: d * 4, cy: 0, rx: 4.6, ry: 2.3)
            ctx.drawPath(using: .fillStroke)
            ctx.restoreGState()
        }

        GFX.drawBlobBody(ctx, x0: -12, y0: 4, w: 24, h: 22, top: C.top, bot: C.bot, stroke: C.stroke, r: 7, lw: 2)
        GFX.drawFace(ctx, GFX.FaceSpec(
            eyeY: 17, eyeSep: 5, eyeR: 3.4, pupilR: 1.9,
            shiftX: f.walkDir * 0.9, shiftY: 0, blink: false,
            happy: isSkip && sin(f.walkCycle * 0.72) > 0.2, dizzy: false, mouthO: false,
            cheekY: 12.5, cheekX: 8.8, cheekScale: 1, cheekW: 0.9,
            cheekColor: RGBAColor(255, 128, 148, 0.6),
            smileY: 10, smileR: 3.4, stroke: C.stroke
        ))
        ctx.restoreGState()
    }

    // MARK: - Player

    private static func drawPlayer(_ engine: GameEngine, in ctx: CGContext) {
        let p = engine.p
        guard p.visible else { return }
        let t = engine.gameTime
        let fl = engine.playerFlags()
        let hanging = p.state == .hanging
        let dying = engine.phase == .dying
        let w = WC.playerWidth, h = WC.playerHeight
        let cx = p.x + w / 2
        let walkHop: CGFloat = (p.grounded && abs(p.vx) > 1 && !hanging) ? CGFloat(abs(sin(p.walkCycle))) * 2.6 : 0
        let jitter: CGFloat = fl.lowGrip ? CGFloat(sin(t * 42)) * 1.05 : 0

        ctx.saveGState()
        ctx.translateBy(x: cx + jitter, y: p.y + walkHop)
        if p.appearScale != 1 { ctx.scaleBy(x: p.appearScale, y: p.appearScale) }

        if hanging {
            ctx.translateBy(x: 0, y: h)
            ctx.rotate(by: p.lean)
            ctx.translateBy(x: 0, y: -h)
        } else if dying && engine.lastDeathReason == .pitFire {
            ctx.translateBy(x: 0, y: h / 2)
            ctx.rotate(by: p.lean)
            ctx.translateBy(x: 0, y: -h / 2)
        } else {
            ctx.rotate(by: p.lean)
        }
        ctx.scaleBy(x: p.sqX, y: p.sqY)

        if p.invuln > 0 && p.redFlash <= 0 && !dying {
            if Int(floor(t * 16)) % 2 == 0 {
                ctx.setAlpha(p.alpha * 0.52)
            }
        }

        let flashRed = (p.redFlash > 0 && Int(floor(t * 24)) % 2 == 0) || (dying && engine.lastDeathReason == .pitFire)
        let flashGood = p.goodFlash > 0 && !flashRed && !dying
        let C = flashRed ? GFX.hurtColors : (flashGood ? GFX.goodColors : GFX.greenColors)

        // Hands
        let shimmy: CGFloat = (hanging && abs(p.vx) > 5 && p.hangAnchored) ? CGFloat(sin(p.hangWalk)) : 0
        if hanging || p.onStairs {
            ctx.setFillColor(C.top.cgColor)
            ctx.setStrokeColor(C.stroke.cgColor)
            ctx.setLineWidth(1.6)
            let hl: CGPoint
            let hr: CGPoint
            if hanging {
                hl = CGPoint(x: -w / 2 + 4 + shimmy * 3.2, y: h - 1.5 + max(0, shimmy) * 2.2)
                hr = CGPoint(x: w / 2 - 4 - shimmy * 3.2, y: h - 1.5 + max(0, -shimmy) * 2.2)
            } else {
                let reach = CGFloat(sin(p.walkCycle)) * 4.8
                hl = CGPoint(x: -w / 2 + 1, y: h * 0.56 + reach)
                hr = CGPoint(x: w / 2 - 1, y: h * 0.56 - reach)
            }
            GFX.addCircle(ctx, x: hl.x, y: hl.y, r: 3.8); ctx.drawPath(using: .fillStroke)
            GFX.addCircle(ctx, x: hr.x, y: hr.y, r: 3.8); ctx.drawPath(using: .fillStroke)
        }

        // Feet
        let fL: CGPoint
        let fR: CGPoint
        if hanging {
            let dx = CGFloat(sin(t * 5.2)) * 2.4 - (p.vx / WC.hangMoveSpeed) * 2.5
            let ky = CGFloat(sin(t * (abs(p.vx) > 5 ? 11 : 8.2))) * 2.4
            fL = CGPoint(x: -6 + dx, y: 3.2 + ky)
            fR = CGPoint(x: 6 + dx, y: 3.2 - ky)
        } else if p.onStairs {
            let fs = CGFloat(sin(p.walkCycle)) * 2.8
            fL = CGPoint(x: -6, y: 3.2 - fs)
            fR = CGPoint(x: 6, y: 3.2 + fs)
        } else {
            let wo: CGFloat = (p.grounded && abs(p.vx) > 1) ? CGFloat(sin(p.walkCycle)) * 3.8 : 0
            fL = CGPoint(x: -6 + wo, y: 3.2)
            fR = CGPoint(x: 6 - wo, y: 3.2)
        }
        ctx.setFillColor(C.foot.cgColor)
        ctx.setStrokeColor(C.stroke.cgColor)
        ctx.setLineWidth(1.5)
        GFX.addCircle(ctx, x: fL.x, y: fL.y, r: 3.9); ctx.drawPath(using: .fillStroke)
        GFX.addCircle(ctx, x: fR.x, y: fR.y, r: 3.9); ctx.drawPath(using: .fillStroke)

        // Sprout
        ctx.saveGState()
        ctx.translateBy(x: 0, y: h - 4)
        ctx.rotate(by: p.sprout)
        ctx.setStrokeColor(RGBAColor(15, 102, 46).cgColor)
        ctx.setLineWidth(2.4)
        ctx.setLineCap(.round)
        ctx.move(to: .zero)
        ctx.addQuadCurve(to: CGPoint(x: 0.5, y: 9), control: CGPoint(x: -1.5, y: 5))
        ctx.strokePath()
        for d: CGFloat in [-1, 1] {
            ctx.saveGState()
            ctx.translateBy(x: 0.5, y: 9)
            ctx.rotate(by: -d * 0.75)
            ctx.setFillColor((d < 0 ? RGBAColor(97, 240, 140) : RGBAColor(56, 214, 102)).cgColor)
            ctx.setStrokeColor(RGBAColor(15, 102, 46).cgColor)
            ctx.setLineWidth(1.2)
            GFX.addEllipse(ctx, cx: 0, cy: 4.6, rx: 2.9, ry: 5.2)
            ctx.drawPath(using: .fillStroke)
            ctx.restoreGState()
        }
        ctx.restoreGState()

        // Body
        GFX.drawBlobBody(ctx, x0: -w / 2, y0: 4, w: w, h: h - 4, top: C.top, bot: C.bot, stroke: C.stroke, r: 8.5, lw: 2.4)

        // Face
        let showHappy = !dying && !flashRed && (p.happyEye > 0 || (engine.world.layout.isOceanFloor && engine.refilling))
        let isChomp = p.chomp > 0
        let showO = dying || flashRed || isChomp || (!p.grounded && !hanging && !p.onStairs && p.vy < -360)

        let shiftX: CGFloat
        if hanging && abs(p.vx) > 5 { shiftX = p.facing * 1.9 }
        else if hanging || fl.lowBreath { shiftX = 0 }
        else if fl.teetering { shiftX = fl.teeterDir * 1.9 }
        else if p.idleLookT > 0 { shiftX = p.idleLook * 2.0 }
        else { shiftX = p.facing * 1.9 }

        let shiftY: CGFloat
        if hanging || fl.lowBreath { shiftY = 2.0 }
        else if fl.teetering { shiftY = -1.9 }
        else if p.vy > 80 { shiftY = 1.3 }
        else if p.vy < -220 { shiftY = -1.1 }
        else { shiftY = 0 }

        let puff: CGFloat = fl.lowBreath ? CGFloat(1.48 + 0.16 * abs(sin(t * 11))) : 1.0

        GFX.drawFace(ctx, GFX.FaceSpec(
            eyeY: h - 13, eyeSep: 5.6, eyeR: 4.6, pupilR: 2.7,
            shiftX: shiftX, shiftY: shiftY,
            blink: p.blink < 0 && !flashRed && !dying && !showHappy,
            happy: showHappy, dizzy: dying, mouthO: showO,
            mouthScale: isChomp ? 1.32 : 1,
            cheekY: h - 18.5, cheekX: 10, cheekScale: puff, cheekW: 1.5,
            cheekColor: fl.lowBreath ? RGBAColor(255, 92, 122, 0.78) : RGBAColor(255, 140, 158, 0.52),
            smileY: h - 22.6, smileR: 4.4, stroke: C.stroke
        ))

        // Sweat drop
        if (fl.lowBreath || fl.teetering || fl.lowGrip) && !dying {
            let dc = CGFloat((t * 1.8).truncatingRemainder(dividingBy: 1.0))
            ctx.setFillColor(RGBAColor(158, 224, 255, 0.95 * (1 - dc * 0.55)).cgColor)
            let sx: CGFloat = 12.5
            let sy = h - 6.5 - dc * 4.5
            ctx.beginPath()
            ctx.move(to: CGPoint(x: sx, y: sy + 4))
            ctx.addQuadCurve(to: CGPoint(x: sx, y: sy - 3.5), control: CGPoint(x: sx + 3, y: sy - 1))
            ctx.addQuadCurve(to: CGPoint(x: sx, y: sy + 4), control: CGPoint(x: sx - 3, y: sy - 1))
            ctx.fillPath()
        }
        ctx.restoreGState()

        // Ground contact shadow
        if engine.phase == .playing && engine.world.layout.isOverSolidGround(x: p.x, width: w) && p.y >= WC.groundY - 2 {
            let above = max(0, p.y - WC.groundY)
            let f = max(0.26, 1 - above / 220)
            ctx.saveGState()
            ctx.setFillColor(RGBAColor(0, 0, 0, 0.30 * f).cgColor)
            GFX.addEllipse(ctx, cx: cx, cy: WC.groundY + 1, rx: 15 * f, ry: 3.4 * f)
            ctx.fillPath()
            ctx.restoreGState()
        }
    }

    // MARK: - Companions

    private static func drawCompanion(_ engine: GameEngine, _ c: Companion, alpha: CGFloat, scale: CGFloat, in ctx: CGContext) {
        let s = c.slot
        let pal = s.pal
        let w = s.w, h = s.h
        let t = engine.gameTime

        ctx.saveGState()
        ctx.setAlpha(alpha * engine.p.alpha)
        ctx.translateBy(x: c.x, y: c.y + (c.moving ? CGFloat(abs(sin(c.walkCycle))) * 2.4 : 0))
        if scale != 1 { ctx.scaleBy(x: scale, y: scale) }
        if c.isHanging {
            ctx.translateBy(x: 0, y: h)
            ctx.rotate(by: c.lean)
            ctx.translateBy(x: 0, y: -h)
        } else {
            ctx.rotate(by: c.lean)
        }
        ctx.scaleBy(x: c.facing >= 0 ? 1 : -1, y: 1)
        ctx.scaleBy(x: c.sqX, y: c.sqY)

        // Aura
        let flyingA: [CGFloat] = [0.38, 0.58, 0.80]
        let landA: [CGFloat] = [0.16, 0.34, 0.54]
        let aa = s.flying ? flyingA[clamp(c.tier - 1, 0, 2)] : landA[clamp(c.tier - 1, 0, 2)]
        GFX.fillRadialGradient(
            ctx,
            colors: [pal.aura.withAlpha(0.65 * aa * 1.6), pal.aura.withAlpha(0.2 * aa * 1.6), pal.aura.withAlpha(0)],
            locations: [0, 0.45, 1],
            center: CGPoint(x: 0, y: h * 0.5), startRadius: 0, endRadius: max(w, h) * 1.15
        )

        if s.flying {
            func drawWing(dir: CGFloat, sw: CGFloat, sh: CGFloat, yOff: CGFloat, col: RGBAColor) {
                ctx.saveGState()
                ctx.translateBy(x: dir * (w * 0.46), y: h * 0.56 + yOff)
                ctx.rotate(by: dir * (-c.flap))
                ctx.setFillColor(col.cgColor)
                ctx.setStrokeColor(RGBAColor(117, 189, 250, 0.85).cgColor)
                ctx.setLineWidth(1)
                GFX.addEllipse(ctx, cx: dir * sw * 0.42, cy: 1.5, rx: sw, ry: sh, rot: dir * 0.22)
                ctx.drawPath(using: .fillStroke)
                ctx.restoreGState()
            }
            drawWing(dir: -1, sw: 11 / 2 * 1.9, sh: 6.2 / 2 * 1.9, yOff: 2, col: RGBAColor(240, 250, 255, 0.85))
            drawWing(dir: 1, sw: 11 / 2 * 1.9, sh: 6.2 / 2 * 1.9, yOff: 2, col: RGBAColor(240, 250, 255, 0.85))
            if c.tier >= 2 {
                drawWing(dir: -1, sw: 8.5 / 2 * 1.9, sh: 5 / 2 * 1.9, yOff: -2.6, col: RGBAColor(255, 214, 245, 0.86))
                drawWing(dir: 1, sw: 8.5 / 2 * 1.9, sh: 5 / 2 * 1.9, yOff: -2.6, col: RGBAColor(255, 214, 245, 0.86))
            }
            if c.bubble {
                ctx.setFillColor(RGBAColor(184, 245, 255, 0.16).cgColor)
                ctx.setStrokeColor(RGBAColor(209, 250, 255, 0.75).cgColor)
                ctx.setLineWidth(1.2)
                GFX.addCircle(ctx, x: 0, y: h * 0.5, r: w * 0.78)
                ctx.drawPath(using: .fillStroke)
            }
        } else {
            if c.isHanging || c.isOnStairs {
                ctx.setFillColor(pal.top.cgColor)
                ctx.setStrokeColor(pal.stroke.cgColor)
                ctx.setLineWidth(1.2)
                let hl: CGPoint
                let hr: CGPoint
                if c.isHanging {
                    let sh: CGFloat = abs(c.vx) > 8 ? CGFloat(sin(t * 13 + Double(s.z))) : 0
                    hl = CGPoint(x: -w / 2 + 2.5 + sh * 2.2, y: h - 1 + max(0, sh) * 1.4)
                    hr = CGPoint(x: w / 2 - 2.5 - sh * 2.2, y: h - 1 + max(0, -sh) * 1.4)
                } else {
                    let r = CGFloat(sin(c.walkCycle)) * 3.4
                    hl = CGPoint(x: -w / 2 + 0.5, y: h * 0.55 + r)
                    hr = CGPoint(x: w / 2 - 0.5, y: h * 0.55 - r)
                }
                GFX.addCircle(ctx, x: hl.x, y: hl.y, r: 3.1); ctx.drawPath(using: .fillStroke)
                GFX.addCircle(ctx, x: hr.x, y: hr.y, r: 3.1); ctx.drawPath(using: .fillStroke)
            }

            var fL = CGPoint(x: -4, y: 2.2)
            var fR = CGPoint(x: 4, y: 2.2)
            if c.isHanging {
                let k = CGFloat(sin(t * 9.0 + Double(s.z))) * 1.8
                let d = CGFloat(sin(t * 5.6)) * 1.6
                fL = CGPoint(x: -4 + d, y: 2.2 + k)
                fR = CGPoint(x: 4 + d, y: 2.2 - k)
            } else if c.isOnStairs {
                let f = CGFloat(sin(c.walkCycle)) * 2.0
                fL = CGPoint(x: -4, y: 2.2 - f)
                fR = CGPoint(x: 4, y: 2.2 + f)
            } else if c.moving {
                let st = CGFloat(sin(c.walkCycle)) * 2.8
                fL = CGPoint(x: -4 + st, y: 2.2)
                fR = CGPoint(x: 4 - st, y: 2.2)
            }
            ctx.setFillColor(pal.bot.cgColor)
            ctx.setStrokeColor(pal.stroke.cgColor)
            ctx.setLineWidth(1.1)
            GFX.addCircle(ctx, x: fL.x, y: fL.y, r: 3); ctx.drawPath(using: .fillStroke)
            GFX.addCircle(ctx, x: fR.x, y: fR.y, r: 3); ctx.drawPath(using: .fillStroke)
        }

        // Body
        let bodyH = h - (s.flying ? 0 : 2)
        GFX.drawBlobBody(ctx, x0: -w / 2, y0: s.flying ? 0 : 2, w: w, h: bodyH, top: pal.top, bot: pal.bot, stroke: pal.stroke, r: 5.5, lw: 1.4)

        // Face
        let cheekScales: [CGFloat] = [1.0, 1.16, 1.26]
        GFX.drawFace(ctx, GFX.FaceSpec(
            eyeY: h * 0.60, eyeSep: w * 0.21, eyeR: 3.3, pupilR: 1.8,
            shiftX: 0.8, shiftY: 0,
            blink: c.blink < 0 && c.happy <= 0,
            happy: c.happy > 0 && !c.worried,
            dizzy: false, mouthO: c.worried,
            cheekY: h * 0.44, cheekX: w * 0.34,
            cheekScale: cheekScales[clamp(c.tier - 1, 0, 2)], cheekW: 0.75,
            smileY: h * 0.42 - 2.2, smileR: 2.4, stroke: pal.stroke
        ))

        drawCompanionDecor(engine, c, w: w, h: h, in: ctx)
        ctx.restoreGState()
    }

    private static func drawCompanionDecor(_ engine: GameEngine, _ c: Companion, w: CGFloat, h: CGFloat, in ctx: CGContext) {
        let s = c.slot, pal = s.pal, tier = c.tier
        ctx.setLineJoin(.round)

        // Tier 1
        switch s.id {
        case .mint:
            ctx.setStrokeColor(pal.stroke.cgColor); ctx.setLineWidth(1.6); ctx.setLineCap(.round)
            ctx.move(to: CGPoint(x: 0, y: h - 1))
            ctx.addQuadCurve(to: CGPoint(x: 1, y: h + 4.5), control: CGPoint(x: -1, y: h + 2))
            ctx.strokePath()
            ctx.setFillColor(RGBAColor(92, 240, 163).cgColor); ctx.setLineWidth(1)
            GFX.addEllipse(ctx, cx: 2.6, cy: h + 5.2, rx: 3.0, ry: 1.6, rot: 0.35)
            ctx.drawPath(using: .fillStroke)
        case .peach:
            for d: CGFloat in [-1, 1] {
                ctx.setFillColor(RGBAColor(87, 219, 112).cgColor)
                ctx.setStrokeColor(RGBAColor(31, 117, 51).cgColor); ctx.setLineWidth(0.9)
                GFX.addEllipse(ctx, cx: d * 2.8, cy: h + 0.8, rx: 2.6, ry: 1.4, rot: d * 0.42)
                ctx.drawPath(using: .fillStroke)
            }
        case .pixie:
            ctx.setFillColor(RGBAColor(250, 242, 158, 0.95).cgColor)
            ctx.setStrokeColor(pal.stroke.cgColor); ctx.setLineWidth(0.8)
            GFX.addCircle(ctx, x: 0, y: h + 2.2, r: 2.3)
            ctx.drawPath(using: .fillStroke)
        }

        // Tier 2 (Blossom)
        if tier >= 2 {
            switch s.id {
            case .mint:
                ctx.saveGState()
                ctx.translateBy(x: 0, y: h + 4.5)
                for k in 0..<5 {
                    let a = CGFloat(k) * .pi * 2 / 5
                    ctx.setFillColor(RGBAColor(255, 184, 219).cgColor)
                    ctx.setStrokeColor(RGBAColor(219, 97, 148, 0.85).cgColor); ctx.setLineWidth(0.7)
                    GFX.addCircle(ctx, x: cos(a) * 3, y: sin(a) * 3, r: 2.6)
                    ctx.drawPath(using: .fillStroke)
                }
                ctx.setFillColor(RGBAColor(255, 230, 82).cgColor)
                GFX.addCircle(ctx, x: 0, y: 0, r: 1.8); ctx.fillPath()
                ctx.restoreGState()
            case .peach:
                ctx.saveGState()
                ctx.translateBy(x: 0, y: h + 1.8)
                for d: CGFloat in [-1, 1] {
                    ctx.setFillColor(RGBAColor(255, 107, 168).cgColor)
                    ctx.setStrokeColor(RGBAColor(163, 36, 87).cgColor); ctx.setLineWidth(1)
                    GFX.addEllipse(ctx, cx: d * 3.8, cy: 0.6, rx: 3.1, ry: 2.1, rot: -d * 0.28)
                    ctx.drawPath(using: .fillStroke)
                }
                ctx.setFillColor(RGBAColor(255, 199, 224).cgColor)
                ctx.setStrokeColor(RGBAColor(163, 36, 87).cgColor); ctx.setLineWidth(0.9)
                GFX.addCircle(ctx, x: 0, y: 0, r: 2); ctx.drawPath(using: .fillStroke)
                ctx.restoreGState()
            case .pixie:
                ctx.saveGState()
                ctx.translateBy(x: 0, y: h + 1.8)
                ctx.setFillColor(RGBAColor(255, 235, 87).cgColor)
                ctx.setStrokeColor(RGBAColor(204, 122, 10, 0.9).cgColor); ctx.setLineWidth(0.8)
                ctx.beginPath()
                for k in 0..<8 {
                    let a = CGFloat(k) * .pi / 4
                    let r: CGFloat = k % 2 == 0 ? 4.2 : 1.5
                    let pt = CGPoint(x: cos(a) * r, y: sin(a) * r)
                    if k == 0 { ctx.move(to: pt) } else { ctx.addLine(to: pt) }
                }
                ctx.closePath(); ctx.drawPath(using: .fillStroke)
                ctx.restoreGState()
            }
        }

        // Tier 3 (Royal)
        if tier >= 3 {
            if s.flying {
                ctx.setStrokeColor(RGBAColor(255, 230, 82, 0.96).cgColor); ctx.setLineWidth(2)
                GFX.addEllipse(ctx, cx: 0, cy: h + 6, rx: 6.7, ry: 2.2); ctx.strokePath()
                ctx.saveGState()
                ctx.translateBy(x: 0, y: h * 0.5)
                ctx.rotate(by: CGFloat(engine.gameTime * 2.4))
                for k in 0..<3 {
                    let a = CGFloat(k) * .pi * 2 / 3
                    ctx.setFillColor((k % 2 == 0 ? RGBAColor(255, 240, 115, 0.96) : RGBAColor(255, 194, 235, 0.96)).cgColor)
                    GFX.addCircle(ctx, x: cos(a) * 14.5, y: sin(a) * 10.5, r: 1.8); ctx.fillPath()
                }
                ctx.restoreGState()
            } else {
                ctx.saveGState()
                ctx.translateBy(x: 0, y: h + (s.id == .mint ? 6.5 : 4.2))
                ctx.setFillColor(RGBAColor(255, 219, 56).cgColor)
                ctx.setStrokeColor(RGBAColor(184, 107, 10).cgColor); ctx.setLineWidth(1.1)
                ctx.beginPath()
                ctx.move(to: CGPoint(x: -5.5, y: 0))
                ctx.addLine(to: CGPoint(x: -6.2, y: 6.2))
                ctx.addLine(to: CGPoint(x: -2.4, y: 3.4))
                ctx.addLine(to: CGPoint(x: 0, y: 7.4))
                ctx.addLine(to: CGPoint(x: 2.4, y: 3.4))
                ctx.addLine(to: CGPoint(x: 6.2, y: 6.2))
                ctx.addLine(to: CGPoint(x: 5.5, y: 0))
                ctx.closePath(); ctx.drawPath(using: .fillStroke)
                ctx.setFillColor((s.id == .mint ? RGBAColor(255, 92, 148) : RGBAColor(97, 214, 255)).cgColor)
                GFX.addCircle(ctx, x: 0, y: 2.4, r: 1.5); ctx.fillPath()
                ctx.restoreGState()
            }
        }
    }

    // MARK: - Weather, FX, Black Holes, Badges

    private static func drawWeather(_ engine: GameEngine, in ctx: CGContext) {
        for w in engine.weather {
            let fadeIn = clamp(w.age / 0.6, 0, 1)
            let fadeOut = clamp((w.maxAge - w.age) / 1.2, 0, 1)
            let a = CGFloat(min(fadeIn, fadeOut))
            ctx.saveGState()
            ctx.setAlpha(a)
            ctx.translateBy(x: w.x, y: w.y)
            ctx.rotate(by: w.rot)
            switch w.kind {
            case .petal:
                ctx.setFillColor(RGBAColor(255, 184, 214, 0.85).cgColor)
                GFX.addEllipse(ctx, cx: 0, cy: 0, rx: w.size, ry: w.size * 0.55); ctx.fillPath()
                ctx.setFillColor(RGBAColor(255, 224, 236, 0.9).cgColor)
                GFX.addEllipse(ctx, cx: 0.6, cy: 0.4, rx: w.size * 0.5, ry: w.size * 0.25); ctx.fillPath()
            case .firefly:
                let pulse = CGFloat(0.5 + 0.5 * sin(w.age * 3.4 + w.phase))
                GFX.fillRadialGradient(
                    ctx,
                    colors: [RGBAColor(255, 240, 128, 0.8 * pulse).cgColor, RGBAColor(255, 240, 128, 0).cgColor],
                    locations: [0, 1], center: .zero, startRadius: 0, endRadius: w.size * 5
                )
                ctx.setFillColor(RGBAColor(255, 252, 199, 0.5 + 0.5 * pulse).cgColor)
                GFX.addCircle(ctx, x: 0, y: 0, r: w.size * 0.8); ctx.fillPath()
            case .leaf:
                ctx.setFillColor(w.hue.cgColor)
                GFX.addEllipse(ctx, cx: 0, cy: 0, rx: w.size, ry: w.size * 0.5); ctx.fillPath()
                ctx.setStrokeColor(RGBAColor(80, 30, 10, 0.5).cgColor); ctx.setLineWidth(0.7)
                ctx.move(to: CGPoint(x: -w.size, y: 0)); ctx.addLine(to: CGPoint(x: w.size, y: 0)); ctx.strokePath()
            case .snow:
                ctx.setFillColor(RGBAColor(255, 255, 255, 0.92).cgColor)
                GFX.addCircle(ctx, x: 0, y: 0, r: w.size); ctx.fillPath()
            }
            ctx.restoreGState()
        }
    }

    private static func drawFx(_ engine: GameEngine, in ctx: CGContext) {
        for f in engine.fx {
            let k = CGFloat(clamp(f.life / max(0.001, f.maxLife), 0, 1))
            ctx.saveGState()
            switch f.k {
            case .puff:
                ctx.setAlpha(k * 0.8)
                ctx.setFillColor(f.color.cgColor)
                GFX.addCircle(ctx, x: f.x, y: f.y, r: f.r * (1.6 - 0.6 * k)); ctx.fillPath()
            case .dot:
                ctx.setAlpha(min(1, k * 1.6))
                ctx.setFillColor(f.color.cgColor)
                GFX.addCircle(ctx, x: f.x, y: f.y, r: f.r * (0.4 + 0.6 * k)); ctx.fillPath()
            case .bubble:
                ctx.setAlpha(min(1, k * 1.8))
                ctx.setFillColor(f.color.cgColor)
                ctx.setStrokeColor(RGBAColor(255, 255, 255, 0.9).cgColor); ctx.setLineWidth(0.9)
                GFX.addCircle(ctx, x: f.x, y: f.y, r: f.r); ctx.drawPath(using: .fillStroke)
            case .star:
                ctx.setAlpha(k)
                ctx.setFillColor(f.color.cgColor)
                let r = f.r * (0.5 + k * 0.7)
                ctx.beginPath()
                ctx.move(to: CGPoint(x: f.x, y: f.y + r))
                ctx.addLine(to: CGPoint(x: f.x + r * 0.32, y: f.y + r * 0.32))
                ctx.addLine(to: CGPoint(x: f.x + r, y: f.y))
                ctx.addLine(to: CGPoint(x: f.x + r * 0.32, y: f.y - r * 0.32))
                ctx.addLine(to: CGPoint(x: f.x, y: f.y - r))
                ctx.addLine(to: CGPoint(x: f.x - r * 0.32, y: f.y - r * 0.32))
                ctx.addLine(to: CGPoint(x: f.x - r, y: f.y))
                ctx.addLine(to: CGPoint(x: f.x - r * 0.32, y: f.y + r * 0.32))
                ctx.closePath(); ctx.fillPath()
            case .rect:
                ctx.setAlpha(min(1, k * 2))
                ctx.setFillColor(f.color.cgColor)
                ctx.translateBy(x: f.x, y: f.y); ctx.rotate(by: f.rot)
                ctx.fill(CGRect(x: -f.r, y: -f.r * 0.5, width: f.r * 2, height: f.r))
            case .petal:
                ctx.setAlpha(min(1, k * 1.6))
                ctx.setFillColor(f.color.cgColor)
                ctx.translateBy(x: f.x, y: f.y); ctx.rotate(by: f.rot)
                GFX.addEllipse(ctx, cx: 0, cy: 0, rx: f.r, ry: f.r * 0.55); ctx.fillPath()
            case .ring:
                let u = 1.0 - Double(k)
                ctx.setAlpha(k)
                ctx.setStrokeColor(f.color.cgColor)
                ctx.setLineWidth(f.lw * k + 0.6)
                GFX.addCircle(ctx, x: f.x, y: f.y, r: f.r + (f.maxR - f.r) * CGFloat(easeOutCubic(u)))
                ctx.strokePath()
            case .ghost:
                ctx.setAlpha(k * 0.34)
                ctx.setFillColor(RGBAColor(122, 255, 166).cgColor)
                GFX.addRoundedRect(ctx, x: f.x, y: f.y + 4, w: WC.playerWidth, h: WC.playerHeight - 4, r: 8)
                ctx.fillPath()
            case .streak:
                ctx.setAlpha(k * 0.7)
                ctx.setStrokeColor(RGBAColor(210, 255, 232, 0.9).cgColor)
                ctx.setLineWidth(5 * k + 1)
                ctx.setLineCap(.round)
                ctx.move(to: CGPoint(x: f.x, y: f.y))
                ctx.addLine(to: CGPoint(x: f.x, y: f.y2 + 20))
                ctx.strokePath()
            case .text:
                let pop = 0.7 + 0.36 * clamp((1 - k) * 8, 0, 1) - 0.06 * clamp((1 - k) * 8 - 1, 0, 1)
                ctx.setAlpha(clamp(k * 2.2, 0, 1))
                ctx.translateBy(x: f.x, y: f.y)
                let sc = min(1.06, pop)
                ctx.scaleBy(x: sc, y: sc)
                GFX.drawText(ctx, f.text, x: 0, y: 0, size: 18, weight: .heavy, fill: f.color.uiColor, stroke: UIColor(red: 10/255, green: 18/255, blue: 36/255, alpha: 0.92), strokeWidth: 3.5)
            }
            ctx.restoreGState()
        }
    }

    private static func drawBlackHole(_ b: BlackHole, in ctx: CGContext) {
        let s: Double
        if b.age < b.openDur { s = easeOutBack(b.age / b.openDur) }
        else if b.age < b.openDur + b.holdDur { s = 1 + 0.05 * sin(b.age * 22) }
        else { s = 1 - easeInCubic((b.age - b.openDur - b.holdDur) / b.closeDur) }
        let r = b.maxR * CGFloat(max(0, s))
        if r < 0.5 { return }
        let gold = b.golden

        ctx.saveGState()
        ctx.translateBy(x: b.x, y: b.y)
        GFX.fillRadialGradient(
            ctx,
            colors: [
                (gold ? RGBAColor(255, 214, 77, 0.55) : RGBAColor(160, 102, 255, 0.55)).cgColor,
                (gold ? RGBAColor(255, 214, 77, 0) : RGBAColor(160, 102, 255, 0)).cgColor,
            ],
            locations: [0, 1], center: .zero, startRadius: r * 0.4, endRadius: r * 2.1
        )
        ctx.setLineCap(.round)
        ctx.saveGState()
        ctx.rotate(by: CGFloat(b.age * 5))
        ctx.setStrokeColor((gold ? RGBAColor(255, 230, 128, 0.9) : RGBAColor(199, 158, 255, 0.9)).cgColor)
        ctx.setLineWidth(2.6)
        for i in 0..<3 {
            let a = CGFloat(i) * 2.09
            ctx.addArc(center: .zero, radius: r * 1.05, startAngle: a, endAngle: a + 1.1, clockwise: false)
            ctx.strokePath()
        }
        ctx.restoreGState()

        ctx.saveGState()
        ctx.rotate(by: CGFloat(-b.age * 7.5))
        ctx.setStrokeColor((gold ? RGBAColor(255, 171, 46, 0.85) : RGBAColor(110, 64, 224, 0.85)).cgColor)
        ctx.setLineWidth(2)
        for i in 0..<3 {
            let a = CGFloat(i) * 2.09 + 0.5
            ctx.addArc(center: .zero, radius: r * 0.78, startAngle: a, endAngle: a + 1.0, clockwise: false)
            ctx.strokePath()
        }
        ctx.restoreGState()

        ctx.setFillColor((gold ? RGBAColor(66, 26, 2) : RGBAColor(10, 4, 28)).cgColor)
        GFX.addCircle(ctx, x: 0, y: 0, r: r * 0.62); ctx.fillPath()
        ctx.restoreGState()
    }

    private static func drawBadges(_ engine: GameEngine, in ctx: CGContext) {
        let p = engine.p
        let L = engine.world.layout
        guard engine.phase == .playing && p.visible else { return }
        let cx = p.x + WC.playerWidth / 2
        let sideOffset: CGFloat = (p.x > WC.width - 82) ? -38 : 38

        if L.isOceanFloor {
            let ratio = CGFloat(clamp(engine.breath / WC.oceanMaxBreath, 0, 1))
            let urgent = engine.breath <= 2.8 && !engine.refilling
            let accent: RGBAColor
            if engine.refilling { accent = RGBAColor(64, 230, 128) }
            else if engine.breath <= 2.5 { accent = RGBAColor(250, 87, 87) }
            else if engine.breath <= 4.5 { accent = RGBAColor(252, 166, 51) }
            else { accent = RGBAColor(51, 219, 250) }

            let by = p.y + WC.playerHeight * 0.62
            ctx.saveGState()
            ctx.translateBy(x: cx + sideOffset, y: by)
            if urgent {
                let sc = CGFloat(1 + 0.09 * abs(sin(engine.gameTime * 8.5)))
                ctx.scaleBy(x: sc, y: sc)
            }
            ctx.setFillColor((urgent ? RGBAColor(107, 15, 20, 0.9) : RGBAColor(10, 28, 51, 0.88)).cgColor)
            ctx.setStrokeColor(accent.cgColor); ctx.setLineWidth(1.6)
            GFX.addRoundedRect(ctx, x: -22, y: -12, w: 44, h: 24, r: 7); ctx.drawPath(using: .fillStroke)
            GFX.drawText(ctx, String(format: "%.1fs", engine.breath), x: 0, y: 3.5, size: 10, weight: .heavy, fill: urgent ? RGBAColor(255, 199, 199).uiColor : .white)
            ctx.setFillColor(RGBAColor(255, 255, 255, 0.18).cgColor)
            GFX.addRoundedRect(ctx, x: -17, y: -8, w: 34, h: 4, r: 2); ctx.fillPath()
            ctx.setFillColor(accent.cgColor)
            GFX.addRoundedRect(ctx, x: -17, y: -8, w: max(2, 34 * ratio), h: 4, r: 2); ctx.fillPath()
            ctx.restoreGState()
        }

        let showGrip = p.state == .hanging || p.grip < WC.maxGripDuration - 0.05
        if showGrip {
            let ratio = CGFloat(clamp(p.grip / WC.maxGripDuration, 0, 1))
            let hang = p.state == .hanging
            let urgent = hang && p.grip <= 1.5
            let accent: RGBAColor
            if !hang { accent = RGBAColor(89, 240, 153) }
            else if p.grip <= 1.5 { accent = RGBAColor(250, 87, 87) }
            else if p.grip <= 2.8 { accent = RGBAColor(252, 184, 56) }
            else { accent = RGBAColor(89, 240, 153) }

            let yOff: CGFloat = L.isOceanFloor ? -26 : 0
            let by = min(WC.groundCeilingY - 14, p.y + WC.playerHeight * 0.62 + yOff)
            ctx.saveGState()
            ctx.translateBy(x: cx + sideOffset, y: by)
            if urgent {
                let sc = CGFloat(1 + 0.09 * abs(sin(engine.gameTime * 9.5)))
                ctx.scaleBy(x: sc, y: sc)
            }
            ctx.setFillColor((urgent ? RGBAColor(107, 20, 15, 0.9) : RGBAColor(13, 36, 26, 0.86)).cgColor)
            ctx.setStrokeColor(accent.cgColor); ctx.setLineWidth(1.5)
            GFX.addRoundedRect(ctx, x: -22, y: -11, w: 44, h: 22, r: 7); ctx.drawPath(using: .fillStroke)
            GFX.drawText(ctx, String(format: "✋ %.1fs", p.grip), x: 0, y: 3.5, size: 9.5, weight: .heavy, fill: urgent ? RGBAColor(255, 204, 189).uiColor : .white)
            ctx.setFillColor(RGBAColor(255, 255, 255, 0.18).cgColor)
            GFX.addRoundedRect(ctx, x: -17, y: -7.5, w: 34, h: 3.8, r: 1.9); ctx.fillPath()
            ctx.setFillColor(accent.cgColor)
            GFX.addRoundedRect(ctx, x: -17, y: -7.5, w: max(2, 34 * ratio), h: 3.8, r: 1.9); ctx.fillPath()
            ctx.restoreGState()
        }
    }
}
