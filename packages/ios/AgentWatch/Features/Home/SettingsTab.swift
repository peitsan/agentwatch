// AgentWatch iOS — v0.1 α scaffold — see RFC 001 §7.2
//
// SettingsTab.swift
// 设置：风险偏好、设备名、APNs、退出登录。

import SwiftUI

struct SettingsTab: View {
    @State private var riskLevel: RiskTier = .medium
    @State private var enableBiometric: Bool = true
    @State private var enablePush: Bool = true

    var body: some View {
        NavigationStack {
            Form {
                Section("Risk Policy") {
                    Picker("Default decision", selection: $riskLevel) {
                        ForEach([RiskTier.low, .medium, .high, .critical], id: \.self) { tier in
                            Text(tier.displayName).tag(tier)
                        }
                    }
                }
                Section("Security") {
                    Toggle("Require Face ID for \(RiskTier.high.displayName) tier", isOn: $enableBiometric)
                    Toggle("Push notifications (APNs)", isOn: $enablePush)
                }
                Section("About") {
                    LabeledContent("Version", value: "v0.1 α")
                    LabeledContent("Bundle", value: "dev.agentwatch.app")
                }
                Section {
                    Button("Unpair Device", role: .destructive) {
                        // v0.1 α 占位
                    }
                }
            }
            .navigationTitle("Settings")
        }
    }
}
