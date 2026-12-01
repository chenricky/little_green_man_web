import CoreGraphics
import Foundation
import UIKit

/// Procedural scenery, static level layer caching, and character drawing helpers in Y-UP 960x540 coordinates.
enum GFX {
    static let colorSpace = CGColorSpaceCreateDeviceRGB()

    struct CharColors {
        let top: RGBAColor
        let bot: RGBAColor
        let stroke: RGBAColor
        let foot: RGBAColor
    }

    static let greenColors = CharColors(top: RGBAColor(64, 224, 115), bot: RGBAColor(23, 158, 71), stroke: RGBAColor(15, 77, 38), foot: RGBAColor(18, 128, 58))
    static let hurtColors  = CharColors(top: RGBAColor(252, 92, 92), bot: RGBAColor(199, 36, 36), stroke: RGBAColor(122, 15, 15), foot: RGBAColor(170, 30, 30))
    static let goodColors  = CharColors(top: RGBAColor(133, 250, 158), bot: RGBAColor(46, 204, 102), stroke: RGBAColor(250, 209, 36), foot: RGBAColor(30, 160, 80))
    static let redColors   = CharColors(top: RGBAColor(250, 92, 92), bot: RGBAColor(194, 33, 41), stroke: RGBAColor(122, 18, 20), foot: RGBAColor(150, 25, 30))
    static let goldColors  = CharColors(top: RGBAColor(255, 237, 107), bot: RGBAColor(242, 168, 20), stroke: RGBAColor(166, 92, 8), foot: RGBAColor(214, 140, 14))

    // MARK: - Path Helpers

    static func addRoundedRect(_ ctx: CGContext, x: CGFloat, y: CGFloat, w: CGFloat, h: CGFloat, r: CGFloat) {
        let rad = max(0, min(r, w / 2, h / 2))
        let path = CGPath(roundedRect: CGRect(x: x, y: y, width: w, height: h), cornerWidth: rad, cornerHeight: rad, transform: nil)
        ctx.addPath(path)
    }

    static func addCircle(_ ctx: CGContext, x: CGFloat, y: CGFloat, r: CGFloat) {
        let rr = abs(r)
        ctx.addEllipse(in: CGRect(x: x - rr, y: y - rr, width: rr * 2, height: rr * 2))
    }

    static func addEllipse(_ ctx: CGContext, cx: CGFloat, cy: CGFloat, rx: CGFloat, ry: CGFloat, rot: CGFloat = 0) {
        let arx = abs(rx), ary = abs(ry)
        if rot == 0 {
            ctx.addEllipse(in: CGRect(x: cx - arx, y: cy - ary, width: arx * 2, height: ary * 2))
        } else {
            var t = CGAffineTransform(translationX: cx, y: cy).rotated(by: rot)
            let p = CGPath(ellipseIn: CGRect(x: -arx, y: -ary, width: arx * 2, height: ary * 2), transform: &t)
            ctx.addPath(p)
        }
    }

