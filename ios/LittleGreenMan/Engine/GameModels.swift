import CoreGraphics
import Foundation

// MARK: - Input & Phases

enum GameInput {
    case left, right, up, down, space
}

enum GamePhase: Equatable {
    case spawning
    case playing
    case transitioning
    case dying
    case pitDead
}

enum PlayerMoveState: Equatable {
    case onGround
    case hanging
}

enum DeathReason: Equatable {
    case pitWater
    case pitFire
    case outOfBreath
    case pitGeneric
}

// MARK: - HUD Snapshot (for SwiftUI overlays)

struct HUDState: Equatable {
    var score: Int = 100
    var bestScore: Int = 100
    var bestFloor: Int = 1
    var floor: Int = 1
    var isOcean: Bool = false
    var season: Season = .spring
    var hanging: Bool = false
    var combo: Int = 0
    var mult: Double = 1.0
    var paused: Bool = false
    var dead: Bool = false
    var deathReason: DeathReason? = nil
    var newBest: Bool = false
    var scoreBad: Bool = false
    var scoreGood: Bool = false
}

// MARK: - Player State

struct PlayerState {
    var x: CGFloat = 54
    var y: CGFloat = 457
    var vx: CGFloat = 0
    var vy: CGFloat = 0
    var facing: CGFloat = 1
    var state: PlayerMoveState = .onGround
    var grounded: Bool = false
    var coyote: Double = 0
    var isJumping: Bool = false
    var jumpHold: Double = 0
    var onStairs: Bool = false
    var stairAccum: Double = 0
    var hangAnchored: Bool = false
    var grip: Double = WC.maxGripDuration
    var regrabCd: Double = 0
    var hangWalk: Double = 0
    var hangStepAccum: Double = 0
    var kbVX: CGFloat = 0
    var kbT: Double = 0
    var invuln: Double = 0
    var redFlash: Double = 0
    var goodFlash: Double = 0
    var walkCycle: Double = 0
    var walkDust: Double = 0
    var trailAccum: Double = 0
    var blink: Double = 2.6
    var visible: Bool = false
    var sqX: CGFloat = 1
    var sqY: CGFloat = 1
    var sqVX: CGFloat = 0
    var sqVY: CGFloat = 0
    var sprout: CGFloat = 0
    var sproutVel: CGFloat = 0
    var lean: CGFloat = 0
    var hangAngle: CGFloat = 0
    var hangAngVel: CGFloat = 0
    var happyEye: Double = 0
    var chomp: Double = 0
    var idle: Double = 0
    var nextFidget: Double = 3.8
    var idleLook: CGFloat = 0
    var idleLookT: Double = 0
    var dyingT: Double = 0
    var appearScale: CGFloat = 1
    var alpha: CGFloat = 1
}

struct PlayerFlags {
    let lowBreath: Bool
    let teetering: Bool
    let teeterDir: CGFloat
    let lowGrip: Bool
}

struct PlayerSnapshot {
    let t: Double
    let x: CGFloat
    let y: CGFloat
    let vx: CGFloat
    let vy: CGFloat
    let facing: CGFloat
    let state: PlayerMoveState
    let onStairs: Bool
    let grounded: Bool
}

// MARK: - Scenery & World

struct StarItem {
    let x: CGFloat
    let y: CGFloat
    let r: CGFloat
    let phase: Double
}

struct CloudItem {
    var x: CGFloat
    let y: CGFloat
    let s: CGFloat
    let v: CGFloat
    let a: CGFloat
}

struct MoteItem {
    let bx: CGFloat
    let by: CGFloat
    let ax: CGFloat
    let ay: CGFloat
    let sp: Double
    let ph: Double
    let r: CGFloat
}

struct ShootingStar {
    var x: CGFloat
    var y: CGFloat
    var life: Double
}

struct BirdItem {
    var x: CGFloat
    let y: CGFloat
    let vx: CGFloat
    let phase: Double
    let flap: Double
    let scale: CGFloat
}

struct FishItem {
    var x: CGFloat
    let baseY: CGFloat
    let dir: CGFloat
    let vx: CGFloat
    let scale: CGFloat
    let phase: Double
    let tint: RGBAColor
}

