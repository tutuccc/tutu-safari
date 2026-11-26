import Cocoa
import Combine
import SafariServices
import SwiftUI

enum GuideStep: Int {
    case welcome, enable, scan, ready
}

@MainActor
final class GuideState: ObservableObject {
    @Published var step: GuideStep
    @Published var enabled: Bool?
    @Published var error = ""

    private let defaults: UserDefaults
    private static let guideKey = "tutu.didFinishIntroduction"
    private let identifier = "local.xfollowing.assistant.Extension"

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        step = defaults.bool(forKey: Self.guideKey) ? .ready : .welcome
    }

    func finish() {
        defaults.set(true, forKey: Self.guideKey)
        step = .ready
    }

    func refresh() {
        SFSafariExtensionManager.getStateOfSafariExtension(withIdentifier: identifier) { state, _ in
            let value = state?.isEnabled
            DispatchQueue.main.async { self.enabled = value }
        }
    }

    func settings() {
        error = ""
        SFSafariApplication.showPreferencesForExtension(withIdentifier: identifier) { error in
            if error != nil {
                DispatchQueue.main.async { self.error = "请打开 Safari → 设置 → 扩展。" }
            }
        }
    }

    func openX() {
        guard let safari = NSWorkspace.shared.urlForApplication(withBundleIdentifier: "com.apple.Safari"),
              let url = URL(string: "https://x.com") else { return }
        NSWorkspace.shared.open([url], withApplicationAt: safari, configuration: NSWorkspace.OpenConfiguration(), completionHandler: nil)
    }
}

struct GuideView: View {
    @ObservedObject var state: GuideState
    @Environment(\.colorScheme) private var appearance
    @Environment(\.accessibilityReduceTransparency) private var solid
    private var dark: Bool { appearance == .dark }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Image("Signature")
                    .renderingMode(.template).resizable().scaledToFit()
                    .frame(width: 111, height: 38)
                    .accessibilityLabel("tutu")
                Spacer()
                if state.step != .ready {
                    HStack(spacing: 5) {
                        ForEach(0..<3) { i in
                            Capsule().fill(.primary.opacity(i == state.step.rawValue ? 0.75 : 0.15))
                                .frame(width: i == state.step.rawValue ? 19 : 6, height: 5)
                        }
                    }
                    .accessibilityLabel("第 \(state.step.rawValue + 1) 步，共三步")
                }
            }
            Spacer(minLength: 14)
            VStack(alignment: .leading, spacing: 12) {
                Text(title).font(.system(size: 29, weight: .semibold))
                switch state.step {
                case .welcome:
                    Text("扫描 X 关注列表，查看谁回关了你，再选择要取关的账号。")
                        .foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                case .enable:
                    lines(["在 Safari「设置 → 高级」中打开网页开发者功能。", "在「开发者」中允许未签名的扩展。", "在「扩展」中勾选 tutu。"])
                case .scan:
                    lines(["在 Safari 登录 x.com。", "点工具栏里的 tutu，允许访问 x.com。", "点「扫描关注列表」，然后打开名单。"])
                case .ready:
                    Text(state.enabled == true ? "在 Safari 打开 X，通过工具栏里的 tutu 管理关注。" : "前往 Safari 设置，在「扩展」中启用 tutu。")
                        .foregroundStyle(.secondary)
                }
            }.font(.system(size: 14))
            Spacer(minLength: 16)
            if !state.error.isEmpty { Text(state.error).font(.caption).padding(.bottom, 6) }
            HStack(spacing: 10) {
                if state.step == .enable || state.step == .scan {
                    Button { state.step = state.step == .enable ? .welcome : .enable } label: {
                        Image(systemName: "chevron.left").frame(width: 14)
                    }.glassButton().accessibilityLabel("上一步")
                }
                switch state.step {
                case .welcome: Button("开始设置") { state.step = .enable }.glassButton(primary: true)
                case .enable:
                    Button("打开扩展设置", action: state.settings).glassButton(primary: true)
                    Button("下一步") { state.step = .scan }.glassButton()
                case .scan:
                    Button("在 Safari 打开 X", action: state.openX).glassButton(primary: true)
                    Button("完成引导", action: state.finish).glassButton()
                case .ready:
                    Button(state.enabled == true ? "在 Safari 打开 X" : "打开扩展设置") {
                        if state.enabled == true { state.openX() } else { state.settings() }
                    }.glassButton(primary: true)
                    Button("查看引导") { state.step = .welcome }.glassButton()
                }
            }.controlSize(.large)
            if state.step == .enable {
                Text("重新启动 Safari 后，需要再次允许未签名扩展。")
                    .font(.caption).foregroundStyle(.secondary).padding(.top, 8)
            }
        }
        .padding(.horizontal, 34).padding(.vertical, 25)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .background {
            if solid { Color(nsColor: .windowBackgroundColor) }
            else {
                WindowMaterial()
                LinearGradient(colors: [Color(white: dark ? 0.17 : 0.91),
                                        Color(white: dark ? 0.12 : 0.99),
                                        Color(red: dark ? 0.10 : 0.90, green: dark ? 0.105 : 0.91, blue: dark ? 0.12 : 0.93)],
                               startPoint: .topLeading, endPoint: .bottomTrailing).opacity(0.52)
            }
        }
    }

    private var title: String {
        switch state.step {
        case .welcome: "管理你的关注名单"
        case .enable: "启用 Safari 扩展"
        case .scan: "扫描第一份名单"
        case .ready: state.enabled == true ? "扩展已启用" : "Safari 扩展"
        }
    }

    private func lines(_ instructions: [String]) -> some View {
        VStack(alignment: .leading, spacing: 7) {
            ForEach(Array(instructions.enumerated()), id: \.offset) { i, text in
                HStack(alignment: .firstTextBaseline, spacing: 10) {
                    Text("\(i + 1)").font(.caption.monospacedDigit()).foregroundStyle(.secondary)
                    Text(text)
                }
            }
        }
    }
}

private struct WindowMaterial: NSViewRepresentable {
    func makeNSView(context: Context) -> NSVisualEffectView {
        let material = NSVisualEffectView()
        material.material = .underWindowBackground
        material.blendingMode = .behindWindow
        material.state = .followsWindowActiveState
        return material
    }

    func updateNSView(_ view: NSVisualEffectView, context: Context) {}
}

private extension View {
    @ViewBuilder func glassButton(primary: Bool = false) -> some View {
        if #available(macOS 26.0, *) {
            if primary { self.buttonStyle(.glassProminent).tint(Color(white: 0.29)) }
            else { self.buttonStyle(.glass) }
        } else {
            if primary { self.buttonStyle(.borderedProminent).tint(Color(white: 0.29)) }
            else { self.buttonStyle(.bordered) }
        }
    }
}

final class ViewController: NSViewController {
    private let state = GuideState()

    override func viewDidLoad() {
        super.viewDidLoad()
        let host = NSHostingView(rootView: GuideView(state: state))
        host.frame = view.bounds
        host.autoresizingMask = [.width, .height]
        view.addSubview(host)
        NotificationCenter.default.addObserver(self, selector: #selector(refresh), name: NSApplication.didBecomeActiveNotification, object: nil)
        refresh()
    }

    override func viewDidAppear() {
        super.viewDidAppear()
        view.window?.isOpaque = false
        view.window?.backgroundColor = .clear
        view.window?.titlebarAppearsTransparent = true
        view.window?.titleVisibility = .hidden
    }

    @objc private func refresh() { state.refresh() }
}
