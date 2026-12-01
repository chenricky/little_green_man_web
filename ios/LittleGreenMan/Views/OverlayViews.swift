import SwiftUI

/// Pause modal overlay.
struct PauseOverlayView: View {
    @ObservedObject var engine: GameEngine

    var body: some View {
        ZStack {
            Color.black.opacity(0.45).ignoresSafeArea()

            VStack(spacing: 12) {
                Text("⏸️")
                    .font(.system(size: 38))

                Text("Paused")
                    .font(.system(size: 24, weight: .black, design: .rounded))
                    .foregroundColor(.white)

                Text("Floor \(engine.hud.floor)  •  Score: \(engine.hud.score)")
                    .font(.system(size: 15, weight: .bold, design: .rounded))
                    .foregroundColor(.white.opacity(0.9))

                Text("Best: Floor \(engine.hud.bestFloor)  •  Score \(engine.hud.bestScore)")
                    .font(.system(size: 13, weight: .semibold, design: .rounded))
                    .foregroundColor(Color(red: 253/255, green: 224/255, blue: 71/255))

                HStack(spacing: 12) {
                    Button(action: { engine.setPaused(false) }) {
                        Text("Resume")
                            .font(.system(size: 15, weight: .heavy, design: .rounded))
                            .foregroundColor(.black)
                            .padding(.horizontal, 22)
                            .padding(.vertical, 10)
                            .background(Capsule().fill(Color(red: 74/255, green: 222/255, blue: 128/255)))
                    }

                    Button(action: { engine.resetLevel() }) {
                        Text("Restart Floor 1")
                            .font(.system(size: 14, weight: .bold, design: .rounded))
                            .foregroundColor(.white)
                            .padding(.horizontal, 16)
                            .padding(.vertical, 10)
                            .background(Capsule().fill(Color.white.opacity(0.14)))
                            .overlay(Capsule().stroke(Color.white.opacity(0.22), lineWidth: 1))
                    }
                }
                .padding(.top, 4)
            }
            .padding(.horizontal, 28)
            .padding(.vertical, 22)
            .background(
                RoundedRectangle(cornerRadius: 22, style: .continuous)
                    .fill(.ultraThinMaterial)
                    .overlay(
                        RoundedRectangle(cornerRadius: 22, style: .continuous)
                            .fill(Color(red: 15/255, green: 23/255, blue: 42/255, opacity: 0.65))
                    )
            )
            .overlay(
                RoundedRectangle(cornerRadius: 22, style: .continuous)
                    .stroke(Color.white.opacity(0.2), lineWidth: 1.2)
            )
            .shadow(color: .black.opacity(0.45), radius: 24, y: 10)
        }
    }
}

/// Pit / Water / Fire / Out-of-Breath death modal overlay.
struct DeathOverlayView: View {
    @ObservedObject var engine: GameEngine

    private var meta: (icon: String, title: String, accent: Color, showHint: Bool) {
        switch engine.hud.deathReason {
        case .pitWater:
            return ("💧", "Splashed Into the Water!", Color(red: 34/255, green: 211/255, blue: 238/255), false)
        case .pitFire:
            return ("🔥", "Burned in the Fire!", Color(red: 251/255, green: 146/255, blue: 60/255), false)
        case .outOfBreath:
            return ("🫧", "Out of Breath!", Color(red: 34/255, green: 211/255, blue: 238/255), true)
        default:
            return ("⚠️", "You Fell Into a Pit!", Color(red: 248/255, green: 113/255, blue: 113/255), false)
        }
    }

    var body: some View {
        let m = meta
        ZStack {
            Color.black.opacity(0.48).ignoresSafeArea()

            VStack(spacing: 10) {
                Text(m.icon)
                    .font(.system(size: 38))

                Text(m.title)
                    .font(.system(size: 22, weight: .black, design: .rounded))
                    .foregroundColor(m.accent)

                if m.showHint {
                    Text("Hang on the ceiling (2× Jump) to refill your air!")
                        .font(.system(size: 13, weight: .semibold, design: .rounded))
                        .foregroundColor(.white.opacity(0.85))
                }

                if engine.hud.newBest {
                    Text("👑 NEW BEST SCORE!")
                        .font(.system(size: 12, weight: .black, design: .rounded))
                        .foregroundColor(.black)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 4)
                        .background(Capsule().fill(Color(red: 250/255, green: 204/255, blue: 21/255)))
                }

                Text("Floor \(engine.hud.floor)  •  Score: \(engine.hud.score)")
                    .font(.system(size: 15, weight: .bold, design: .rounded))
                    .foregroundColor(.white.opacity(0.92))

                Text("Best: Floor \(engine.hud.bestFloor)  •  Score \(engine.hud.bestScore)")
                    .font(.system(size: 13, weight: .semibold, design: .rounded))
                    .foregroundColor(Color(red: 253/255, green: 224/255, blue: 71/255))

                HStack(spacing: 12) {
                    Button(action: { engine.retryFloor() }) {
                        Text("Respawn Floor \(engine.hud.floor)")
                            .font(.system(size: 15, weight: .heavy, design: .rounded))
                            .foregroundColor(.black)
                            .padding(.horizontal, 20)
                            .padding(.vertical, 10)
                            .background(Capsule().fill(Color(red: 74/255, green: 222/255, blue: 128/255)))
                    }

                    Button(action: { engine.resetLevel() }) {
                        Text("Restart Floor 1")
                            .font(.system(size: 14, weight: .bold, design: .rounded))
                            .foregroundColor(.white)
                            .padding(.horizontal, 16)
                            .padding(.vertical, 10)
                            .background(Capsule().fill(Color.white.opacity(0.14)))
                            .overlay(Capsule().stroke(Color.white.opacity(0.22), lineWidth: 1))
                    }
                }
                .padding(.top, 6)
            }
            .padding(.horizontal, 28)
            .padding(.vertical, 22)
            .background(
                RoundedRectangle(cornerRadius: 22, style: .continuous)
                    .fill(.ultraThinMaterial)
                    .overlay(
                        RoundedRectangle(cornerRadius: 22, style: .continuous)
                            .fill(Color(red: 15/255, green: 23/255, blue: 42/255, opacity: 0.72))
                    )
            )
            .overlay(
                RoundedRectangle(cornerRadius: 22, style: .continuous)
                    .stroke(m.accent.opacity(0.55), lineWidth: 1.5)
            )
            .shadow(color: .black.opacity(0.5), radius: 24, y: 10)
        }
    }
}
