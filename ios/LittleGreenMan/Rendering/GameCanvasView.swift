import QuartzCore
import SwiftUI
import UIKit

/// SwiftUI bridge hosting the 60/120fps CADisplayLink-driven CoreGraphics game stage.
struct GameCanvasView: UIViewRepresentable {
    let engine: GameEngine

    func makeUIView(context: Context) -> GameCanvasUIView {
        let view = GameCanvasUIView(engine: engine)
        return view
    }

    func updateUIView(_ uiView: GameCanvasUIView, context: Context) {}
}

final class GameCanvasUIView: UIView {
    private let engine: GameEngine
    private var displayLink: CADisplayLink?
    private var lastTimestamp: CFTimeInterval = 0

    init(engine: GameEngine) {
        self.engine = engine
        super.init(frame: .zero)
        isOpaque = true
        backgroundColor = UIColor(red: 20/255, green: 25/255, blue: 38/255, alpha: 1)
        contentMode = .redraw
        isMultipleTouchEnabled = true
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    override var canBecomeFirstResponder: Bool { true }

    override func didMoveToWindow() {
        super.didMoveToWindow()
        if window != nil {
            becomeFirstResponder()
            startLoop()
        } else {
            stopLoop()
        }
    }

    deinit {
        stopLoop()
    }

    private func startLoop() {
        guard displayLink == nil else { return }
        lastTimestamp = 0
        let link = CADisplayLink(target: self, selector: #selector(onFrame(_:)))
        if #available(iOS 15.0, *) {
            link.preferredFrameRateRange = CAFrameRateRange(minimum: 60, maximum: 120, preferred: 120)
        }
        link.add(to: .main, forMode: .common)
        displayLink = link
    }

    private func stopLoop() {
        displayLink?.invalidate()
        displayLink = nil
    }

    @objc private func onFrame(_ link: CADisplayLink) {
        if lastTimestamp == 0 { lastTimestamp = link.timestamp }
        let dt = min(0.05, max(0, link.timestamp - lastTimestamp))
        lastTimestamp = link.timestamp
        engine.update(dt)
        setNeedsDisplay()
    }

    override func draw(_ rect: CGRect) {
        guard let ctx = UIGraphicsGetCurrentContext() else { return }
        ctx.setFillColor(UIColor(red: 20/255, green: 25/255, blue: 38/255, alpha: 1).cgColor)
        ctx.fill(bounds)

        // Aspect-fit 960x540 world (Y-UP) centered in bounds
        let scale = min(bounds.width / WC.width, bounds.height / WC.height)
        let stageW = WC.width * scale
        let stageH = WC.height * scale
        let ox = (bounds.width - stageW) * 0.5
        let oy = (bounds.height - stageH) * 0.5

        ctx.saveGState()
        ctx.clip(to: CGRect(x: ox, y: oy, width: stageW, height: stageH))
        ctx.translateBy(x: ox, y: oy + stageH)
        ctx.scaleBy(x: scale, y: -scale)
        GameRenderer.draw(engine, in: ctx)
        ctx.restoreGState()
    }

    // MARK: - Hardware Keyboard Support (iPad Magic Keyboard / Bluetooth)

    override func pressesBegan(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        var handled = false
        for press in presses {
            guard let key = press.key else { continue }
            switch key.keyCode {
            case .keyboardLeftArrow, .keyboardA:
                engine.press(.left, down: true); handled = true
            case .keyboardRightArrow, .keyboardD:
                engine.press(.right, down: true); handled = true
            case .keyboardUpArrow, .keyboardW:
                engine.press(.up, down: true); handled = true
            case .keyboardDownArrow, .keyboardS:
                engine.press(.down, down: true); handled = true
            case .keyboardSpacebar:
                engine.press(.space, down: true); handled = true
            case .keyboardP, .keyboardEscape:
                engine.togglePause(); handled = true
            case .keyboardR:
                engine.resetLevel(); handled = true
            case .keyboardReturnOrEnter:
                if engine.paused { engine.setPaused(false); handled = true }
                else if engine.phase == .pitDead { engine.retryFloor(); handled = true }
            default:
                break
            }
        }
        if !handled { super.pressesBegan(presses, with: event) }
    }

    override func pressesEnded(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        var handled = false
        for press in presses {
            guard let key = press.key else { continue }
            switch key.keyCode {
            case .keyboardLeftArrow, .keyboardA:
                engine.press(.left, down: false); handled = true
            case .keyboardRightArrow, .keyboardD:
                engine.press(.right, down: false); handled = true
            case .keyboardUpArrow, .keyboardW:
                engine.press(.up, down: false); handled = true
            case .keyboardDownArrow, .keyboardS:
                engine.press(.down, down: false); handled = true
            case .keyboardSpacebar:
                engine.press(.space, down: false); handled = true
            default:
                break
            }
        }
        if !handled { super.pressesEnded(presses, with: event) }
    }
}
