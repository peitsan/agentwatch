// AgentWatch iOS — v0.1 α scaffold — see RFC 001 §7.2
//
// NowTab.swift
// 当前 session 列表。v0.1 α 显示空状态。

import SwiftUI

struct NowTab: View {
    var body: some View {
        NavigationStack {
            ContentUnavailableViewCompat(
                title: "No active session",
                systemImage: "moon.zzz",
                description: "启动 Daemon 端 Coding Agent 后，会话会自动出现在这里。"
            )
            .navigationTitle("Now")
        }
    }
}

/// 兼容 iOS 17（ContentUnavailableView 在 iOS 17+ 可用，但参数签名以 iOS 17 为准）。
struct ContentUnavailableViewCompat: View {
    let title: String
    let systemImage: String
    let description: String

    var body: some View {
        VStack(spacing: 12) {
            Image(systemName: systemImage)
                .resizable()
                .scaledToFit()
                .frame(width: 64, height: 64)
                .foregroundStyle(.tint)
            Text(title)
                .font(.title3.bold())
            Text(description)
                .font(.footnote)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 32)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}
