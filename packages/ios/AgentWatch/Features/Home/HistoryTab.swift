// AgentWatch iOS — v0.1 α scaffold — see RFC 001 §7.2
//
// HistoryTab.swift
// 历史 session 列表占位。

import SwiftUI

struct HistoryTab: View {
    var body: some View {
        NavigationStack {
            List {
                Section("Today") {
                    Text("No history yet").foregroundStyle(.secondary)
                }
            }
            .navigationTitle("History")
        }
    }
}
