// AgentWatch iOS — v0.1 α scaffold — see RFC 001 §7.2
//
// SessionViewModel.swift
// session 状态机：lines 累积输出。v0.1 α 真实 relay 后续实现。

import Foundation
import Observation

@MainActor
@Observable
final class SessionViewModel {
    var title: String = "Session"
    private(set) var lines: [String] = []

    private let relay: RelayClient

    init(relay: RelayClient = RelayClient()) {
        self.relay = relay
    }

    func send(_ text: String) {
        lines.append("> \(text)")
        // v0.1 α：本地回显一行 "echo: <text>" 占位
        lines.append("echo: \(text)  (not implemented in v0.1 α)")
    }
}
