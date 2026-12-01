import CoreGraphics
import Foundation
import SwiftUI
import UIKit

/// World constants, seasons, sky themes, floor layouts, water wave simulation, and math utilities.
/// World coordinates are Y-UP: 960 x 540 (identical to the web & macOS SpriteKit versions).
enum WC {
    static let width: CGFloat = 960
    static let height: CGFloat = 540
    static let groundY: CGFloat = 80
    static let secondFloorY: CGFloat = 300
    static let secondFloorThickness: CGFloat = 26
    static let groundCeilingY: CGFloat = 274
    static let oceanWaterY: CGFloat = 216
    static let oceanMaxBreath: Double = 8.0
    static let topRoofY: CGFloat = 524

    static let playerWidth: CGFloat = 28
    static let playerHeight: CGFloat = 34
    static let redWidth: CGFloat = 26
    static let redHeight: CGFloat = 28

    static let moveSpeed: CGFloat = 220
    static let climbSpeed: CGFloat = 165
    static let gravity: CGFloat = -1650
    static let jumpInitialVY: CGFloat = 255
    static let jumpBoostDuration: Double = 0.24
    static let jumpBoostGravity: CGFloat = 160
    static let jumpGlideMaxHold: Double = 0.64
    static let jumpGlideGravity: CGFloat = -760
    static let hangZipSpeed: CGFloat = 1800
    static let hangMoveSpeed: CGFloat = 125
    static let maxGripDuration: Double = 5.0
    static let gripMoveDrain: Double = 1.2
    static let gripRegenRate: Double = 2.8
    static let gripSlipCooldown: Double = 0.35

    static let pitTelegraphDur: Double = 0.78
    static let pitEruptMin: Double = 1.12
    static let pitEruptMax: Double = 1.42
    static let pitSubsideDur: Double = 0.34
    static let pitJetMaxY: CGFloat = 268

    static let redWalkSpeed: CGFloat = 145
    static let flowerWalkSpeed: CGFloat = 124
    static let invulnDuration: Double = 1.0
    static let coyoteTime: Double = 0.085
    static let jumpBufferTime: Double = 0.085
    static let doubleTapWindow: Double = 0.300
    static let doubleTapMaxFirstHold: Double = 0.220

    static let transSinkDur: Double = 0.55
    static let transDropDur: Double = 0.65
    static let transAppearDur: Double = 0.55
    static let transTotalDur: Double = transSinkDur + transDropDur + transAppearDur
}

// MARK: - RGBA Color Helper

struct RGBAColor {
    let r: CGFloat
    let g: CGFloat
    let b: CGFloat
    let a: CGFloat

    init(_ r: Int, _ g: Int, _ b: Int, _ a: CGFloat = 1.0) {
        self.r = CGFloat(r) / 255.0
        self.g = CGFloat(g) / 255.0
        self.b = CGFloat(b) / 255.0
        self.a = a
    }

    func withAlpha(_ alpha: CGFloat) -> CGColor {
        CGColor(red: r, green: g, blue: b, alpha: alpha)
    }

    var cgColor: CGColor {
        CGColor(red: r, green: g, blue: b, alpha: a)
    }

    var uiColor: UIColor {
        UIColor(red: r, green: g, blue: b, alpha: a)
    }

    var swiftUIColor: Color {
        Color(red: Double(r), green: Double(g), blue: Double(b), opacity: Double(a))
    }
}

// MARK: - Seasons

enum Season: String, CaseIterable {
    case spring, summer, fall, winter

    struct Palette {
        let label: String
        let icon: String
        let hudColor: Color
        let turfTop: RGBAColor
        let turfMid: RGBAColor
        let turfDeep: RGBAColor
        let hillFar: RGBAColor
        let hillNear: RGBAColor
        let cap: RGBAColor
    }