    static func fillLinearGradient(
        _ ctx: CGContext,
        colors: [CGColor],
        locations: [CGFloat],
        start: CGPoint,
        end: CGPoint
    ) {
        guard let grad = CGGradient(colorsSpace: colorSpace, colors: colors as CFArray, locations: locations) else { return }
        ctx.drawLinearGradient(grad, start: start, end: end, options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])
    }

    static func fillRadialGradient(
        _ ctx: CGContext,
        colors: [CGColor],
        locations: [CGFloat],
        center: CGPoint,
        startRadius: CGFloat,
        endRadius: CGFloat
    ) {
        guard let grad = CGGradient(colorsSpace: colorSpace, colors: colors as CFArray, locations: locations) else { return }
        ctx.drawRadialGradient(grad, startCenter: center, startRadius: startRadius, endCenter: center, endRadius: endRadius, options: [])
    }

    /// Draw centered/aligned text in a Y-UP context (un-flips locally for UIKit NSAttributedString).
    static func drawText(
        _ ctx: CGContext,
        _ str: String,
        x: CGFloat,
        y: CGFloat,
        size: CGFloat,
        weight: UIFont.Weight = .heavy,
        fill: UIColor,
        stroke: UIColor? = nil,
        strokeWidth: CGFloat = 3
    ) {
        let baseFont = UIFont.systemFont(ofSize: size, weight: weight)
        let font: UIFont
        if let desc = baseFont.fontDescriptor.withDesign(.rounded) {
            font = UIFont(descriptor: desc, size: size)
        } else {
            font = baseFont
        }

        ctx.saveGState()
        ctx.translateBy(x: x, y: y)
        ctx.scaleBy(x: 1, y: -1)
        UIGraphicsPushContext(ctx)

        let ns = str as NSString
        let measureAttrs: [NSAttributedString.Key: Any] = [.font: font]
        let sz = ns.size(withAttributes: measureAttrs)
        let pt = CGPoint(x: -sz.width / 2, y: -sz.height / 2)

        if let stroke = stroke {
            let strokeAttrs: [NSAttributedString.Key: Any] = [
                .font: font,
                .strokeColor: stroke,
                .strokeWidth: strokeWidth * 2.5,
                .foregroundColor: fill,
            ]
            ns.draw(at: pt, withAttributes: strokeAttrs)
        }

        let fillAttrs: [NSAttributedString.Key: Any] = [
            .font: font,
            .foregroundColor: fill,
        ]
        ns.draw(at: pt, withAttributes: fillAttrs)

        UIGraphicsPopContext()
        ctx.restoreGState()
    }

    // MARK: - Sky & Background

    static func drawSky(_ ctx: CGContext, theme: SkyTheme, alpha: CGFloat = 1) {
        ctx.saveGState()
        ctx.setAlpha(alpha)
        ctx.clip(to: CGRect(x: -10, y: -10, width: WC.width + 20, height: WC.height + 20))
        fillLinearGradient(
            ctx,
            colors: [theme.bottom.cgColor, theme.mid.cgColor, theme.top.cgColor],
            locations: [0, 0.44, 1],
            start: CGPoint(x: 0, y: 0),
            end: CGPoint(x: 0, y: WC.height)
        )
        ctx.restoreGState()
    }

    static func drawSun(_ ctx: CGContext, theme: SkyTheme, t: Double, season: Season) {
        ctx.saveGState()
        ctx.translateBy(x: 842, y: 448)
        fillRadialGradient(
            ctx,
            colors: [theme.sun.withAlpha(0.7), theme.sun.withAlpha(0.22), theme.sun.withAlpha(0)],
            locations: [0, 0.45, 1],
            center: .zero,
            startRadius: 0,
            endRadius: 96
        )

        if !theme.stars {
            ctx.saveGState()
            ctx.rotate(by: CGFloat(t * 0.12))
            ctx.setFillColor(theme.sun.withAlpha(season == .winter ? 0.05 : 0.09))
            for i in 0..<10 {
                let a = CGFloat(i) * .pi * 2 / 10
                ctx.beginPath()
                ctx.move(to: .zero)
                ctx.addLine(to: CGPoint(x: cos(a - 0.08) * 110, y: sin(a - 0.08) * 110))
                ctx.addLine(to: CGPoint(x: cos(a + 0.08) * 110, y: sin(a + 0.08) * 110))
                ctx.closePath()
                ctx.fillPath()
            }
            ctx.restoreGState()

            ctx.setFillColor(theme.sun.cgColor)
            addCircle(ctx, x: 0, y: 0, r: 24)
            ctx.fillPath()

            ctx.setFillColor(RGBAColor(255, 255, 255, 0.45).cgColor)
            addCircle(ctx, x: -6, y: 7, r: 9)
            ctx.fillPath()
        } else {
            ctx.setFillColor(theme.sun.withAlpha(0.95))
            addCircle(ctx, x: 0, y: 0, r: 22)
            ctx.fillPath()

            ctx.setFillColor(RGBAColor(160, 170, 210, 0.35).cgColor)
            addCircle(ctx, x: 8, y: 5, r: 5)
            ctx.fillPath()
            addCircle(ctx, x: -7, y: -8, r: 3.6)
            ctx.fillPath()
        }
        ctx.restoreGState()
    }

    private static let cachedCloudImage: CGImage? = {
        let w = 240, h = 128
        guard let ctx = CGContext(
            data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0,
            space: colorSpace, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ) else { return nil }
        ctx.scaleBy(x: 2, y: 2)
        // Render in Y-UP (flip y compared to canvas Y-DOWN puffs: 64 - py)
        let puffs: [(CGFloat, CGFloat, CGFloat)] = [
            (30, 24, 19), (54, 34, 24), (80, 28, 21), (96, 22, 14), (58, 20, 19),
        ]
        ctx.setFillColor(RGBAColor(184, 214, 245, 0.45).cgColor)
        for (px, py, r) in puffs {
            addCircle(ctx, x: px, y: py - 3, r: r)
            ctx.fillPath()
        }
        ctx.setFillColor(RGBAColor(255, 255, 255, 0.92).cgColor)
        for (px, py, r) in puffs {
            addCircle(ctx, x: px, y: py, r: r)
            ctx.fillPath()
        }
        return ctx.makeImage()
    }()

    static func drawCloud(_ ctx: CGContext, x: CGFloat, y: CGFloat, scale: CGFloat, alpha: CGFloat) {
        guard let img = cachedCloudImage else { return }
        ctx.saveGState()
        ctx.setAlpha(alpha)
        ctx.translateBy(x: x, y: y)
        ctx.scaleBy(x: scale, y: scale)
        ctx.draw(img, in: CGRect(x: -60, y: -32, width: 120, height: 64))
        ctx.restoreGState()
    }

    static func drawMountains(_ ctx: CGContext, color: RGBAColor, offX: CGFloat) {
        ctx.saveGState()
        ctx.translateBy(x: offX, y: 0)
        ctx.setFillColor(color.cgColor)
        ctx.beginPath()
        ctx.move(to: CGPoint(x: -80, y: 200))
        let pts: [(CGFloat, CGFloat)] = [
            (-80, 230), (60, 318), (170, 262), (300, 372), (430, 286),
            (560, 350), (690, 276), (810, 352), (930, 290), (1040, 330), (1040, 200),
        ]
        for (px, py) in pts { ctx.addLine(to: CGPoint(x: px, y: py)) }
        ctx.closePath()
        ctx.fillPath()
        ctx.restoreGState()
    }

    static func drawHills(_ ctx: CGContext, color: RGBAColor, offX: CGFloat, baseY: CGFloat, amp: CGFloat) {
        ctx.saveGState()
        ctx.translateBy(x: offX, y: 0)
        ctx.setFillColor(color.cgColor)
        ctx.beginPath()
        ctx.move(to: CGPoint(x: -80, y: 0))
        var x: CGFloat = -80
        while x <= 1040 {
            let y = baseY + amp * sin(x / 92) + amp * 0.55 * sin(x / 37 + 1.3)
            ctx.addLine(to: CGPoint(x: x, y: y))
            x += 16
        }
        ctx.addLine(to: CGPoint(x: 1040, y: 0))
        ctx.closePath()
        ctx.fillPath()
        ctx.restoreGState()
    }

    // MARK: - Static Level Painting (Cached to 2x CGImage)

    private static func paintTurf(_ ctx: CGContext, x: CGFloat, yTop: CGFloat, w: CGFloat, season: Season, thick: CGFloat = 13) {
        let sc = season.palette
        ctx.saveGState()
        ctx.beginPath()
        ctx.move(to: CGPoint(x: x, y: yTop))
        ctx.addLine(to: CGPoint(x: x + w, y: yTop))
        ctx.addLine(to: CGPoint(x: x + w, y: yTop - thick))
        let scallop: CGFloat = 18
        var sx = x + w
        while sx > x {
            let nx = max(x, sx - scallop)
            let mx = (sx + nx) / 2
            ctx.addQuadCurve(to: CGPoint(x: nx, y: yTop - thick), control: CGPoint(x: mx, y: yTop - thick - 5.5))
            sx = nx
        }
        ctx.closePath()
        ctx.clip()
        fillLinearGradient(
            ctx,
            colors: [sc.turfDeep.cgColor, sc.turfMid.cgColor, sc.turfTop.cgColor],
            locations: [0, 0.55, 1],
            start: CGPoint(x: 0, y: yTop - 18),
            end: CGPoint(x: 0, y: yTop)
        )
        ctx.restoreGState()

        ctx.setFillColor(RGBAColor(255, 255, 255, season == .winter ? 0.72 : 0.42).cgColor)
        ctx.fill(CGRect(x: x, y: yTop - 2.5, width: w, height: 2.5))
    }

    private static func paintGroundSegment(_ ctx: CGContext, seg: GroundSegment, layout: FloorLayout) {
        let x = seg.x, w = seg.width, h = WC.groundY
        let season = layout.season
        ctx.saveGState()
        ctx.clip(to: CGRect(x: x, y: 0, width: w, height: h))

        if layout.isOceanFloor {
            fillLinearGradient(
                ctx,
                colors: [RGBAColor(122, 99, 56).cgColor, RGBAColor(184, 156, 92).cgColor, RGBAColor(224, 199, 128).cgColor],
                locations: [0, 0.6, 1],
                start: CGPoint(x: 0, y: 0),
                end: CGPoint(x: 0, y: h)
            )
            ctx.setFillColor(RGBAColor(107, 87, 46, 0.22).cgColor)
            var rx = x + 18
            while rx < x + w - 18 {
                let seed = Int(floor(rx * 11.3))
                let ry = CGFloat(14 + (seed % 40))
                addEllipse(ctx, cx: rx, cy: ry + 2, rx: 10, ry: 2.3)
                ctx.fillPath()
                rx += 44
            }
            ctx.setFillColor(RGBAColor(168, 240, 235, 0.38).cgColor)
            ctx.fill(CGRect(x: x, y: h - 5, width: w, height: 5))
        } else {
            let dirtColors: [CGColor] = season == .winter
                ? [RGBAColor(61, 61, 77).cgColor, RGBAColor(97, 92, 107).cgColor, RGBAColor(122, 112, 122).cgColor]
                : [RGBAColor(77, 41, 20).cgColor, RGBAColor(117, 69, 36).cgColor, RGBAColor(143, 89, 48).cgColor]
            fillLinearGradient(ctx, colors: dirtColors, locations: [0, 0.55, 1], start: CGPoint(x: 0, y: 0), end: CGPoint(x: 0, y: h - 12))

            ctx.setFillColor(RGBAColor(61, 31, 13, 0.18).cgColor)
            ctx.fill(CGRect(x: x, y: h * 0.26, width: w, height: 6))
            ctx.fill(CGRect(x: x, y: h * 0.54, width: w, height: 5))

            var px = x + 14
            while px < x + w - 12 {
                let seed = Int(floor((px - x + 14) * 13.7))
                let py = CGFloat(12 + (seed % max(12, Int(h) - 32)))
                let rw = CGFloat(7 + (seed % 7))
                let rh = CGFloat(4.5 + Double(seed % 4))
                ctx.setFillColor(RGBAColor(66, 38, 20, 0.34).cgColor)
                addEllipse(ctx, cx: px, cy: py, rx: rw / 2, ry: rh / 2)
                ctx.fillPath()
                ctx.setFillColor(RGBAColor(184, 138, 92, 0.16).cgColor)
                addEllipse(ctx, cx: px, cy: py + 2, rx: rw * 0.3, ry: rh * 0.2)
                ctx.fillPath()
                px += 32
            }
            ctx.setFillColor(RGBAColor(41, 23, 10, 0.34).cgColor)
            ctx.fill(CGRect(x: x, y: h - 18, width: w, height: 5))
            paintTurf(ctx, x: x, yTop: h, w: w, season: season)
        }

        // Crisp pit cliff borders
        ctx.setStrokeColor(RGBAColor(41, 20, 8, 0.95).cgColor)
        ctx.setLineWidth(3)
        if x > 0 {
            ctx.move(to: CGPoint(x: x + 1.5, y: 0))
            ctx.addLine(to: CGPoint(x: x + 1.5, y: h))
            ctx.strokePath()
        }
        if x + w < WC.width {
            ctx.move(to: CGPoint(x: x + w - 1.5, y: 0))
            ctx.addLine(to: CGPoint(x: x + w - 1.5, y: h))
            ctx.strokePath()
        }
        ctx.restoreGState()
    }

    private static func paintStone(_ ctx: CGContext, s: StoneDef, season: Season) {
        let w = s.width, h = s.height
        ctx.saveGState()
        ctx.translateBy(x: s.x, y: s.y)

        let body = CGMutablePath()
        body.move(to: CGPoint(x: 2, y: 0))
        body.addLine(to: CGPoint(x: 0, y: h * 0.55))
        body.addLine(to: CGPoint(x: w * 0.22, y: h - 3))
        body.addLine(to: CGPoint(x: w * 0.68, y: h))
        body.addLine(to: CGPoint(x: w, y: h * 0.56))
        body.addLine(to: CGPoint(x: w - 2, y: 0))
        body.closeSubpath()

        ctx.saveGState()
        ctx.addPath(body)
        ctx.clip()
        fillLinearGradient(
            ctx,
            colors: [RGBAColor(71, 87, 110).cgColor, RGBAColor(122, 143, 168).cgColor, RGBAColor(173, 191, 214).cgColor],
            locations: [0, 0.55, 1],
            start: CGPoint(x: w * 0.7, y: 0),
            end: CGPoint(x: w * 0.2, y: h)
        )
        ctx.setFillColor(RGBAColor(255, 255, 255, 0.32).cgColor)
        ctx.beginPath()
        ctx.move(to: CGPoint(x: w * 0.08, y: h * 0.54))
        ctx.addLine(to: CGPoint(x: w * 0.24, y: h - 3))
        ctx.addLine(to: CGPoint(x: w * 0.66, y: h - 1))
        ctx.addLine(to: CGPoint(x: w * 0.46, y: h * 0.5))
        ctx.closePath()
        ctx.fillPath()

        ctx.setFillColor(RGBAColor(26, 36, 56, 0.34).cgColor)
        ctx.beginPath()
        ctx.move(to: CGPoint(x: w * 0.46, y: h * 0.5))
        ctx.addLine(to: CGPoint(x: w, y: h * 0.54))
        ctx.addLine(to: CGPoint(x: w, y: 0))
        ctx.addLine(to: CGPoint(x: w * 0.35, y: 0))
        ctx.closePath()
        ctx.fillPath()

        ctx.setStrokeColor(RGBAColor(41, 54, 77, 0.55).cgColor)
        ctx.setLineWidth(1.2)
        ctx.move(to: CGPoint(x: w * 0.44, y: h * 0.48))
        ctx.addLine(to: CGPoint(x: w * 0.54, y: h * 0.3))
        ctx.addLine(to: CGPoint(x: w * 0.48, y: h * 0.15))
        ctx.strokePath()

        ctx.setFillColor(season.palette.cap.cgColor)
        if season == .winter {
            addEllipse(ctx, cx: w * 0.46, cy: h - 3.2, rx: w * 0.34, ry: 4.2)
        } else {
            addEllipse(ctx, cx: w * 0.37, cy: h - 3.3, rx: w * 0.19, ry: 3.1)
        }
        ctx.fillPath()
        ctx.restoreGState()

        ctx.addPath(body)
        ctx.setStrokeColor(RGBAColor(43, 56, 77).cgColor)
        ctx.setLineWidth(2.2)
        ctx.setLineJoin(.round)
        ctx.strokePath()
        ctx.restoreGState()
    }

    private static func paintSecondFloor(_ ctx: CGContext, layout: FloorLayout) {
        let sf = layout.secondFloor
        let y0 = sf.bottomY, h = sf.height
        ctx.saveGState()
        ctx.clip(to: CGRect(x: sf.x, y: y0, width: sf.width, height: h))
        fillLinearGradient(
            ctx,
            colors: [RGBAColor(59, 33, 17).cgColor, RGBAColor(130, 80, 43).cgColor],
            locations: [0, 1],
            start: CGPoint(x: 0, y: y0),
            end: CGPoint(x: 0, y: y0 + h)
        )
        ctx.setFillColor(RGBAColor(30, 16, 8, 0.4).cgColor)
        ctx.fill(CGRect(x: sf.x, y: y0, width: sf.width, height: 4))
        ctx.setFillColor(RGBAColor(60, 34, 18, 0.35).cgColor)
        var px = sf.x + 20
        while px < sf.x + sf.width - 10 {
            addEllipse(ctx, cx: px, cy: y0 + 10 + CGFloat((Int(px) * 7) % 6), rx: 6, ry: 3)
            ctx.fillPath()
            px += 38
        }
        paintTurf(ctx, x: sf.x, yTop: y0 + h, w: sf.width, season: layout.isOceanFloor ? .summer : layout.season, thick: 11)
        ctx.restoreGState()

        ctx.setStrokeColor(RGBAColor(30, 16, 8, 0.9).cgColor)
        ctx.setLineWidth(2.5)
        ctx.move(to: CGPoint(x: sf.x, y: y0)); ctx.addLine(to: CGPoint(x: sf.x, y: y0 + h))
        ctx.move(to: CGPoint(x: sf.x + sf.width, y: y0)); ctx.addLine(to: CGPoint(x: sf.x + sf.width, y: y0 + h))
        ctx.strokePath()

        let b = layout.ceilingBeam
        if b.width > 0 {
            ctx.saveGState()
            ctx.clip(to: CGRect(x: b.x, y: b.bottomY, width: b.width, height: b.height))
            fillLinearGradient(
                ctx,
                colors: [RGBAColor(89, 107, 133).cgColor, RGBAColor(41, 54, 77).cgColor],
                locations: [0, 1],
                start: CGPoint(x: 0, y: b.bottomY),
                end: CGPoint(x: 0, y: b.bottomY + b.height)
            )
            ctx.restoreGState()
            ctx.setFillColor(RGBAColor(255, 255, 255, 0.28).cgColor)
            ctx.fill(CGRect(x: b.x, y: b.bottomY, width: b.width, height: 2))
            ctx.setFillColor(RGBAColor(184, 201, 230, 0.5).cgColor)
            var rx = b.x + 14
            while rx < b.x + b.width - 6 {
                addCircle(ctx, x: rx, y: b.bottomY + 5, r: 1.7)
                ctx.fillPath()
                rx += 46
            }
        }

        ctx.saveGState()
        ctx.clip(to: CGRect(x: sf.x, y: y0 - 3, width: sf.width, height: 3))
        fillLinearGradient(
            ctx,
            colors: [RGBAColor(60, 76, 100, 0.9).cgColor, RGBAColor(122, 142, 170, 0.9).cgColor],
            locations: [0, 1],
            start: CGPoint(x: 0, y: y0 - 3),
            end: CGPoint(x: 0, y: y0 + 2)
        )
        ctx.restoreGState()
    }

    private static func paintStairs(_ ctx: CGContext, st: StairsDef) {
        ctx.saveGState()
        let x = st.x, w = st.width, y0 = st.bottomY, y1 = st.topY
        ctx.setFillColor(RGBAColor(14, 22, 38, 0.62).cgColor)
        ctx.fill(CGRect(x: x - 2, y: y0, width: w + 4, height: y1 - y0))
        ctx.setStrokeColor(RGBAColor(8, 12, 22, 0.8).cgColor)
        ctx.setLineWidth(2)
        ctx.stroke(CGRect(x: x - 2, y: y0, width: w + 4, height: y1 - y0))

        let cols = [RGBAColor(204, 153, 92).cgColor, RGBAColor(163, 112, 61).cgColor]
        var i = 0
        var y = y0 + 8
        while y < y1 - 4 {
            ctx.setFillColor(cols[i % 2])
            addRoundedRect(ctx, x: x + 2, y: y, w: w - 4, h: 7, r: 2.5)
            ctx.fillPath()
            ctx.setFillColor(RGBAColor(255, 255, 255, 0.28).cgColor)
            ctx.fill(CGRect(x: x + 4, y: y + 5, width: w - 8, height: 1.4))
            y += 15
            i += 1
        }
        ctx.setFillColor(RGBAColor(122, 77, 38).cgColor)
        ctx.fill(CGRect(x: x, y: y0, width: 3, height: y1 - y0))
        ctx.fill(CGRect(x: x + w - 3, y: y0, width: 3, height: y1 - y0))
        ctx.restoreGState()
    }

    static func renderLevelLayer(layout: FloorLayout) -> CGImage? {
        let scale: CGFloat = 2
        let w = Int(WC.width * scale)
        let h = Int(WC.height * scale)
        guard let ctx = CGContext(
            data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0,
            space: colorSpace, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ) else { return nil }
        // Bitmap CGContext is natively Y-UP!
        ctx.scaleBy(x: scale, y: scale)

        for pit in layout.pits {
            ctx.setFillColor((pit.kind == .water ? RGBAColor(8, 36, 71, 0.78) : RGBAColor(56, 13, 8, 0.82)).cgColor)
            ctx.fill(CGRect(x: pit.x, y: 0, width: pit.width, height: WC.groundY))
        }
        for seg in layout.groundSegments {
            paintGroundSegment(ctx, seg: seg, layout: layout)
        }
        paintSecondFloor(ctx, layout: layout)
        paintStairs(ctx, st: layout.stairs)
        for s in layout.stones {
            paintStone(ctx, s: s, season: layout.isOceanFloor ? .summer : layout.season)
        }
        return ctx.makeImage()
    }

    // MARK: - Character Drawing Helpers

    static func drawBlobBody(
        _ ctx: CGContext,
        x0: CGFloat, y0: CGFloat, w: CGFloat, h: CGFloat,
        top: RGBAColor, bot: RGBAColor, stroke: RGBAColor,
        r: CGFloat = 7.5, lw: CGFloat = 2.3
    ) {
        ctx.saveGState()
        addRoundedRect(ctx, x: x0, y: y0, w: w, h: h, r: r)
        ctx.clip()
        fillLinearGradient(ctx, colors: [bot.cgColor, top.cgColor], locations: [0, 1], start: CGPoint(x: 0, y: y0), end: CGPoint(x: 0, y: y0 + h))
        ctx.setFillColor(RGBAColor(255, 255, 255, 0.34).cgColor)
        addRoundedRect(ctx, x: x0 + 3.5, y: y0 + h - 9, w: w - 7, h: 6, r: 3)
        ctx.fillPath()
        ctx.setFillColor(RGBAColor(0, 0, 0, 0.12).cgColor)
        ctx.fill(CGRect(x: x0, y: y0, width: w, height: 4))
        ctx.restoreGState()

        addRoundedRect(ctx, x: x0, y: y0, w: w, h: h, r: r)
        ctx.setStrokeColor(stroke.cgColor)
        ctx.setLineWidth(lw)
        ctx.strokePath()
    }

    struct FaceSpec {
        let eyeY: CGFloat
        let eyeSep: CGFloat
        let eyeR: CGFloat
        let pupilR: CGFloat
        let shiftX: CGFloat
        let shiftY: CGFloat
        let blink: Bool
        let happy: Bool
        let dizzy: Bool
        let mouthO: Bool
        var mouthScale: CGFloat = 1
        let cheekY: CGFloat
        let cheekX: CGFloat
        var cheekScale: CGFloat = 1
        var cheekW: CGFloat = 1.5
        var cheekColor: RGBAColor = RGBAColor(255, 140, 158, 0.55)
        let smileY: CGFloat
        let smileR: CGFloat
        let stroke: RGBAColor
        var hideEyes: Bool = false
    }

    static func drawFace(_ ctx: CGContext, _ o: FaceSpec) {
        // Cheeks
        ctx.setFillColor(o.cheekColor.cgColor)
        addEllipse(ctx, cx: -o.cheekX, cy: o.cheekY, rx: 3.4 * o.cheekScale * o.cheekW, ry: 2.2 * o.cheekScale * o.cheekW)
        ctx.fillPath()
        addEllipse(ctx, cx: o.cheekX, cy: o.cheekY, rx: 3.4 * o.cheekScale * o.cheekW, ry: 2.2 * o.cheekScale * o.cheekW)
        ctx.fillPath()

        if o.dizzy {
            ctx.setStrokeColor(o.stroke.cgColor)
            ctx.setLineWidth(1.9)
            ctx.setLineCap(.round)
            for ex in [-o.eyeSep, o.eyeSep] {
                let d = o.eyeR * 0.62
                ctx.move(to: CGPoint(x: ex - d, y: o.eyeY - d)); ctx.addLine(to: CGPoint(x: ex + d, y: o.eyeY + d))
                ctx.move(to: CGPoint(x: ex - d, y: o.eyeY + d)); ctx.addLine(to: CGPoint(x: ex + d, y: o.eyeY - d))
                ctx.strokePath()
            }
        } else if o.happy {
            ctx.setStrokeColor(o.stroke.cgColor)
            ctx.setLineWidth(max(1.7, o.eyeR * 0.42))
            ctx.setLineCap(.round)
            for ex in [-o.eyeSep, o.eyeSep] {
                ctx.addArc(center: CGPoint(x: ex, y: o.eyeY - o.eyeR * 0.35), radius: o.eyeR * 0.78, startAngle: .pi * 0.15, endAngle: .pi * 0.85, clockwise: false)
                ctx.strokePath()
            }
        } else if !o.hideEyes {
            let sq: CGFloat = o.blink ? 0.14 : 1.0
            for ex in [-o.eyeSep, o.eyeSep] {
                ctx.setFillColor(UIColor.white.cgColor)
                addEllipse(ctx, cx: ex, cy: o.eyeY, rx: o.eyeR, ry: o.eyeR * sq)
                ctx.fillPath()
                if !o.blink {
                    ctx.setFillColor(RGBAColor(20, 26, 46).cgColor)
                    addCircle(ctx, x: ex + o.shiftX, y: o.eyeY + o.shiftY, r: o.pupilR)
                    ctx.fillPath()
                    ctx.setFillColor(UIColor.white.cgColor)
                    addCircle(ctx, x: ex + o.shiftX - o.pupilR * 0.35, y: o.eyeY + o.shiftY + o.pupilR * 0.45, r: o.pupilR * 0.38)
                    ctx.fillPath()
                }
            }
        }

        if o.mouthO {
            ctx.setFillColor(o.stroke.cgColor)
            addCircle(ctx, x: 0, y: o.smileY - 0.4, r: o.smileR * 0.62 * o.mouthScale)
            ctx.fillPath()
        } else {
            ctx.setStrokeColor(o.stroke.cgColor)
            ctx.setLineWidth(max(1.3, o.smileR * 0.34))
            ctx.setLineCap(.round)
            ctx.addArc(center: CGPoint(x: 0, y: o.smileY + o.smileR * 0.35), radius: o.smileR, startAngle: .pi * 1.15, endAngle: .pi * 1.85, clockwise: false)
            ctx.strokePath()
        }
    }
}
