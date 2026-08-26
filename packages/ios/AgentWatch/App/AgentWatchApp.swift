// AgentWatch iOS — v0.1 α scaffold — see RFC 001 §7.2
//
// AgentWatchApp.swift
// SwiftUI 应用入口。v0.1 α 只做最薄的 WindowGroup 包装，
// 让 Xcode 工程跑起来并预留好 ContentView/PairingView 的导航位。

import SwiftUI

@main
struct AgentWatchApp: App {
    // v0.1 α：用 @UIApplicationDelegateAdaptor 桥接 AppDelegate
    // 以便注册 APNs 与处理 device token。
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate

    var body: some Scene {
        WindowGroup {
            // v0.1 α：根视图直接是 Pairing 前的简单 Splash。
            // v0.2 接 PairingViewModel 判断是否已配对决定跳转。
            ContentView()
        }
    }
}

/// v0.1 α 临时根视图：简单标题 + 跳转到 PairingView。
/// 真实路由在 v0.2 接入 NavigationStack + AppState。
struct ContentView: View {
    var body: some View {
        NavigationStack {
            VStack(spacing: 16) {
                Image(systemName: "eye.circle")
                    .resizable()
                    .scaledToFit()
                    .frame(width: 96, height: 96)
                    .foregroundStyle(.tint)
                Text("AgentWatch")
                    .font(.largeTitle.bold())
                Text("v0.1 α scaffold")
                    .font(.footnote)
                    .foregroundStyle(.secondary)

                NavigationLink {
                    PairingView()
                } label: {
                    Text("Begin Pairing")
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 12)
                }
                .buttonStyle(.borderedProminent)
                .padding(.horizontal, 32)
            }
            .padding()
            .navigationTitle("AgentWatch")
        }
    }
}