struct GrassBlade {
    let x: CGFloat
    let h: CGFloat
    var angle: CGFloat = 0
    var vel: CGFloat = 0
    let phase: Double
    let color: RGBAColor
}

enum HazardState {
    case idle, telegraph, erupting, subsiding
}

final class PitHazard {
    let pit: PitDef
    var state: HazardState = .idle
    var timer: Double
    var eruptDur: Double = 1.25
    var jetTop: CGFloat = 52
    var fxAccum: Double = 0
    var jetFxAccum: Double = 0
    let wave: WaterWaveSim?

    init(pit: PitDef, timer: Double) {
        self.pit = pit
        self.timer = timer
        self.wave = pit.kind == .water ? WaterWaveSim(columns: 17) : nil
    }
}

final class WorldState {
    let layout: FloorLayout
    let skyTheme: SkyTheme
    let layerImage: CGImage?
    var blades: [GrassBlade]
    var hazards: [PitHazard]
    var fish: [FishItem]

    init(layout: FloorLayout, skyTheme: SkyTheme, layerImage: CGImage?, blades: [GrassBlade], hazards: [PitHazard], fish: [FishItem]) {
        self.layout = layout
        self.skyTheme = skyTheme
        self.layerImage = layerImage
        self.blades = blades
        self.hazards = hazards
        self.fish = fish
    }
}

final class FloorTransition {
    var t: Double = 0
    let oldWorld: WorldState
    let nextWorld: WorldState
    let nextNum: Int
    var boomed: Bool = false
    var swapped: Bool = false

    init(oldWorld: WorldState, nextWorld: WorldState, nextNum: Int) {
        self.oldWorld = oldWorld
        self.nextWorld = nextWorld
        self.nextNum = nextNum
    }
}

struct SkyFade {
    let from: SkyTheme
    let to: SkyTheme
    var t: Double = 0
}

// MARK: - Entities

struct RedEnemy {
    var x: CGFloat
    var y: CGFloat
    var vx: CGFloat = 0
    var vy: CGFloat = -40
    let walkDir: CGFloat
    var landed: Bool = false
    let dropSpin: CGFloat
    var rot: CGFloat = 0
    var walkCycle: Double = 0
    var dust: Double = 0
    var sqX: CGFloat = 1
    var sqY: CGFloat = 1
    var waiting: Bool = false
}

struct FlowerMan {
    var x: CGFloat
    var y: CGFloat
    var vx: CGFloat = 0
    var vy: CGFloat = -40
    let walkDir: CGFloat
    var landed: Bool = false
    let dropSpin: CGFloat
    var rot: CGFloat = 0
    var walkCycle: Double = 0
    var sparkle: Double = 0
    var sqX: CGFloat = 1
    var sqY: CGFloat = 1
    var waiting: Bool = false
    var crown: Double = 0
}

final class BlackHole {
    let x: CGFloat
    let y: CGFloat
    let maxR: CGFloat
    let golden: Bool
    var age: Double = 0
    var released: Bool = false
    let onRelease: (() -> Void)?
    let openDur: Double = 0.42
    let holdDur: Double = 0.35
    let closeDur: Double = 0.38
    var suck: Double = 0

    init(x: CGFloat, y: CGFloat, maxR: CGFloat, golden: Bool, onRelease: (() -> Void)?) {
        self.x = x
        self.y = y
        self.maxR = maxR
        self.golden = golden
        self.onRelease = onRelease
    }
}

// MARK: - Particles & Weather

enum FxKind {
    case puff, dot, bubble, star, rect, petal, ring, ghost, streak, text
}

struct FxItem {
    let k: FxKind
    var x: CGFloat
    var y: CGFloat
    var y2: CGFloat = 0
    var vx: CGFloat = 0
    var vy: CGFloat = 0
    var hasVel: Bool = false
    var g: CGFloat = 0
    var drag: CGFloat = 0.99
    var life: Double
    var maxLife: Double
    var r: CGFloat = 4
    var maxR: CGFloat = 20
    var lw: CGFloat = 2.6
    var color: RGBAColor = RGBAColor(255, 255, 255)
    var rot: CGFloat = 0
    var spin: CGFloat = 0
    var text: String = ""
    var facing: CGFloat = 1
}