    var palette: Palette {
        switch self {
        case .spring:
            return Palette(
                label: "Spring", icon: "🌸",
                hudColor: Color(red: 1.0, green: 0.722, blue: 0.839),
                turfTop: RGBAColor(107, 235, 143),
                turfMid: RGBAColor(66, 209, 117),
                turfDeep: RGBAColor(36, 163, 87),
                hillFar: RGBAColor(133, 199, 168, 0.36),
                hillNear: RGBAColor(97, 189, 133, 0.40),
                cap: RGBAColor(87, 214, 122, 0.88)
            )
        case .summer:
            return Palette(
                label: "Summer", icon: "☀️",
                hudColor: Color(red: 0.451, green: 0.949, blue: 0.561),
                turfTop: RGBAColor(61, 214, 112),
                turfMid: RGBAColor(36, 184, 87),
                turfDeep: RGBAColor(20, 138, 66),
                hillFar: RGBAColor(87, 189, 143, 0.36),
                hillNear: RGBAColor(56, 163, 102, 0.42),
                cap: RGBAColor(51, 184, 97, 0.88)
            )
        case .fall:
            return Palette(
                label: "Fall", icon: "🍁",
                hudColor: Color(red: 0.988, green: 0.651, blue: 0.239),
                turfTop: RGBAColor(235, 158, 56),
                turfMid: RGBAColor(199, 107, 36),
                turfDeep: RGBAColor(143, 66, 23),
                hillFar: RGBAColor(194, 117, 71, 0.38),
                hillNear: RGBAColor(168, 87, 41, 0.44),
                cap: RGBAColor(219, 122, 41, 0.88)
            )
        case .winter:
            return Palette(
                label: "Winter", icon: "❄️",
                hudColor: Color(red: 0.780, green: 0.922, blue: 1.0),
                turfTop: RGBAColor(237, 247, 255),
                turfMid: RGBAColor(204, 230, 250),
                turfDeep: RGBAColor(153, 194, 235),
                hillFar: RGBAColor(184, 214, 245, 0.42),
                hillNear: RGBAColor(158, 194, 230, 0.46),
                cap: RGBAColor(240, 250, 255, 0.95)
            )
        }
    }

    static func forFloor(_ floor: Int) -> Season {
        let order: [Season] = [.spring, .summer, .fall, .winter]
        return order[(max(1, floor) - 1) % 4]
    }
}

// MARK: - Sky Themes

struct SkyTheme {
    let top: RGBAColor
    let mid: RGBAColor
    let bottom: RGBAColor
    let sun: RGBAColor
    let hillFar: RGBAColor
    let hillNear: RGBAColor
    let stars: Bool

    static let all: [SkyTheme] = [
        SkyTheme(
            top: RGBAColor(89, 184, 245), mid: RGBAColor(171, 224, 252), bottom: RGBAColor(227, 245, 255),
            sun: RGBAColor(255, 242, 143), hillFar: RGBAColor(122, 204, 163, 0.34), hillNear: RGBAColor(92, 191, 133, 0.30),
            stars: false
        ),
        SkyTheme(
            top: RGBAColor(71, 148, 242), mid: RGBAColor(148, 209, 252), bottom: RGBAColor(219, 237, 255),
            sun: RGBAColor(255, 232, 92), hillFar: RGBAColor(102, 194, 153, 0.32), hillNear: RGBAColor(71, 179, 122, 0.28),
            stars: false
        ),
        SkyTheme(
            top: RGBAColor(61, 158, 230), mid: RGBAColor(163, 199, 242), bottom: RGBAColor(252, 214, 168),
            sun: RGBAColor(252, 189, 107), hillFar: RGBAColor(122, 171, 143, 0.34), hillNear: RGBAColor(89, 148, 115, 0.32),
            stars: false
        ),
        SkyTheme(
            top: RGBAColor(92, 97, 199), mid: RGBAColor(224, 115, 166), bottom: RGBAColor(252, 209, 148),
            sun: RGBAColor(252, 158, 143), hillFar: RGBAColor(97, 82, 140, 0.38), hillNear: RGBAColor(66, 61, 112, 0.34),
            stars: true
        ),
        SkyTheme(
            top: RGBAColor(28, 33, 87), mid: RGBAColor(61, 64, 148), bottom: RGBAColor(122, 140, 209),
            sun: RGBAColor(235, 240, 255), hillFar: RGBAColor(41, 56, 107, 0.45), hillNear: RGBAColor(31, 46, 87, 0.42),
            stars: true
        ),
    ]

