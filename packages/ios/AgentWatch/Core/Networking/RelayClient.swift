// AgentWatch iOS — v0.1 α scaffold — see RFC 001 §7.2
//
// RelayClient.swift
// URLSession WebSocket 客户端，连接自托管或托管的 Relay。
// v0.1 α：API 完整，实现占位。

import Foundation

actor RelayClient {

    enum ClientState: Equatable, Sendable {
        case idle
        case connecting
        case connected
        case disconnected
        case failed(String)
    }

    enum ClientError: Error, LocalizedError {
        case notConnected
        case encoding
        case decoding
        case serverError(Int)

        var errorDescription: String? {
            switch self {
            case .notConnected: return "WebSocket not connected"
            case .encoding:     return "Encode envelope failed"
            case .decoding:     return "Decode envelope failed"
            case .serverError(let code): return "Server error: \(code)"
            }
        }
    }

    private(set) var state: ClientState = .idle
    private var task: URLSessionWebSocketTask?
    private var endpoint: URL?
    private var reconnectAttempt: Int = 0

    init() {}

    /// 建立到 Relay 的 WebSocket 连接。
    func connect(to endpoint: URL, headers: [String: String] = [:]) async throws {
        fatalError("not implemented in v0.1 α")
    }

    /// 主动断开。
    func disconnect() {
        task?.cancel(with: .goingAway, reason: nil)
        task = nil
        state = .disconnected
    }

    /// 发送加密 envelope。
    func send(envelope: MessageEnvelope) async throws {
        fatalError("not implemented in v0.1 α")
    }

    /// 接收 envelope（异步流）。
    func receive() -> AsyncThrowingStream<MessageEnvelope, Error> {
        fatalError("not implemented in v0.1 α")
    }

    /// 内部：指数退避自动重连（最多 N 次）。
    private func scheduleReconnect() {
        fatalError("not implemented in v0.1 α")
    }
}
