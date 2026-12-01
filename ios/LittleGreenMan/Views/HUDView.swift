import SwiftUI

/// Floating frosted top HUD pills + compact top-right toolbar buttons.
struct HUDView: View {
    @ObservedObject var engine: GameEngine

    private var h: HUDState { engine.hud }

    var body: some View {
        HStack(alignment: .top, spacing: 8) {
            // Left / center HUD pills
            HStack(spacing: 6) {
                scorePill
                floorPill
                statePill
                if h.combo >= 2 {
                    comboPill
                }
            }
            .allowsHitTesting(false)

            Spacer(minLength: 8)

            // Top-right quick controls (Lo-Fi, Mute, Pause, Restart)
            HStack(spacing: 6) {
                Button(action: { engine.toggleBgm() }) {
                    HStack(spacing: 3) {
                        Text("♫")
                        Text("Lo-Fi")
                            .font(.system(size: 11, weight: .bold, design: .rounded))
                    }
                    .padding(.horizontal, 9)
                    .frame(height: 30)
                    .background(
                        Capsule()
                            .fill(engine.bgmEnabled ? Color.green.opacity(0.28) : Color(red: 14/255, green: 20/255, blue: 34/255, opacity: 0.72))
                    )
                    .overlay(
                        Capsule()
                            .stroke(engine.bgmEnabled ? Color.green.opacity(0.65) : Color.white.opacity(0.16), lineWidth: 1)
                    )
                    .foregroundColor(engine.bgmEnabled ? Color(red: 167/255, green: 243/255, blue: 208/255) : .white.opacity(0.75))
                }

                iconButton(systemOrText: engine.muted ? "🔇" : "🔊", active: engine.muted, tint: .red) {
                    engine.toggleMute()
                }

                iconButton(systemOrText: h.paused ? "▶" : "⏸", active: h.paused, tint: .yellow) {
                    engine.togglePause()
                }
                .disabled(h.dead)
                .opacity(h.dead ? 0.45 : 1)

                iconButton(systemOrText: "↺", active: false, tint: .white) {
                    engine.resetLevel()
                }
            }
        }
        .padding(.horizontal, 12)
        .padding(.top, 8)
    }

    private var scorePill: some View {
        HStack(spacing: 6) {
            Text("⭐ \(h.score)")
                .font(.system(size: 13, weight: .heavy, design: .rounded))
                .foregroundColor(h.scoreBad ? Color(red: 248/255, green: 113/255, blue: 113/255) : (h.scoreGood ? Color(red: 134/255, green: 239/255, blue: 172/255) : .white))

            Rectangle()
                .fill(Color.white.opacity(0.22))
                .frame(width: 1, height: 12)

            Text("👑 \(h.bestScore)")
                .font(.system(size: 12, weight: .bold, design: .rounded))
                .foregroundColor(h.newBest ? Color(red: 253/255, green: 224/255, blue: 71/255) : .white.opacity(0.72))
        }
        .padding(.horizontal, 11)
        .frame(height: 30)
        .background(pillBackground(border: h.scoreBad ? Color.red.opacity(0.65) : (h.scoreGood ? Color.green.opacity(0.65) : (h.newBest ? Color.yellow.opacity(0.55) : Color.white.opacity(0.16)))))
    }

    private var floorPill: some View {
        let sc = h.season.palette
        return HStack(spacing: 6) {
            Text(h.isOcean ? "🌊 Floor \(h.floor) · Ocean" : "🪜 Floor \(h.floor)")
                .font(.system(size: 13, weight: .heavy, design: .rounded))
                .foregroundColor(h.isOcean ? Color(red: 125/255, green: 211/255, blue: 252/255) : .white)

            Rectangle()
                .fill(Color.white.opacity(0.22))
                .frame(width: 1, height: 12)

            Text("\(sc.icon) \(sc.label)")
                .font(.system(size: 12, weight: .bold, design: .rounded))
                .foregroundColor(sc.hudColor)
        }
        .padding(.horizontal, 11)
        .frame(height: 30)
        .background(pillBackground(border: h.isOcean ? Color.cyan.opacity(0.55) : Color.white.opacity(0.16)))
    }

    private var statePill: some View {
        Text(h.hanging ? "HANGING" : "ON_GROUND")
            .font(.system(size: 11, weight: .heavy, design: .monospaced))
            .foregroundColor(h.hanging ? Color(red: 167/255, green: 243/255, blue: 208/255) : .white.opacity(0.75))
            .padding(.horizontal, 10)
            .frame(height: 30)
            .background(
                Capsule()
                    .fill(h.hanging ? Color.green.opacity(0.28) : Color(red: 14/255, green: 20/255, blue: 34/255, opacity: 0.72))
            )
            .overlay(
                Capsule()
                    .stroke(h.hanging ? Color.green.opacity(0.65) : Color.white.opacity(0.16), lineWidth: 1)
            )
    }

    private var comboPill: some View {
        let isMax = h.mult >= 2.0
        let isHigh = h.mult >= 1.5 && h.mult < 2.0
        let border = isMax ? Color.pink.opacity(0.85) : (isHigh ? Color.orange.opacity(0.85) : Color.yellow.opacity(0.7))
        let multLabel = isMax ? "×2" : (isHigh ? "×1.5" : "×1.25")
        return HStack(spacing: 5) {
            Text("🔥 \(h.combo) Combo")
                .font(.system(size: 12, weight: .heavy, design: .rounded))
                .foregroundColor(Color(red: 254/255, green: 240/255, blue: 138/255))
            if h.mult > 1.0 {
                Text(multLabel)
                    .font(.system(size: 11, weight: .black, design: .rounded))
                    .foregroundColor(.black)
                    .padding(.horizontal, 5)
                    .padding(.vertical, 1)
                    .background(Capsule().fill(Color(red: 250/255, green: 204/255, blue: 21/255)))
            }
        }
        .padding(.horizontal, 10)
        .frame(height: 30)
        .background(pillBackground(border: border))
    }

    private func pillBackground(border: Color) -> some View {
        Capsule()
            .fill(Color(red: 14/255, green: 20/255, blue: 34/255, opacity: 0.74))
            .overlay(Capsule().stroke(border, lineWidth: 1))
    }

    private func iconButton(systemOrText: String, active: Bool, tint: Color, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(systemOrText)
                .font(.system(size: 14, weight: .bold))
                .frame(width: 32, height: 30)
                .background(
                    Capsule()
                        .fill(active ? tint.opacity(0.28) : Color(red: 14/255, green: 20/255, blue: 34/255, opacity: 0.72))
                )
                .overlay(
                    Capsule()
                        .stroke(active ? tint.opacity(0.7) : Color.white.opacity(0.16), lineWidth: 1)
                )
                .foregroundColor(.white)
        }
    }
}
