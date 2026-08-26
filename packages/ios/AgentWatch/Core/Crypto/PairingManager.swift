// AgentWatch iOS — v0.1 α scaffold — see RFC 001 §7.2
//
// PairingManager.swift
// QR 码 offer 解析 + 6 位 SAS 派生。
// v0.1 α：函数签名完整，函数体 fatalError。

import Foundation
import CryptoKit

struct PairingOffer: Codable, Sendable, Equatable {
    /// 临时会话 ID（32 字节 hex）
    let sessionID: String
    /// Daemon 的 X25519 公钥（base64url）
    let daemonPubKey: String
    /// Daemon 的 Ed25519 公钥（base64url）
    let daemonSigningPubKey: String
    /// Daemon 主机名
    let hostName: String
    /// 过期时间（unix ms）
    let expiresAt: Int64
}

enum PairingError: Error, LocalizedError {
    case invalidPayload
    case expired
    case sasMismatch

    var errorDescription: String? {
        switch self {
        case .invalidPayload: return "Invalid QR payload"
        case .expired:        return "Pairing offer expired"
        case .sasMismatch:    return "SAS mismatch"
        }
    }
}

actor PairingManager {

    private var currentOffer: PairingOffer?
    private var currentEphemeralPriv: X25519.KeyAgreement.PrivateKey?
    private var currentSharedSecret: SharedSecret?

    init() {}

    /// 解析扫码结果。
    func ingestOfferPayload(_ payload: String) async throws {
        fatalError("not implemented in v0.1 α")
    }

    /// 用户在 6 位数字 SAS 上确认一致。
    func confirmSAS(_ sas: String) async throws {
        fatalError("not implemented in v0.1 α")
    }

    /// 派生 6 位 SAS（HKDF -> mod 10^6 -> zero-pad）。
    func deriveSAS(sharedSecret: SharedSecret, info: Data) -> String {
        fatalError("not implemented in v0.1 α")
    }

    /// 清理配对状态。
    func reset() {
        currentOffer = nil
        currentEphemeralPriv = nil
        currentSharedSecret = nil
    }
}
