import SwiftUI
import UIKit

/// Floating translucent multi-touch controls:
/// - Left hand: 4-way swipe pad (left / right / climb up / climb down) with horizontal priority
/// - Right hand: single JUMP / DROP action button (tap = jump, hold = jump higher, 2x tap = hang / drop)
/// Uses UIKit touch tracking so both thumbs operate independently with zero gesture conflicts.
struct TouchControlsView: View {
    @ObservedObject var engine: GameEngine

    var body: some View {
        HStack(alignment: .bottom) {
            SwipePadRepresentable(engine: engine)
                .frame(width: 136, height: 136)

            Spacer()

            ActionButtonRepresentable(engine: engine, isHanging: engine.hud.hanging)
                .frame(width: 96, height: 96)
                .padding(.bottom, 10)
        }
        .padding(.horizontal, 22)
        .padding(.bottom, 14)
    }
}

// MARK: - Left Hand 4-Way Swipe Pad (UIKit Multi-Touch)

private struct SwipePadRepresentable: UIViewRepresentable {
    let engine: GameEngine

    func makeUIView(context: Context) -> SwipePadUIView {
        SwipePadUIView(engine: engine)
    }

    func updateUIView(_ uiView: SwipePadUIView, context: Context) {}
}

fileprivate final class SwipePadUIView: UIView {
    private let engine: GameEngine
    private let deadzone: CGFloat = 14
    private let verticalBias: CGFloat = 1.25

    private weak var trackedTouch: UITouch?
    private var currentDir: GameInput? = nil

    private let ringView = UIView()
    private let knobView = UIView()
    private let hintUp = UILabel()
    private let hintDown = UILabel()
    private let hintLeft = UILabel()
    private let hintRight = UILabel()

    init(engine: GameEngine) {
        self.engine = engine
        super.init(frame: .zero)
        isMultipleTouchEnabled = true
        backgroundColor = .clear

        ringView.isUserInteractionEnabled = false
        ringView.backgroundColor = UIColor(red: 14/255, green: 20/255, blue: 34/255, alpha: 0.42)
        ringView.layer.borderWidth = 1.5
        ringView.layer.borderColor = UIColor.white.withAlphaComponent(0.24).cgColor
        addSubview(ringView)

        let hints: [(UILabel, String)] = [(hintUp, "▲"), (hintDown, "▼"), (hintLeft, "◀"), (hintRight, "▶")]
        for (lbl, txt) in hints {
            lbl.text = txt
            lbl.font = .systemFont(ofSize: 13, weight: .bold)
            lbl.textColor = UIColor.white.withAlphaComponent(0.42)
            lbl.textAlignment = .center
            lbl.isUserInteractionEnabled = false
            ringView.addSubview(lbl)
        }

        knobView.isUserInteractionEnabled = false
        knobView.backgroundColor = UIColor.white.withAlphaComponent(0.28)
        knobView.layer.borderWidth = 1.5
        knobView.layer.borderColor = UIColor.white.withAlphaComponent(0.55).cgColor
        ringView.addSubview(knobView)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    override func layoutSubviews() {
        super.layoutSubviews()
        ringView.frame = bounds
        ringView.layer.cornerRadius = bounds.width / 2

        let c = CGPoint(x: bounds.midX, y: bounds.midY)
        let knobSize: CGFloat = 46
        if trackedTouch == nil {
            knobView.frame = CGRect(x: c.x - knobSize / 2, y: c.y - knobSize / 2, width: knobSize, height: knobSize)
        }
        knobView.layer.cornerRadius = knobSize / 2

        let pad: CGFloat = 18
        hintUp.frame = CGRect(x: c.x - 14, y: pad - 10, width: 28, height: 20)
        hintDown.frame = CGRect(x: c.x - 14, y: bounds.height - pad - 10, width: 28, height: 20)
        hintLeft.frame = CGRect(x: pad - 14, y: c.y - 10, width: 28, height: 20)
        hintRight.frame = CGRect(x: bounds.width - pad - 14, y: c.y - 10, width: 28, height: 20)
    }

    private func setDir(_ next: GameInput?) {
        if next != currentDir {
            if let prev = currentDir {
                engine.press(prev, down: false)
                hintLabel(for: prev)?.textColor = UIColor.white.withAlphaComponent(0.42)
            }
            if let nxt = next {
                hintLabel(for: nxt)?.textColor = UIColor(red: 134/255, green: 239/255, blue: 172/255, alpha: 1)
            }
            currentDir = next
        }
        if let dir = currentDir {
            engine.press(dir, down: true)
        }
    }

    private func hintLabel(for dir: GameInput) -> UILabel? {
        switch dir {
        case .up: return hintUp
        case .down: return hintDown
        case .left: return hintLeft
        case .right: return hintRight
        case .space: return nil
        }
    }

    private func track(_ touch: UITouch) {
        let pt = touch.location(in: self)
        let c = CGPoint(x: bounds.midX, y: bounds.midY)
        let dx = pt.x - c.x
        let dy = pt.y - c.y
        let maxR = bounds.width / 2 - 24
        let dist = hypot(dx, dy)
        let k = dist > maxR ? maxR / dist : 1
        knobView.center = CGPoint(x: c.x + dx * k, y: c.y + dy * k)

        var next: GameInput? = nil
        if dist >= deadzone {
            if abs(dy) > abs(dx) * verticalBias {
                next = dy < 0 ? .up : .down
            } else {
                next = dx < 0 ? .left : .right
            }
        }
        setDir(next)
    }

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent?) {
        guard trackedTouch == nil, let t = touches.first else { return }
        trackedTouch = t
        ringView.layer.borderColor = UIColor(red: 134/255, green: 239/255, blue: 172/255, alpha: 0.7).cgColor
        knobView.backgroundColor = UIColor(red: 134/255, green: 239/255, blue: 172/255, alpha: 0.48)
        track(t)
    }

    override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent?) {
        guard let tracked = trackedTouch, touches.contains(tracked) else { return }
        track(tracked)
    }

    private func releaseTouch(_ touches: Set<UITouch>) {
        guard let tracked = trackedTouch, touches.contains(tracked) else { return }
        trackedTouch = nil
        ringView.layer.borderColor = UIColor.white.withAlphaComponent(0.24).cgColor
        knobView.backgroundColor = UIColor.white.withAlphaComponent(0.28)
        knobView.center = CGPoint(x: bounds.midX, y: bounds.midY)
        setDir(nil)
    }

    override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent?) { releaseTouch(touches) }
    override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent?) { releaseTouch(touches) }
}

