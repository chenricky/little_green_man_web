import UIKit

/// Native iOS haptic feedback manager for tactile platformer feel.
final class HapticsManager {
    private let lightImpact = UIImpactFeedbackGenerator(style: .light)
    private let mediumImpact = UIImpactFeedbackGenerator(style: .medium)
    private let heavyImpact = UIImpactFeedbackGenerator(style: .heavy)
    private let rigidImpact = UIImpactFeedbackGenerator(style: .rigid)
    private let notification = UINotificationFeedbackGenerator()

    init() {
        prepareAll()
    }

    func prepareAll() {
        lightImpact.prepare()
        mediumImpact.prepare()
        heavyImpact.prepare()
        rigidImpact.prepare()
        notification.prepare()
    }

    func jump() {
        lightImpact.impactOccurred(intensity: 0.65)
    }

    func land(intensity: CGFloat) {
        let clamped = max(0.3, min(1.0, intensity))
        mediumImpact.impactOccurred(intensity: clamped)
    }

    func ceilingGrab() {
        rigidImpact.impactOccurred(intensity: 0.8)
    }

    func gripSlip() {
        notification.notificationOccurred(.warning)
    }

    func eatFlower() {
        lightImpact.impactOccurred(intensity: 0.85)
    }

    func hitDamage() {
        heavyImpact.impactOccurred(intensity: 0.95)
    }

    func death() {
        notification.notificationOccurred(.error)
    }

    func floorAdvance() {
        notification.notificationOccurred(.success)
    }

    func companionJoin() {
        notification.notificationOccurred(.success)
    }
}