enum WeatherKind {
    case petal, firefly, leaf, snow
}

struct WeatherParticle {
    let kind: WeatherKind
    var x: CGFloat
    var y: CGFloat
    var vx: CGFloat
    var vy: CGFloat
    let sway: CGFloat
    let freq: Double
    let spin: CGFloat
    let phase: Double
    var rot: CGFloat
    var age: Double = 0
    let maxAge: Double
    let size: CGFloat
    let hue: RGBAColor
}

// MARK: - Companions

enum CompanionID: String, Equatable {
    case mint, pixie, peach
}

struct CompanionPalette {
    let top: RGBAColor
    let bot: RGBAColor
    let stroke: RGBAColor
    let aura: RGBAColor
}

struct CompanionSlot: Equatable {
    let id: CompanionID
    let flying: Bool
    let unlock: Int
    let w: CGFloat
    let h: CGFloat
    let delay: Double
    let landIdx: Int
    let pal: CompanionPalette
    let joinText: String
    let leaveText: String
    let z: Int

    static func == (lhs: CompanionSlot, rhs: CompanionSlot) -> Bool {
        lhs.id == rhs.id
    }

    static let all: [CompanionSlot] = [
        CompanionSlot(
            id: .mint, flying: false, unlock: 130, w: 18, h: 20, delay: 0.17, landIdx: 1,
            pal: CompanionPalette(
                top: RGBAColor(143, 247, 199), bot: RGBAColor(56, 204, 158),
                stroke: RGBAColor(20, 107, 77), aura: RGBAColor(128, 255, 209)
            ),
            joinText: "✿ Mint Buddy Joined!", leaveText: "Mint Buddy left...", z: 0
        ),
        CompanionSlot(
            id: .pixie, flying: true, unlock: 175, w: 16, h: 16, delay: 0.10, landIdx: 0,
            pal: CompanionPalette(
                top: RGBAColor(184, 235, 255), bot: RGBAColor(122, 184, 252),
                stroke: RGBAColor(46, 87, 168), aura: RGBAColor(179, 235, 255)
            ),
            joinText: "✦ Sky Pixie Joined!", leaveText: "Sky Pixie flew away...", z: 1
        ),
        CompanionSlot(
            id: .peach, flying: false, unlock: 225, w: 17, h: 19, delay: 0.34, landIdx: 2,
            pal: CompanionPalette(
                top: RGBAColor(255, 209, 184), bot: RGBAColor(250, 138, 148),
                stroke: RGBAColor(143, 46, 66), aura: RGBAColor(255, 199, 209)
            ),
            joinText: "♥ Peach Buddy Joined!", leaveText: "Peach Buddy left...", z: 2
        ),
    ]
}

final class Companion {
    let slot: CompanionSlot
    var tier: Int
    var x: CGFloat
    var y: CGFloat
    var vx: CGFloat = 0
    var vy: CGFloat = 0
    var facing: CGFloat = 1
    var sqX: CGFloat = 1
    var sqY: CGFloat = 1
    var lean: CGFloat = 0
    var isHanging: Bool = false
    var isOnStairs: Bool = false
    var wasGrounded: Bool = true
    var walkCycle: Double = 0
    var happy: Double = 0.85
    var spin: CGFloat = 0
    var spinVel: CGFloat = 0
    var hangAngle: CGFloat = 0
    var hangAngVel: CGFloat = 0
    var blink: Double = randD(1.8, 4.2)
    var sparkle: Double = 0
    var leaveT: Double = -1
    var worried: Bool = false
    var hidden: Bool = false
    var moving: Bool = false
    var flap: CGFloat = 0
    var bubble: Bool = false

    init(slot: CompanionSlot, tier: Int, x: CGFloat, y: CGFloat) {
        self.slot = slot
        self.tier = tier
        self.x = x
        self.y = y
    }

    func triggerJump() {
        if slot.flying {
            spinVel = 10.5
        } else {
            sqX = 0.84
            sqY = 1.20
        }
    }

    func triggerHappy(_ d: Double = 0.75) {
        happy = max(happy, d)
        sqX = 1.24
        sqY = 0.80
        if slot.flying {
            spinVel = 11.5
        }
    }
}