// MARK: - Right Hand Action Button (JUMP / DROP)

private struct ActionButtonRepresentable: UIViewRepresentable {
    let engine: GameEngine
    let isHanging: Bool

    func makeUIView(context: Context) -> ActionButtonUIView {
        ActionButtonUIView(engine: engine)
    }

    func updateUIView(_ uiView: ActionButtonUIView, context: Context) {
        uiView.setHanging(isHanging)
    }
}

fileprivate final class ActionButtonUIView: UIView {
    private let engine: GameEngine
    private var activeTouches = Set<ObjectIdentifier>()
    private var isHangingState = false

    private let titleLabel = UILabel()
    private let subLabel = UILabel()

    init(engine: GameEngine) {
        self.engine = engine
        super.init(frame: .zero)
        isMultipleTouchEnabled = true
        layer.borderWidth = 2

        titleLabel.text = "JUMP"
        titleLabel.font = .systemFont(ofSize: 17, weight: .black)
        titleLabel.textColor = .white
        titleLabel.textAlignment = .center
        titleLabel.isUserInteractionEnabled = false
        addSubview(titleLabel)

        subLabel.text = "2× Hang"
        subLabel.font = .systemFont(ofSize: 11, weight: .bold)
        subLabel.textColor = UIColor.white.withAlphaComponent(0.78)
        subLabel.textAlignment = .center
        subLabel.isUserInteractionEnabled = false
        addSubview(subLabel)

        updateAppearance(pressed: false)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    override func layoutSubviews() {
        super.layoutSubviews()
        layer.cornerRadius = bounds.width / 2
        titleLabel.frame = CGRect(x: 4, y: bounds.height * 0.28, width: bounds.width - 8, height: 24)
        subLabel.frame = CGRect(x: 4, y: bounds.height * 0.56, width: bounds.width - 8, height: 16)
    }

    func setHanging(_ hanging: Bool) {
        guard hanging != isHangingState else { return }
        isHangingState = hanging
        titleLabel.text = hanging ? "DROP" : "JUMP"
        subLabel.text = hanging ? "2× Tap" : "2× Hang"
        updateAppearance(pressed: !activeTouches.isEmpty)
    }

    private func updateAppearance(pressed: Bool) {
        if isHangingState {
            backgroundColor = pressed
                ? UIColor(red: 251/255, green: 146/255, blue: 60/255, alpha: 0.65)
                : UIColor(red: 249/255, green: 115/255, blue: 22/255, alpha: 0.40)
            layer.borderColor = UIColor(red: 253/255, green: 186/255, blue: 116/255, alpha: 0.85).cgColor
        } else {
            backgroundColor = pressed
                ? UIColor(red: 34/255, green: 197/255, blue: 94/255, alpha: 0.65)
                : UIColor(red: 22/255, green: 163/255, blue: 74/255, alpha: 0.40)
            layer.borderColor = UIColor(red: 134/255, green: 239/255, blue: 172/255, alpha: 0.82).cgColor
        }
        transform = pressed ? CGAffineTransform(scaleX: 0.94, y: 0.94) : .identity
    }

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent?) {
        let wasEmpty = activeTouches.isEmpty
        for t in touches { activeTouches.insert(ObjectIdentifier(t)) }
        if wasEmpty {
            updateAppearance(pressed: true)
            engine.press(.space, down: true)
        }
    }

    private func endTouches(_ touches: Set<UITouch>) {
        for t in touches { activeTouches.remove(ObjectIdentifier(t)) }
        if activeTouches.isEmpty {
            updateAppearance(pressed: false)
            engine.press(.space, down: false)
        }
    }

    override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent?) { endTouches(touches) }
    override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent?) { endTouches(touches) }
}
