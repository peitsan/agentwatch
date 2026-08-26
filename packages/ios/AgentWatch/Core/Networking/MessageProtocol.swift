// AgentWatch iOS — v0.1 α scaffold — see RFC 001 §7.2
//
// MessageProtocol.swift
// 与 daemon 端 src/shared/protocol.ts 同步的消息编解码。
// v0.1 α：codec API 完整，实现占位。

import Foundation

enum MessageProtocol {

    enum CodingError: Error, LocalizedError {
        case invalidJSON
        case unsupportedKind(String)
        case versionMismatch

        var errorDescription: String? {
            switch self {
            case .invalidJSON:          return "Invalid JSON"
            case .unsupportedKind(let k): return "Unsupported kind: \(k)"
            case .versionMismatch:      return "Protocol version mismatch"
            }
        }
    }

    /// 协议版本号，与 daemon 保持一致。
    static let currentVersion: Int = 1

    /// 编码 envelope -> JSON Data。
    static func encode(_ envelope: MessageEnvelope) throws -> Data {
        fatalError("not implemented in v0.1 α")
    }

    /// 解码 JSON Data -> envelope。
    static func decode(_ data: Data) throws -> MessageEnvelope {
        fatalError("not implemented in v0.1 α")
    }

    /// 校验协议版本。
    static func validate(version: Int) throws {
        guard version == currentVersion else { throw CodingError.versionMismatch }
    }
}