    static func forFloor(_ floor: Int) -> SkyTheme {
        all[(max(1, floor) - 1) % all.count]
    }
}

// MARK: - Floor Layout

enum PitKind {
    case water
    case fire
}

struct PitDef {
    let x: CGFloat
    let width: CGFloat
    let kind: PitKind
}

struct GroundSegment {
    let x: CGFloat
    let width: CGFloat
}

struct StoneDef {
    let x: CGFloat
    let y: CGFloat
    let width: CGFloat
    let height: CGFloat
}

struct PlatformRect {
    let x: CGFloat
    let bottomY: CGFloat
    let width: CGFloat
    let height: CGFloat
}

struct StairsDef {
    let x: CGFloat
    let width: CGFloat
    let bottomY: CGFloat
    let topY: CGFloat
}

struct FloorLayout {
    let floorNum: Int
    let isOdd: Bool
    let dir: CGFloat // +1 or -1
    let isOceanFloor: Bool
    let season: Season
    let pits: [PitDef]
    let groundSegments: [GroundSegment]
    let stones: [StoneDef]
    let secondFloor: PlatformRect
    let ceilingBeam: PlatformRect
    let stairs: StairsDef
    let spawnX: CGFloat

    private struct Template {
        let pits: [(CGFloat, CGFloat, PitKind)]
        let stones: [(CGFloat, CGFloat, CGFloat)]
    }

    private static let templates: [Template] = [
        Template(pits: [(272, 96, .water), (568, 108, .fire)], stones: [(158, 32, 28), (450, 36, 34), (758, 34, 30)]),
        Template(pits: [(266, 104, .fire), (572, 100, .water)], stones: [(158, 32, 28), (456, 36, 34), (762, 34, 30)]),
        Template(pits: [(156, 88, .water), (432, 100, .fire), (716, 92, .water)], stones: [(326, 34, 32), (616, 36, 34)]),
        Template(pits: [(154, 92, .fire), (428, 100, .water), (716, 88, .fire)], stones: [(318, 36, 32), (604, 34, 34)]),
    ]

    static func build(floorNum: Int, isOceanFloor: Bool = false) -> FloorLayout {
        let isOdd = floorNum % 2 == 1
        let tmpl = templates[(max(1, floorNum) - 1) % templates.count]
        let pits: [PitDef] = isOceanFloor
            ? []
            : tmpl.pits.map { PitDef(x: $0.0, width: $0.1, kind: $0.2) }.sorted { $0.x < $1.x }

        var segs: [GroundSegment] = []
        var cursor: CGFloat = 0
        for pit in pits {
            segs.append(GroundSegment(x: cursor, width: pit.x - cursor))
            cursor = pit.x + pit.width
        }
        segs.append(GroundSegment(x: cursor, width: WC.width - cursor))

        let stones: [StoneDef]
        if isOceanFloor {
            stones = [
                StoneDef(x: 215, y: WC.groundY, width: 34, height: 30),
                StoneDef(x: 472, y: WC.groundY, width: 38, height: 34),
                StoneDef(x: 718, y: WC.groundY, width: 34, height: 30),
            ]
        } else {
            stones = tmpl.stones.map { StoneDef(x: $0.0, y: WC.groundY, width: $0.1, height: $0.2) }
        }

        let sfW: CGFloat = 492
        let secondFloor = isOdd
            ? PlatformRect(x: 460, bottomY: WC.groundCeilingY, width: sfW, height: WC.secondFloorThickness)
            : PlatformRect(x: 8, bottomY: WC.groundCeilingY, width: sfW, height: WC.secondFloorThickness)

        let ceilingBeam = isOdd
            ? PlatformRect(x: 0, bottomY: WC.groundCeilingY, width: secondFloor.x, height: 10)
            : PlatformRect(x: secondFloor.x + secondFloor.width, bottomY: WC.groundCeilingY, width: WC.width - (secondFloor.x + secondFloor.width), height: 10)

        let stairs = isOdd
            ? StairsDef(x: 882, width: 48, bottomY: WC.groundY, topY: WC.secondFloorY)
            : StairsDef(x: 30, width: 48, bottomY: WC.groundY, topY: WC.secondFloorY)

        return FloorLayout(
            floorNum: floorNum,
            isOdd: isOdd,
            dir: isOdd ? 1 : -1,
            isOceanFloor: isOceanFloor,
            season: Season.forFloor(floorNum),
            pits: pits,
            groundSegments: segs,
            stones: stones,
            secondFloor: secondFloor,
            ceilingBeam: ceilingBeam,
            stairs: stairs,
            spawnX: isOdd ? 68 : 892
        )
    }

