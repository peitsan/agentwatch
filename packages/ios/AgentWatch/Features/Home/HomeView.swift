// AgentWatch iOS — v0.1 α scaffold — see RFC 001 §7.2
//
// HomeView.swift
// 主页：3 个 Tab + 顶部状态栏。

import SwiftUI

struct HomeView: View {
    @State private var selection: HomeTab = .now

    var body: some View {
        TabView(selection: $selection) {
            NowTab()
                .tabItem { Label("Now", systemImage: "dot.radiowaves.left.and.right") }
                .tag(HomeTab.now)
            HistoryTab()
                .tabItem { Label("History", systemImage: "clock.arrow.circlepath") }
                .tag(HomeTab.history)
            SettingsTab()
                .tabItem { Label("Settings", systemImage: "gearshape") }
                .tag(HomeTab.settings)
        }
        .safeAreaInset(edge: .top, spacing: 0) {
            HomeStatusBar()
        }
    }
}

enum HomeTab: Hashable {
    case now, history, settings
}

/// 顶部状态条：连接状态 + 设备名 + 当前 session 数。
struct HomeStatusBar: View {
    var body: some View {
        HStack(spacing: 12) {
            Circle()
                .fill(.green)
                .frame(width: 8, height: 8)
            Text("Connected")
                .font(.caption.bold())
            Spacer()
            Text("0 sessions")
                .font(.caption)
                .foregroundStyle(.secondary)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .background(.ultraThinMaterial)
        .overlay(alignment: .bottom) {
            Divider()
        }
    }
}
