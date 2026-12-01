import SwiftUI

/// Fullscreen landscape game view combining the CoreGraphics stage, HUD, multi-touch controls, and overlays.
struct ContentView: View {
    @ObservedObject var engine: GameEngine

    var body: some View {
        ZStack {
            Color(red: 20/255, green: 25/255, blue: 38/255)
                .ignoresSafeArea()

            // Main 16:9 CoreGraphics game canvas
            GameCanvasView(engine: engine)
                .ignoresSafeArea()

            // Floating HUD + Touch Controls (respects horizontal safe area for Dynamic Island / notch)
            VStack {
                HUDView(engine: engine)
                Spacer()
                if !engine.hud.paused && !engine.hud.dead {
                    TouchControlsView(engine: engine)
                }
            }

            // Pause Overlay
            if engine.hud.paused && !engine.hud.dead {
                PauseOverlayView(engine: engine)
                    .transition(.opacity)
            }

            // Pit / Breath Death Overlay
            if engine.hud.dead {
                DeathOverlayView(engine: engine)
                    .transition(.opacity)
            }
        }
        .statusBarHidden(true)
        .persistentSystemOverlays(.hidden)
        .onAppear {
            engine.start()
        }
    }
}