    func isOverSolidGround(x: CGFloat, width: CGFloat) -> Bool {
        let l = x + 4
        let r = x + width - 4
        for s in groundSegments {
            if r > s.x && l < s.x + s.width {
                return true
            }
        }
        return false
    }
}

// MARK: - 1D Spring-Column Water Surface

final class WaterWaveSim {
    let count: Int
    var offsets: [CGFloat]
    var velocities: [CGFloat]
    private var ld: [CGFloat]
    private var rd: [CGFloat]

    init(columns: Int) {
        self.count = max(6, columns)
        self.offsets = Array(repeating: 0, count: self.count)
        self.velocities = Array(repeating: 0, count: self.count)
        self.ld = Array(repeating: 0, count: self.count)
        self.rd = Array(repeating: 0, count: self.count)
    }

    func splash(u: CGFloat, velocity: CGFloat, spread: Int = 2) {
        let clampedU = clamp(u, 0, 1)
        let c = Int(round(clampedU * CGFloat(count - 1)))
        for d in -spread...spread {
            let i = c + d
            if i >= 0 && i < count {
                velocities[i] += velocity * (1.0 - CGFloat(abs(d)) / CGFloat(spread + 1))
            }
        }
    }

    func step(dt: Double) {
        let fdt = CGFloat(min(0.033, dt))
        let tension: CGFloat = 155
        let damping: CGFloat = 3.2
        let spread: CGFloat = 0.24

        for i in 0..<count {
            velocities[i] += (-tension * offsets[i] - damping * velocities[i]) * fdt
            offsets[i] += velocities[i] * fdt
            offsets[i] = clamp(offsets[i], -22, 22)
        }

        for _ in 0..<2 {
            for i in 0..<count {
                if i > 0 {
                    ld[i] = spread * (offsets[i] - offsets[i - 1])
                    velocities[i - 1] += ld[i] * 14
                }
                if i < count - 1 {
                    rd[i] = spread * (offsets[i] - offsets[i + 1])
                    velocities[i + 1] += rd[i] * 14
                }
            }
            for i in 0..<count {
                if i > 0 { offsets[i - 1] += ld[i] * 0.25 }
                if i < count - 1 { offsets[i + 1] += rd[i] * 0.25 }
            }
        }
    }
}

// MARK: - Math Utilities

@inline(__always)
func clamp<T: Comparable>(_ v: T, _ a: T, _ b: T) -> T {
    max(a, min(b, v))
}

@inline(__always)
func randCG(_ a: CGFloat, _ b: CGFloat) -> CGFloat {
    CGFloat.random(in: min(a, b)...max(a, b))
}

@inline(__always)
func randD(_ a: Double, _ b: Double) -> Double {
    Double.random(in: min(a, b)...max(a, b))
}

@inline(__always)
func lerp(_ a: CGFloat, _ b: CGFloat, _ t: CGFloat) -> CGFloat {
    a + (b - a) * t
}

@inline(__always)
func easeOutCubic(_ t: Double) -> Double {
    let r = clamp(t, 0, 1)
    return 1.0 - pow(1.0 - r, 3.0)
}

@inline(__always)
func easeInCubic(_ t: Double) -> Double {
    let r = clamp(t, 0, 1)
    return pow(r, 3.0)
}

@inline(__always)
func easeOutBack(_ t: Double) -> Double {
    let r = clamp(t, 0, 1)
    let c1 = 1.35
    let c3 = c1 + 1.0
    return 1.0 + c3 * pow(r - 1.0, 3.0) + c1 * pow(r - 1.0, 2.0)
}
