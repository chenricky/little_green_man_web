# Little Green Man — Native iOS App

A native Swift / SwiftUI / CoreGraphics / AVAudioEngine iOS port of the **Little Green Man** web game, built for iPhone & iPad (iOS 16+, landscape orientation, zero external dependencies).

## Highlights

- **1:1 Gameplay Parity**: Hold-to-jump, double-tap ceiling hang & monkey-bar shimmy with grip stamina, stair climbing & animated floor transitions, seasonal worlds (Spring / Summer / Fall / Winter), day-to-night sky themes, random Water Geyser & Fire Pillar eruptions, Ocean Floors with underwater physics & breath meter, Red Enemies, Golden Flower Men (+15 with combo multipliers), and evolving Companions (Mint Sprout, Sky Pixie, Peach Berry → Blossom → Royal).
- **60/120Hz ProMotion CoreGraphics Renderer**: Y-UP 960×540 world with 2× offscreen static level caching, 1D spring-column water wave simulation, swaying grass/kelp, caustics, weather particles, and expressive character springs.
- **Real-Time Procedural Audio (`AVAudioEngine`)**: Sample-accurate 74 BPM swung Lo-Fi Chill BGM (Rhodes electric piano, sub bass, kick, snare, hi-hat, vinyl crackle, underwater low-pass filter, stereo ping-pong tape echo) and all 24 procedural SFX — zero bundled audio files required.
- **Native Multi-Touch & Haptics**: Independent UIKit multi-touch 4-way swipe pad + `JUMP / DROP` action button, tactile `UIImpactFeedbackGenerator` / `UINotificationFeedbackGenerator` feedback, plus iPad hardware keyboard support (Arrows / WASD / Space / P / R / Enter).

## Getting Started

1. Open `ios/LittleGreenMan.xcodeproj` in **Xcode 15+**.
2. Select the **LittleGreenMan** scheme and choose an iPhone or iPad simulator (or your connected device; set your Development Team under *Signing & Capabilities* for device builds).
3. Press **⌘R** to build and run.
